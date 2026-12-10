import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { checkRateLimit, RATE_LIMIT_POLICIES } from "@/lib/security/rate-limit";
import { storageService } from "@/lib/storage/storage-service";
import {
  buildWhatsAppSupportUrl,
  SUPPORT_ACCOUNT_TYPES,
  SUPPORT_ISSUE_CATEGORIES,
  type SupportAccountType,
  type SupportIssueCategory,
} from "@/lib/support/support-config";
import { createSupportEnquiry } from "@/lib/support/support-service";

const VALID_ACCOUNT_TYPES = new Set(SUPPORT_ACCOUNT_TYPES.map((a) => a.value));
const VALID_CATEGORIES = new Set(SUPPORT_ISSUE_CATEGORIES.map((c) => c.value));
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";

  const rl = checkRateLimit(RATE_LIMIT_POLICIES.CONTACT_SUBMISSION, ip);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: `Too many support submissions. Please wait ${rl.retryAfterSeconds} seconds and try again.`,
      },
      { status: 429 }
    );
  }

  const auth = await getAuthenticatedUser();
  const contentType = req.headers.get("content-type") || "";

  let fullName = "";
  let email = "";
  let phone = "";
  let accountType: SupportAccountType = "customer";
  let issueCategory: SupportIssueCategory = "other_enquiry";
  let city = "";
  let bookingReference = "";
  let transactionReference = "";
  let subject = "";
  let description = "";
  let uploadedFile: File | null = null;

  if (contentType.includes("multipart/form-data")) {
    const fd = await req.formData();
    fullName = String(fd.get("fullName") || "").trim();
    email = String(fd.get("email") || "").trim();
    phone = String(fd.get("phone") || "").trim();
    const rawAcc = String(fd.get("accountType") || "customer").trim();
    accountType = VALID_ACCOUNT_TYPES.has(rawAcc as SupportAccountType)
      ? (rawAcc as SupportAccountType)
      : "customer";
    const rawCat = String(fd.get("issueCategory") || "other_enquiry").trim();
    issueCategory = VALID_CATEGORIES.has(rawCat as SupportIssueCategory)
      ? (rawCat as SupportIssueCategory)
      : "other_enquiry";
    city = String(fd.get("city") || "").trim();
    bookingReference = String(fd.get("bookingReference") || "").trim();
    transactionReference = String(fd.get("transactionReference") || "").trim();
    subject = String(fd.get("subject") || "").trim();
    description = String(fd.get("description") || "").trim();
    const candidate = fd.get("attachment");
    if (candidate && typeof candidate === "object" && "arrayBuffer" in candidate && candidate.size > 0) {
      uploadedFile = candidate as File;
    }
  } else {
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400 });
    }
    fullName = String(body.fullName || "").trim();
    email = String(body.email || "").trim();
    phone = String(body.phone || "").trim();
    const rawAcc = String(body.accountType || "customer").trim();
    accountType = VALID_ACCOUNT_TYPES.has(rawAcc as SupportAccountType)
      ? (rawAcc as SupportAccountType)
      : "customer";
    const rawCat = String(body.issueCategory || "other_enquiry").trim();
    issueCategory = VALID_CATEGORIES.has(rawCat as SupportIssueCategory)
      ? (rawCat as SupportIssueCategory)
      : "other_enquiry";
    city = String(body.city || "").trim();
    bookingReference = String(body.bookingReference || "").trim();
    transactionReference = String(body.transactionReference || "").trim();
    subject = String(body.subject || "").trim();
    description = String(body.description || "").trim();
  }

  const fieldErrors: Record<string, string> = {};
  if (fullName.length < 2) fieldErrors.fullName = "Please enter your full name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fieldErrors.email = "Please enter a valid email address.";
  }
  if (subject.length < 3) fieldErrors.subject = "Please enter a brief subject (at least 3 characters).";
  if (description.length < 10) {
    fieldErrors.description = "Please describe your issue in at least 10 characters.";
  }

  if (uploadedFile) {
    if (!ALLOWED_MIME.has(uploadedFile.type)) {
      fieldErrors.attachment = "Only JPEG, PNG, WebP images or PDF attachments are supported.";
    } else if (uploadedFile.size > MAX_ATTACHMENT_BYTES) {
      fieldErrors.attachment = "Attachment must be 5 MB or smaller.";
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return NextResponse.json(
      { ok: false, error: "Please correct the highlighted fields.", fieldErrors },
      { status: 400 }
    );
  }

  let attachmentBucket: string | null = null;
  let attachmentPath: string | null = null;
  let attachmentName: string | null = null;

  if (uploadedFile) {
    try {
      const safeName = uploadedFile.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
      const storagePath = `support/${auth?.user.id || "guest"}/${Date.now()}_${safeName}`;
      const buffer = Buffer.from(await uploadedFile.arrayBuffer());
      const uploaded = await storageService.uploadFile({
        bucketId: "service-request-media",
        path: storagePath,
        data: buffer,
        mimeType: uploadedFile.type,
        userId: auth?.user.id || "guest",
      });
      if (uploaded.success) {
        attachmentBucket = "service-request-media";
        attachmentPath = storagePath;
        attachmentName = safeName;
      }
    } catch (err) {
      console.warn("[Support] Attachment upload skipped:", err);
    }
  }

  const created = await createSupportEnquiry({
    userId: auth?.user.id || null,
    fullName,
    email,
    phone: phone || null,
    accountType,
    issueCategory,
    city: city || null,
    bookingReference: bookingReference || null,
    transactionReference: transactionReference || null,
    subject,
    description,
    attachmentBucket,
    attachmentPath,
    attachmentName,
    clientIp: ip,
  });

  if (!created.ok || !created.reference) {
    return NextResponse.json(
      { ok: false, error: created.error || "Unable to submit support request." },
      { status: 500 }
    );
  }

  const whatsappUrl = buildWhatsAppSupportUrl({
    accountType,
    topic: issueCategory,
    bookingReference: bookingReference || null,
    transactionReference: transactionReference || null,
    supportReference: created.reference,
  });

  return NextResponse.json(
    {
      ok: true,
      reference: created.reference,
      enquiryId: created.enquiryId,
      whatsappUrl,
      message: `Your support request has been received under reference ${created.reference}. Our Customer Support team will reach out shortly.`,
    },
    { status: 201 }
  );
}
