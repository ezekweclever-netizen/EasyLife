/**
 * EasyLife Paid Verification Badge Backend Service (Stage 1)
 *
 * Security & Business Guarantees:
 * - Server-side only; Paystack secret key is NEVER exposed to frontend code.
 * - Categories strictly matched to authoritative primary role:
 *     professional -> Verified Professional (initial ₦3,000 / 12 months)
 *     business     -> Verified Business (initial ₦7,500 / 12 months)
 *     employer     -> Verified Employer (initial ₦10,000 / 12 months)
 * - Prices & validity are loaded dynamically from `verification_pricing_configs`.
 * - No mandatory document uploads required.
 * - CRITICAL: Payment verification & webhooks ALWAYS transition the application
 *   to `under_review` and NEVER activate a public verification badge automatically.
 * - Strict amount (kobo), currency (NGN), reference, user ownership, category,
 *   and idempotency validation on every verification & webhook event.
 */

import crypto from "crypto";
import type {
  AdminVerificationDecision,
  PaidVerificationStatus,
  VerificationApplicationRecord,
  VerificationCategory,
  VerificationPaymentRecord,
  VerificationPricingConfig,
  VerificationStatusHistoryRecord,
} from "@easylife/shared-types";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { getAuthoritativeProfile } from "@/lib/auth/role-guard";
import { emailService } from "@/lib/email/email-service";
import { revalidatePublicBadgeSurfaces } from "@/lib/verification/public-badges";
import {
  assertRevenueStreamEnabled,
  recordPlatformRevenueToLedger,
} from "@/lib/finance";

const VERIFICATION_CATEGORIES: readonly VerificationCategory[] = [
  "professional",
  "business",
  "employer",
] as const;

const CATEGORY_REF_CODES: Record<VerificationCategory, string> = {
  professional: "PRO",
  business: "BIZ",
  employer: "EMP",
};

function getPaystackSecretKey(): string | null {
  return process.env.PAYSTACK_SECRET_KEY?.trim() || null;
}

export function isVerificationReference(reference: string | null | undefined): boolean {
  return typeof reference === "string" && reference.trim().toUpperCase().startsWith("EL-VER-");
}

export function isValidVerificationCategory(value: unknown): value is VerificationCategory {
  return typeof value === "string" && (VERIFICATION_CATEGORIES as readonly string[]).includes(value);
}

function generateApplicationReferenceCode(category: VerificationCategory): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `EL-VRF-${CATEGORY_REF_CODES[category]}-${datePart}-${rand}`;
}

function generatePaymentReference(category: VerificationCategory): string {
  const rand = crypto.randomBytes(6).toString("hex").toUpperCase();
  return `EL-VER-${CATEGORY_REF_CODES[category]}-${Date.now()}-${rand}`;
}

function dashboardVerificationAnchor(category: VerificationCategory): string {
  if (category === "professional") return "/pro/profile?tab=verification#get-verified";
  return "/business?tab=verification#get-verified";
}

async function emitVerificationInAppNotification(params: {
  userId: string;
  category: VerificationCategory;
  applicationId: string;
  notificationType: string;
  title: string;
  body: string;
  dedupeKey: string;
  actionUrl?: string;
  sendEmail?: boolean;
  metadata?: Record<string, unknown>;
}): Promise<boolean> {
  try {
    // Deduplicate on (user_id, entity_id, notification_type, dedupe_key) to prevent duplicate webhook/cron alerts
    const existing = await supabaseAdminFetch<Array<{ id: string }>>(
      `/rest/v1/notifications?user_id=eq.${encodeURIComponent(params.userId)}&entity_id=eq.${encodeURIComponent(params.applicationId)}&notification_type=eq.${encodeURIComponent(params.notificationType)}&metadata->>dedupe_key=eq.${encodeURIComponent(params.dedupeKey)}&limit=1&select=id`
    );
    if (existing.ok && Array.isArray(existing.data) && existing.data.length > 0) {
      return false;
    }

    const actionUrl = params.actionUrl || dashboardVerificationAnchor(params.category);
    const channels = params.sendEmail === false ? ["in_app"] : ["in_app", "email"];

    const inserted = await supabaseAdminFetch<Array<{ id: string }>>(
      "/rest/v1/notifications?select=id",
      {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: {
          user_id: params.userId,
          notification_type: params.notificationType,
          title: params.title,
          body: params.body,
          action_url: actionUrl,
          entity_type: "verification_application",
          entity_id: params.applicationId,
          channels,
          is_read: false,
          metadata: {
            ...(params.metadata || {}),
            category: params.category,
            dedupe_key: params.dedupeKey,
          },
        },
      }
    );

    // Send transactional email via existing Resend EmailService (skip synthetic @example.com test emails)
    if (params.sendEmail !== false) {
      const recipient = await getAuthoritativeProfile(params.userId);
      const toEmail = recipient?.email?.trim();
      if (toEmail && !toEmail.toLowerCase().endsWith("@example.com")) {
        const appUrl = (
          process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://joineasylife.com"
        ).replace(/\/+$/, "");
        const fullLink = `${appUrl}${actionUrl}`;
        const safeName = (recipient?.full_name || "EasyLife Member")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
        const safeTitle = params.title
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
        const safeBody = params.body
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");

        const emailRes = await emailService.sendEmail({
          to: toEmail,
          type: "verification_update",
          subject: `EasyLife Verification: ${params.title}`,
          text: `Hello ${recipient?.full_name || "EasyLife Member"},\n\n${params.body}\n\nManage your verification: ${fullLink}\n\n— EasyLife Nigeria`,
          html: `
            <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1F2328;">
              <h2 style="color:#E8590C;">${safeTitle}</h2>
              <p>Hello ${safeName},</p>
              <p style="line-height:1.6;">${safeBody}</p>
              <p style="margin:24px 0;">
                <a href="${fullLink}" style="background:#E8590C;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold;">
                  View Verification Status
                </a>
              </p>
              <p style="font-size:12px;color:#4A525C;">EasyLife Nigeria — Paid Verification Programme</p>
            </div>
          `,
        });

        const notifId = inserted.ok && Array.isArray(inserted.data) ? inserted.data[0]?.id : null;
        if (emailRes.success && notifId) {
          await supabaseAdminFetch(`/rest/v1/notifications?id=eq.${encodeURIComponent(notifId)}`, {
            method: "PATCH",
            body: { email_sent_at: new Date().toISOString() },
          });
        }
      }
    }

    return true;
  } catch {
    // Non-blocking: notification delivery must never break payment or admin transitions
    return false;
  }
}

function defaultCallbackUrlForCategory(category: VerificationCategory, reference: string): string {
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3005"
  ).replace(/\/+$/, "");
  const dashboardPath =
    category === "professional"
      ? "/pro/dashboard"
      : "/business";
  return `${baseUrl}${dashboardPath}?verification_ref=${encodeURIComponent(reference)}`;
}

/**
 * Fetch all configurable verification pricing & validity records.
 */
export async function getVerificationPricingConfigs(): Promise<VerificationPricingConfig[]> {
  const res = await supabaseAdminFetch<VerificationPricingConfig[]>(
    "/rest/v1/verification_pricing_configs?select=*&order=price_kobo.asc"
  );
  return res.ok && Array.isArray(res.data) ? res.data : [];
}

/**
 * Fetch pricing config for a single verification category.
 */
export async function getVerificationPricingForCategory(
  category: VerificationCategory
): Promise<VerificationPricingConfig | null> {
  const res = await supabaseAdminFetch<VerificationPricingConfig[]>(
    `/rest/v1/verification_pricing_configs?category=eq.${encodeURIComponent(category)}&limit=1&select=*`
  );
  return res.ok && Array.isArray(res.data) && res.data[0] ? res.data[0] : null;
}

/**
 * Fetch full verification summary for an authenticated user.
 */
export async function getUserVerificationSummary(userId: string): Promise<{
  eligible: boolean;
  primaryRole: string;
  category: VerificationCategory | null;
  pricing: VerificationPricingConfig | null;
  effectiveStatus: PaidVerificationStatus;
  isBadgeActive: boolean;
  activeApplication: VerificationApplicationRecord | null;
  latestApplication: VerificationApplicationRecord | null;
  applications: VerificationApplicationRecord[];
  payments: VerificationPaymentRecord[];
  history: VerificationStatusHistoryRecord[];
}> {
  const profile = await getAuthoritativeProfile(userId);
  const primaryRole = profile?.primary_role || "customer";
  const normalizedCat = primaryRole === "employer" ? "business" : primaryRole;
  const category = isValidVerificationCategory(normalizedCat) ? normalizedCat : null;

  if (!category) {
    return {
      eligible: false,
      primaryRole,
      category: null,
      pricing: null,
      effectiveStatus: "not_applied",
      isBadgeActive: false,
      activeApplication: null,
      latestApplication: null,
      applications: [],
      payments: [],
      history: [],
    };
  }

  const [pricingRaw, streamCheck, appsRes, paymentsRes, historyRes] = await Promise.all([
    getVerificationPricingForCategory(category),
    assertRevenueStreamEnabled("verification_payment"),
    supabaseAdminFetch<VerificationApplicationRecord[]>(
      `/rest/v1/verification_applications?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=25&select=*`
    ),
    supabaseAdminFetch<VerificationPaymentRecord[]>(
      `/rest/v1/verification_payments?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=50&select=*`
    ),
    supabaseAdminFetch<VerificationStatusHistoryRecord[]>(
      `/rest/v1/verification_status_history?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=50&select=*`
    ),
  ]);

  const pricing = pricingRaw
    ? {
        ...pricingRaw,
        is_enabled: Boolean(pricingRaw.is_enabled && streamCheck.allowed),
        description:
          !streamCheck.allowed && streamCheck.message
            ? streamCheck.message
            : pricingRaw.description,
      }
    : null;

  const applications = appsRes.ok && Array.isArray(appsRes.data) ? appsRes.data : [];
  const payments = paymentsRes.ok && Array.isArray(paymentsRes.data) ? paymentsRes.data : [];
  const history = historyRes.ok && Array.isArray(historyRes.data) ? historyRes.data : [];

  const nowMs = Date.now();
  const activeApplication =
    applications.find(
      (a) =>
        a.status === "approved" &&
        a.is_badge_active &&
        a.expires_at !== null &&
        Date.parse(a.expires_at) > nowMs
    ) || null;

  const latestApplication = applications[0] || null;
  let effectiveStatus: PaidVerificationStatus = latestApplication?.status || "not_applied";
  if (
    effectiveStatus === "approved" &&
    latestApplication?.expires_at &&
    Date.parse(latestApplication.expires_at) <= nowMs
  ) {
    effectiveStatus = "expired";
  }

  return {
    eligible: true,
    primaryRole,
    category,
    pricing,
    effectiveStatus,
    isBadgeActive: Boolean(activeApplication),
    activeApplication,
    latestApplication,
    applications,
    payments,
    history,
  };
}

export interface InitializeVerificationPaymentResult {
  ok: boolean;
  code?: string;
  message?: string;
  applicationId?: string;
  applicationReference?: string;
  paymentReference?: string;
  authorizationUrl?: string;
  accessCode?: string;
  amountKobo?: number;
  currency?: "NGN";
  category?: VerificationCategory;
  validityMonths?: number;
  isRenewal?: boolean;
}

/**
 * Initializes a paid verification application & Paystack checkout session server-side.
 */
export async function initializeVerificationPayment(input: {
  userId: string;
  userEmail: string;
  isRenewal?: boolean;
  applicationNotes?: string;
  callbackUrl?: string;
}): Promise<InitializeVerificationPaymentResult> {
  const profile = await getAuthoritativeProfile(input.userId);
  if (!profile || !profile.is_active || profile.is_suspended || profile.deleted_at) {
    return {
      ok: false,
      code: "ACCOUNT_INACTIVE",
      message: "Your account must be active to apply for verification.",
    };
  }

  if (!isValidVerificationCategory(profile.primary_role)) {
    return {
      ok: false,
      code: "ROLE_NOT_ELIGIBLE",
      message: `Paid verification is available only for Professional, Business, and Employer accounts. Your primary role is "${profile.primary_role}".`,
    };
  }

  // Stage 4 Super Admin Revenue Stream Control enforcement (server-side)
  const streamCheck = await assertRevenueStreamEnabled("verification_payment");
  if (!streamCheck.allowed) {
    return {
      ok: false,
      code: streamCheck.code,
      message: streamCheck.message,
    };
  }

  const category: VerificationCategory = profile.primary_role;
  const pricing = await getVerificationPricingForCategory(category);

  if (!pricing) {
    return {
      ok: false,
      code: "PRICING_NOT_CONFIGURED",
      message: "Verification pricing configuration is currently unavailable.",
    };
  }

  if (!pricing.is_enabled) {
    return {
      ok: false,
      code: "VERIFICATION_DISABLED",
      message: `${pricing.display_name} verification purchases are currently disabled by platform administrators.`,
    };
  }

  const secretKey = getPaystackSecretKey();
  if (!secretKey) {
    return {
      ok: false,
      code: "PAYSTACK_NOT_CONFIGURED",
      message: "Paystack secret key is not configured on the server.",
    };
  }

  const isRenewal = Boolean(input.isRenewal);
  const existingAppsRes = await supabaseAdminFetch<VerificationApplicationRecord[]>(
    `/rest/v1/verification_applications?user_id=eq.${encodeURIComponent(input.userId)}&category=eq.${encodeURIComponent(category)}&order=created_at.desc&limit=10&select=*`
  );
  const existingApps = existingAppsRes.ok && Array.isArray(existingAppsRes.data) ? existingAppsRes.data : [];

  // Block duplicate open review applications
  const openReviewApp = existingApps.find(
    (a) =>
      a.is_renewal === isRenewal &&
      (a.status === "under_review" || a.status === "additional_info_required")
  );
  if (openReviewApp) {
    return {
      ok: false,
      code: "APPLICATION_ALREADY_UNDER_REVIEW",
      message: `You already have a ${isRenewal ? "renewal" : "verification"} application (${openReviewApp.reference_code}) currently ${openReviewApp.status.replace(/_/g, " ")}.`,
    };
  }

  const nowMs = Date.now();
  const activeApproved = existingApps.find(
    (a) =>
      a.status === "approved" &&
      a.is_badge_active &&
      a.expires_at !== null &&
      Date.parse(a.expires_at) > nowMs
  );

  if (!isRenewal && activeApproved) {
    return {
      ok: false,
      code: "ALREADY_VERIFIED",
      message: "Your account already has an active verification badge. Use renewal to extend your verification period.",
    };
  }

  const previousApp = isRenewal
    ? activeApproved ||
      existingApps.find((a) => a.status === "approved" || a.status === "expired") ||
      null
    : null;

  if (isRenewal && !previousApp) {
    return {
      ok: false,
      code: "NO_PRIOR_VERIFICATION_TO_RENEW",
      message: "No previous approved or expired verification was found to renew. Please start a new verification application.",
    };
  }

  // Reuse an unpaid/failed draft application for the same renewal mode if one exists, otherwise create new
  const cleanNotes = input.applicationNotes?.trim().slice(0, 1500) || null;
  let application = existingApps.find(
    (a) =>
      a.is_renewal === isRenewal &&
      (a.status === "awaiting_payment" || a.status === "payment_failed")
  );

  if (application) {
    const patchRes = await supabaseAdminFetch<VerificationApplicationRecord[]>(
      `/rest/v1/verification_applications?id=eq.${encodeURIComponent(application.id)}&select=*`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: {
          status: "awaiting_payment",
          fee_kobo: pricing.price_kobo,
          currency_code: "NGN",
          validity_months: pricing.validity_months,
          previous_application_id: previousApp?.id || application.previous_application_id,
          application_notes: cleanNotes ?? application.application_notes,
          is_badge_active: false,
          updated_at: new Date().toISOString(),
        },
      }
    );
    if (patchRes.ok && Array.isArray(patchRes.data) && patchRes.data[0]) {
      application = patchRes.data[0];
    }
  } else {
    const refCode = generateApplicationReferenceCode(category);
    const createRes = await supabaseAdminFetch<VerificationApplicationRecord[]>(
      "/rest/v1/verification_applications?select=*",
      {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: {
          reference_code: refCode,
          user_id: input.userId,
          category,
          status: "awaiting_payment",
          is_renewal: isRenewal,
          previous_application_id: previousApp?.id || null,
          fee_kobo: pricing.price_kobo,
          currency_code: "NGN",
          validity_months: pricing.validity_months,
          application_notes: cleanNotes,
          is_badge_active: false,
        },
      }
    );

    if (!createRes.ok || !Array.isArray(createRes.data) || !createRes.data[0]) {
      return {
        ok: false,
        code: "APPLICATION_CREATE_FAILED",
        message: (!createRes.ok ? createRes.message : null) || "Could not create verification application.",
      };
    }

    application = createRes.data[0];

    await supabaseAdminFetch("/rest/v1/verification_status_history", {
      method: "POST",
      body: {
        application_id: application.id,
        user_id: input.userId,
        from_status: "not_applied",
        to_status: "awaiting_payment",
        actor_user_id: input.userId,
        actor_role: category,
        reason: isRenewal
          ? "Verification renewal application initiated."
          : "Verification application initiated.",
        metadata: {
          fee_kobo: pricing.price_kobo,
          validity_months: pricing.validity_months,
          is_renewal: isRenewal,
        },
      },
    });

    await emitVerificationInAppNotification({
      userId: input.userId,
      category,
      applicationId: application.id,
      notificationType: "verification_initiated",
      title: isRenewal
        ? "Verification Renewal Initiated"
        : "Verification Application Initiated",
      body: `Your ${pricing.display_name} ${isRenewal ? "renewal " : ""}application (${application.reference_code}) has been created for ₦${Math.round(Number(pricing.price_kobo) / 100).toLocaleString("en-NG")}. Complete payment via Paystack to submit it for administrator review.`,
      dedupeKey: `initiated_${application.id}`,
      metadata: { reference_code: application.reference_code, is_renewal: isRenewal },
    });
  }

  const paymentReference = generatePaymentReference(category);
  const callbackUrl =
    input.callbackUrl && /^https?:\/\//i.test(input.callbackUrl)
      ? input.callbackUrl
      : defaultCallbackUrlForCategory(category, paymentReference);

  // Mirror transaction into existing payment_transactions ledger
  let paymentTransactionId: string | null = null;
  const ledgerRes = await supabaseAdminFetch<Array<{ id: string }>>(
    "/rest/v1/payment_transactions?select=id",
    {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        reference: paymentReference,
        booking_id: null,
        user_id: input.userId,
        amount_kobo: pricing.price_kobo,
        currency: "NGN",
        channel: "paystack",
        status: "pending",
        idempotency_key: `ver_${paymentReference}`,
        metadata: {
          payment_purpose: "paid_verification",
          application_id: application.id,
          application_reference: application.reference_code,
          category,
          is_renewal: isRenewal,
        },
      },
    }
  );
  if (ledgerRes.ok && Array.isArray(ledgerRes.data) && ledgerRes.data[0]?.id) {
    paymentTransactionId = ledgerRes.data[0].id;
  }

  // Create verification_payments record BEFORE contacting Paystack
  const vpInsert = await supabaseAdminFetch<VerificationPaymentRecord[]>(
    "/rest/v1/verification_payments?select=*",
    {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        application_id: application.id,
        user_id: input.userId,
        category,
        reference: paymentReference,
        expected_amount_kobo: pricing.price_kobo,
        currency_code: "NGN",
        status: "initialized",
        payment_transaction_id: paymentTransactionId,
      },
    }
  );

  if (!vpInsert.ok || !Array.isArray(vpInsert.data) || !vpInsert.data[0]) {
    return {
      ok: false,
      code: "PAYMENT_RECORD_FAILED",
      message: (!vpInsert.ok ? vpInsert.message : null) || "Failed to persist verification payment record.",
    };
  }

  // Initialize transaction on Paystack API (server-side)
  try {
    const paystackRes = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: input.userEmail,
        amount: pricing.price_kobo,
        currency: "NGN",
        reference: paymentReference,
        callback_url: callbackUrl,
        metadata: {
          payment_purpose: "paid_verification",
          application_id: application.id,
          application_reference: application.reference_code,
          user_id: input.userId,
          category,
          expected_amount_kobo: pricing.price_kobo,
          is_renewal: isRenewal,
        },
      }),
      signal: AbortSignal.timeout(15000),
    });

    const json = (await paystackRes.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: { authorization_url?: string; access_code?: string; reference?: string };
    } | null;

    if (!paystackRes.ok || !json?.status || !json.data?.authorization_url) {
      const errMsg = json?.message || `Paystack initialization HTTP ${paystackRes.status}`;
      await supabaseAdminFetch("/rest/v1/rpc/record_verification_payment_outcome", {
        method: "POST",
        body: {
          p_reference: paymentReference,
          p_outcome: "failed",
          p_gateway_response: errMsg,
          p_source: "verify",
          p_raw_payload: json || {},
        },
      });
      return {
        ok: false,
        code: "PAYSTACK_INIT_FAILED",
        message: errMsg,
      };
    }

    await supabaseAdminFetch(
      `/rest/v1/verification_payments?reference=eq.${encodeURIComponent(paymentReference)}`,
      {
        method: "PATCH",
        body: {
          status: "pending",
          paystack_access_code: json.data.access_code || null,
          authorization_url: json.data.authorization_url,
          updated_at: new Date().toISOString(),
        },
      }
    );

    return {
      ok: true,
      applicationId: application.id,
      applicationReference: application.reference_code,
      paymentReference,
      authorizationUrl: json.data.authorization_url,
      accessCode: json.data.access_code,
      amountKobo: pricing.price_kobo,
      currency: "NGN",
      category,
      validityMonths: pricing.validity_months,
      isRenewal,
    };
  } catch (err: any) {
    const errMsg = err?.message || "Network error while initializing Paystack checkout.";
    await supabaseAdminFetch("/rest/v1/rpc/record_verification_payment_outcome", {
      method: "POST",
      body: {
        p_reference: paymentReference,
        p_outcome: "failed",
        p_gateway_response: errMsg,
        p_source: "verify",
        p_raw_payload: {},
      },
    });
    return {
      ok: false,
      code: "PAYSTACK_NETWORK_ERROR",
      message: errMsg,
    };
  }
}

export interface VerifyVerificationPaymentResult {
  ok: boolean;
  code?: string;
  message?: string;
  idempotent?: boolean;
  reference?: string;
  paymentStatus?: string;
  applicationId?: string;
  applicationStatus?: PaidVerificationStatus;
  isBadgeActive?: boolean;
}

/**
 * Independently verifies a Paystack verification transaction server-side.
 * Enforces ownership, exact expected amount (kobo), NGN currency, reference,
 * and category validation. NEVER auto-approves the badge.
 */
export async function verifyVerificationPayment(input: {
  reference: string;
  requestingUserId?: string;
  isAdmin?: boolean;
  source?: "verify" | "reconcile";
}): Promise<VerifyVerificationPaymentResult> {
  const cleanRef = input.reference?.trim();
  if (!cleanRef || !isVerificationReference(cleanRef)) {
    return {
      ok: false,
      code: "INVALID_REFERENCE",
      message: "Invalid verification payment reference format.",
    };
  }

  const paymentRes = await supabaseAdminFetch<VerificationPaymentRecord[]>(
    `/rest/v1/verification_payments?reference=eq.${encodeURIComponent(cleanRef)}&limit=1&select=*`
  );
  const payment = paymentRes.ok && Array.isArray(paymentRes.data) ? paymentRes.data[0] : null;
  if (!payment) {
    return {
      ok: false,
      code: "PAYMENT_NOT_FOUND",
      message: "Verification payment reference was not found.",
    };
  }

  // Transaction ownership validation
  if (input.requestingUserId && !input.isAdmin && payment.user_id !== input.requestingUserId) {
    return {
      ok: false,
      code: "FORBIDDEN_OWNERSHIP",
      message: "You do not have permission to verify another user's payment reference.",
    };
  }

  const secretKey = getPaystackSecretKey();
  if (!secretKey) {
    return {
      ok: false,
      code: "PAYSTACK_NOT_CONFIGURED",
      message: "Paystack secret key is not configured on the server.",
    };
  }

  let paystackJson: any = null;
  try {
    const res = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(cleanRef)}`,
      {
        headers: { Authorization: `Bearer ${secretKey}` },
        signal: AbortSignal.timeout(15000),
      }
    );
    paystackJson = await res.json().catch(() => null);
    if (!res.ok || !paystackJson?.status || !paystackJson?.data) {
      return {
        ok: false,
        code: "PAYSTACK_VERIFY_FAILED",
        message: paystackJson?.message || `Paystack verify returned HTTP ${res.status}.`,
      };
    }
  } catch (err: any) {
    return {
      ok: false,
      code: "PAYSTACK_NETWORK_ERROR",
      message: err?.message || "Failed to contact Paystack verification API.",
    };
  }

  return await reconcilePaystackDataIntoDb({
    payment,
    data: paystackJson.data,
    source: input.source || "verify",
    rawPayload: paystackJson,
  });
}

/**
 * Shared validation + atomic DB transition for both Paystack verify API & webhooks.
 * Enforces reference, amount, currency, user_id, and category validation.
 */
async function reconcilePaystackDataIntoDb(params: {
  payment: VerificationPaymentRecord;
  data: {
    id?: number | string;
    reference?: string;
    amount?: number;
    currency?: string;
    status?: string;
    channel?: string;
    gateway_response?: string;
    paid_at?: string;
    metadata?: Record<string, unknown>;
  };
  source: "verify" | "webhook" | "reconcile";
  webhookEventId?: string;
  rawPayload: Record<string, unknown>;
}): Promise<VerifyVerificationPaymentResult> {
  const { payment, data, source, webhookEventId, rawPayload } = params;
  const gatewayStatus = String(data.status || "").toLowerCase();
  const paidAmount = typeof data.amount === "number" ? Math.round(data.amount) : null;
  const paidCurrency = data.currency ? String(data.currency).trim().toUpperCase() : null;
  const meta = (data.metadata && typeof data.metadata === "object" ? data.metadata : {}) as Record<string, unknown>;

  let outcome: "success" | "failed" | "abandoned" | "pending" | "mismatch_rejected" = "pending";
  let mismatchReason: string | null = null;

  if (gatewayStatus === "success") {
    if (data.reference && data.reference !== payment.reference) {
      outcome = "mismatch_rejected";
      mismatchReason = `Reference mismatch: expected ${payment.reference}, received ${data.reference}.`;
    } else if (paidAmount === null || paidAmount !== Number(payment.expected_amount_kobo)) {
      outcome = "mismatch_rejected";
      mismatchReason = `Amount mismatch: expected ${payment.expected_amount_kobo} kobo, received ${paidAmount ?? "null"} kobo.`;
    } else if (!paidCurrency || paidCurrency !== "NGN") {
      outcome = "mismatch_rejected";
      mismatchReason = `Currency mismatch: expected NGN, received ${paidCurrency ?? "null"}.`;
    } else if (meta.user_id && String(meta.user_id) !== payment.user_id) {
      outcome = "mismatch_rejected";
      mismatchReason = "Transaction user ownership metadata mismatch.";
    } else if (meta.category && String(meta.category) !== payment.category) {
      outcome = "mismatch_rejected";
      mismatchReason = "Transaction verification category metadata mismatch.";
    } else if (meta.application_id && String(meta.application_id) !== payment.application_id) {
      outcome = "mismatch_rejected";
      mismatchReason = "Transaction application ID metadata mismatch.";
    } else {
      outcome = "success";
    }
  } else if (gatewayStatus === "failed" || gatewayStatus === "reversed") {
    outcome = "failed";
  } else if (gatewayStatus === "abandoned") {
    outcome = "abandoned";
  } else {
    outcome = "pending";
  }

  const rpcRes = await supabaseAdminFetch<{
    ok: boolean;
    code?: string;
    message?: string;
    idempotent?: boolean;
    payment_status?: string;
    mismatch_reason?: string | null;
    application_id?: string;
    application_status?: PaidVerificationStatus;
    is_badge_active?: boolean;
  }>("/rest/v1/rpc/record_verification_payment_outcome", {
    method: "POST",
    body: {
      p_reference: payment.reference,
      p_outcome: outcome,
      p_paid_amount_kobo: paidAmount,
      p_paid_currency: paidCurrency,
      p_paystack_transaction_id: data.id != null ? String(data.id) : null,
      p_channel: data.channel || null,
      p_gateway_response: data.gateway_response || null,
      p_paid_at: data.paid_at || null,
      p_mismatch_reason: mismatchReason,
      p_webhook_event_id: webhookEventId || null,
      p_source: source,
      p_raw_payload: rawPayload,
    },
  });

  if (!rpcRes.ok || !rpcRes.data) {
    return {
      ok: false,
      code: "DB_RECONCILE_FAILED",
      message: (!rpcRes.ok ? rpcRes.message : null) || "Failed to record verification payment outcome.",
    };
  }

  // Post verified badge revenue into the unified central financial ledger (idempotent)
  if (rpcRes.data.payment_status === "success") {
    const vpLookup = await supabaseAdminFetch<Array<{ payment_transaction_id: string | null }>>(
      `/rest/v1/verification_payments?reference=eq.${encodeURIComponent(payment.reference)}&select=payment_transaction_id&limit=1`
    );
    const paymentTxId = vpLookup.ok && vpLookup.data?.[0]?.payment_transaction_id;
    if (paymentTxId) {
      const gatewayFeeKobo = Number.isFinite(Number((data as { fees?: number }).fees))
        ? Math.max(0, Math.round(Number((data as { fees?: number }).fees)))
        : 0;
      await recordPlatformRevenueToLedger({
        paymentTransactionId: paymentTxId,
        revenueStream: "verification_payment",
        sourceEntityType: "verification_application",
        sourceEntityId: rpcRes.data.application_id || payment.application_id || null,
        description: `Verified badge application payment (${payment.category}): ${payment.reference}`,
        gatewayFeeKobo,
        actorUserId: payment.user_id,
      });
    }
  }

  // Emit deduplicated multi-channel notifications on verified payment (Payment Confirmed + Under Review) or failure
  if (!rpcRes.data.idempotent && rpcRes.data.application_id) {
    const appLookup = await supabaseAdminFetch<Array<{ is_renewal: boolean; reference_code: string }>>(
      `/rest/v1/verification_applications?id=eq.${encodeURIComponent(rpcRes.data.application_id)}&limit=1&select=is_renewal,reference_code`
    );
    const appInfo = appLookup.ok && Array.isArray(appLookup.data) ? appLookup.data[0] : null;
    const isRenewal = Boolean(appInfo?.is_renewal);
    const amountFormatted = `₦${Math.round(Number(payment.expected_amount_kobo) / 100).toLocaleString("en-NG")}`;

    if (rpcRes.data.payment_status === "success") {
      // 1. Successful payment / renewal payment confirmed
      await emitVerificationInAppNotification({
        userId: payment.user_id,
        category: payment.category,
        applicationId: rpcRes.data.application_id,
        notificationType: isRenewal
          ? "verification_renewal_payment_confirmed"
          : "verification_payment_confirmed",
        title: isRenewal
          ? "Renewal Payment Confirmed"
          : "Verification Payment Confirmed",
        body: `Your Paystack payment (${payment.reference}) of ${amountFormatted} has been independently verified.`,
        dedupeKey: `pay_confirmed_${payment.reference}`,
        sendEmail: false,
        metadata: { reference: payment.reference, amount_kobo: payment.expected_amount_kobo, is_renewal: isRenewal },
      });

      // 2. Application moved to Under Review (in-app + email)
      await emitVerificationInAppNotification({
        userId: payment.user_id,
        category: payment.category,
        applicationId: rpcRes.data.application_id,
        notificationType: "verification_under_review",
        title: isRenewal
          ? "Renewal Under Review"
          : "Payment Confirmed — Verification Under Review",
        body: `Your Paystack payment (${payment.reference}) of ${amountFormatted} has been confirmed. Your ${isRenewal ? "renewal " : ""}application (${appInfo?.reference_code || payment.reference}) is now Under Review by EasyLife administrators. Payment alone does not activate your verification badge.`,
        dedupeKey: `pay_success_${payment.reference}`,
        metadata: { reference: payment.reference, amount_kobo: payment.expected_amount_kobo, is_renewal: isRenewal },
      });
    } else if (
      rpcRes.data.payment_status === "failed" ||
      rpcRes.data.payment_status === "mismatch_rejected"
    ) {
      await emitVerificationInAppNotification({
        userId: payment.user_id,
        category: payment.category,
        applicationId: rpcRes.data.application_id,
        notificationType: "verification_payment_failed",
        title: "Verification Payment Failed",
        body: `Your verification payment (${payment.reference}) could not be completed. ${rpcRes.data.mismatch_reason || "Please try again from your Get Verified dashboard."}`,
        dedupeKey: `pay_failed_${payment.reference}`,
        metadata: { reference: payment.reference, status: rpcRes.data.payment_status },
      });
    }
  }

  return {
    ok: Boolean(rpcRes.data.ok),
    code:
      rpcRes.data.payment_status === "mismatch_rejected"
        ? "PAYMENT_VALIDATION_MISMATCH"
        : rpcRes.data.code,
    message:
      rpcRes.data.mismatch_reason ||
      (rpcRes.data.payment_status === "success"
        ? "Payment verified. Your verification application is now Under Review by an administrator."
        : rpcRes.data.message || `Payment status: ${rpcRes.data.payment_status}`),
    idempotent: Boolean(rpcRes.data.idempotent),
    reference: payment.reference,
    paymentStatus: rpcRes.data.payment_status,
    applicationId: rpcRes.data.application_id,
    applicationStatus: rpcRes.data.application_status,
    isBadgeActive: Boolean(rpcRes.data.is_badge_active),
  };
}

/**
 * Idempotent Paystack webhook processor for paid verification events.
 * Invoked from /api/webhooks/paystack AFTER HMAC-SHA512 signature validation.
 */
export async function processVerificationWebhookEvent(payload: {
  event: string;
  data?: {
    id?: number | string;
    reference?: string;
    amount?: number;
    currency?: string;
    status?: string;
    channel?: string;
    gateway_response?: string;
    paid_at?: string;
    metadata?: Record<string, unknown>;
  };
}): Promise<{ processed: boolean; idempotent?: boolean; status: string; reason?: string }> {
  const eventType = String(payload.event || "unknown");
  const data = payload.data;
  const reference = data?.reference?.trim();

  if (!reference) {
    return { processed: false, status: "ignored", reason: "Missing transaction reference." };
  }

  const paystackId = data?.id != null ? String(data.id) : "none";
  const eventKey = `${eventType}:${reference}:${paystackId}`;

  // Insert into idempotency ledger; duplicate event_key returns empty representation with ignore-duplicates
  const ledgerRes = await supabaseAdminFetch<Array<{ id: string }>>(
    "/rest/v1/verification_webhook_events?on_conflict=event_key&select=id",
    {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
      body: {
        event_key: eventKey,
        event_type: eventType,
        reference,
        paystack_event_id: paystackId === "none" ? null : paystackId,
        signature_valid: true,
        processing_status: "received",
        payload,
      },
    }
  );

  if (ledgerRes.ok && Array.isArray(ledgerRes.data) && ledgerRes.data.length === 0) {
    return {
      processed: true,
      idempotent: true,
      status: "duplicate_webhook_ignored",
    };
  }

  const paymentRes = await supabaseAdminFetch<VerificationPaymentRecord[]>(
    `/rest/v1/verification_payments?reference=eq.${encodeURIComponent(reference)}&limit=1&select=*`
  );
  const payment = paymentRes.ok && Array.isArray(paymentRes.data) ? paymentRes.data[0] : null;

  if (!payment) {
    await supabaseAdminFetch(
      `/rest/v1/verification_webhook_events?event_key=eq.${encodeURIComponent(eventKey)}`,
      {
        method: "PATCH",
        body: { processing_status: "ignored_unknown_reference", processed_at: new Date().toISOString() },
      }
    );
    return { processed: false, status: "ignored", reason: "Verification payment reference not found." };
  }

  const normalizedStatus =
    eventType === "charge.success"
      ? data?.status || "success"
      : eventType === "charge.failed"
      ? "failed"
      : eventType === "charge.abandoned"
      ? "abandoned"
      : data?.status || "pending";

  const outcome = await reconcilePaystackDataIntoDb({
    payment,
    data: { ...data, status: normalizedStatus },
    source: "webhook",
    webhookEventId: eventKey,
    rawPayload: payload as Record<string, unknown>,
  });

  await supabaseAdminFetch(
    `/rest/v1/verification_webhook_events?event_key=eq.${encodeURIComponent(eventKey)}`,
    {
      method: "PATCH",
      body: {
        processing_status: outcome.ok ? `processed_${outcome.paymentStatus}` : `rejected_${outcome.code || "error"}`,
        processed_at: new Date().toISOString(),
      },
    }
  );

  return {
    processed: true,
    idempotent: outcome.idempotent,
    status: outcome.paymentStatus || (outcome.ok ? "processed" : "rejected"),
    reason: outcome.message,
  };
}

/**
 * Server-side reconciliation for delayed/missed Paystack webhooks.
 */
export async function reconcilePendingVerificationPayments(input: {
  userId?: string;
  applicationId?: string;
  limit?: number;
}): Promise<{ checked: number; updated: number; results: VerifyVerificationPaymentResult[] }> {
  const filters = ["status=in.(initialized,pending)", "order=created_at.desc"];
  if (input.userId) filters.push(`user_id=eq.${encodeURIComponent(input.userId)}`);
  if (input.applicationId) filters.push(`application_id=eq.${encodeURIComponent(input.applicationId)}`);
  filters.push(`limit=${Math.min(Math.max(input.limit || 20, 1), 50)}`);

  const pendingRes = await supabaseAdminFetch<VerificationPaymentRecord[]>(
    `/rest/v1/verification_payments?${filters.join("&")}&select=*`
  );
  const pending = pendingRes.ok && Array.isArray(pendingRes.data) ? pendingRes.data : [];

  const results: VerifyVerificationPaymentResult[] = [];
  let updated = 0;

  for (const p of pending) {
    const res = await verifyVerificationPayment({
      reference: p.reference,
      isAdmin: true,
      source: "reconcile",
    });
    results.push(res);
    if (res.paymentStatus && res.paymentStatus !== "pending" && res.paymentStatus !== "initialized") {
      updated += 1;
    }
  }

  return { checked: pending.length, updated, results };
}

/**
 * Applicant submits written response when status is `additional_info_required`.
 */
export async function submitAdditionalInfoResponse(input: {
  applicationId: string;
  userId: string;
  response: string;
}): Promise<{ ok: boolean; status?: string; message?: string }> {
  const rpcRes = await supabaseAdminFetch<{
    ok: boolean;
    application_id?: string;
    status?: string;
    message?: string;
  }>("/rest/v1/rpc/submit_verification_additional_info", {
    method: "POST",
    body: {
      p_application_id: input.applicationId,
      p_user_id: input.userId,
      p_response: input.response,
    },
  });

  if (!rpcRes.ok || !rpcRes.data) {
    return {
      ok: false,
      message: (!rpcRes.ok ? rpcRes.message : null) || "Failed to submit written clarification.",
    };
  }

  if (rpcRes.data.ok) {
    const appLookup = await supabaseAdminFetch<
      Array<{ category: VerificationCategory; reference_code: string }>
    >(
      `/rest/v1/verification_applications?id=eq.${encodeURIComponent(input.applicationId)}&limit=1&select=category,reference_code`
    );
    const appMeta = appLookup.ok && Array.isArray(appLookup.data) ? appLookup.data[0] : null;
    if (appMeta) {
      const responseStamp = Date.now();
      // Notify applicant confirmation
      await emitVerificationInAppNotification({
        userId: input.userId,
        category: appMeta.category,
        applicationId: input.applicationId,
        notificationType: "verification_response_received",
        title: "Clarification Received — Back Under Review",
        body: `We received your written clarification for verification application ${appMeta.reference_code}. Your application is back Under Review by EasyLife administrators.`,
        dedupeKey: `user_resp_${input.applicationId}_${responseStamp}`,
        metadata: { reference_code: appMeta.reference_code },
      });

      // Notify active administrators that clarification arrived
      const adminsRes = await supabaseAdminFetch<Array<{ id: string }>>(
        "/rest/v1/profiles?primary_role=eq.admin&is_active=eq.true&deleted_at=is.null&limit=10&select=id"
      );
      if (adminsRes.ok && Array.isArray(adminsRes.data)) {
        for (const adm of adminsRes.data) {
          await emitVerificationInAppNotification({
            userId: adm.id,
            category: appMeta.category,
            applicationId: input.applicationId,
            notificationType: "verification_response_received",
            title: `Applicant Clarification Received (${appMeta.reference_code})`,
            body: `An applicant submitted requested written clarification for ${appMeta.category} verification application ${appMeta.reference_code}. Ready for admin review.`,
            actionUrl: "/admin/paid-verifications",
            dedupeKey: `admin_resp_${adm.id}_${input.applicationId}_${responseStamp}`,
            sendEmail: false,
            metadata: { reference_code: appMeta.reference_code, applicant_id: input.userId },
          });
        }
      }
    }
  }

  return rpcRes.data;
}

/**
 * Admin executes approve / reject / request_info / suspend / reinstate / revoke.
 */
export async function adminDecideVerification(input: {
  applicationId: string;
  adminUserId: string;
  decision: AdminVerificationDecision;
  reason?: string;
  adminNotes?: string;
}): Promise<{
  ok: boolean;
  message?: string;
  applicationId?: string;
  previousStatus?: string;
  status?: PaidVerificationStatus;
  isBadgeActive?: boolean;
  activatedAt?: string | null;
  expiresAt?: string | null;
}> {
  const rpcRes = await supabaseAdminFetch<{
    ok: boolean;
    message?: string;
    application_id?: string;
    previous_status?: string;
    status?: PaidVerificationStatus;
    is_badge_active?: boolean;
    activated_at?: string | null;
    expires_at?: string | null;
  }>("/rest/v1/rpc/admin_decide_verification_application", {
    method: "POST",
    body: {
      p_application_id: input.applicationId,
      p_admin_user_id: input.adminUserId,
      p_decision: input.decision,
      p_reason: input.reason || null,
      p_admin_notes: input.adminNotes || null,
    },
  });

  if (!rpcRes.ok || !rpcRes.data) {
    return {
      ok: false,
      message: (!rpcRes.ok ? rpcRes.message : null) || "Failed to execute administrator verification decision.",
    };
  }

  if (rpcRes.data.ok) {
    // Immediately invalidate cached public profiles, search results, Business Hub & job listings
    if (
      input.decision === "approve" ||
      input.decision === "suspend" ||
      input.decision === "reinstate" ||
      input.decision === "revoke"
    ) {
      revalidatePublicBadgeSurfaces();
    }

    // Load target user & category to dispatch multi-channel decision notifications
    const appLookup = await supabaseAdminFetch<
      Array<{ user_id: string; category: VerificationCategory; reference_code: string; is_renewal: boolean }>
    >(
      `/rest/v1/verification_applications?id=eq.${encodeURIComponent(input.applicationId)}&limit=1&select=user_id,category,reference_code,is_renewal`
    );
    const appMeta = appLookup.ok && Array.isArray(appLookup.data) ? appLookup.data[0] : null;

    if (appMeta) {
      const expiryFormatted = rpcRes.data.expires_at
        ? new Date(rpcRes.data.expires_at).toLocaleDateString("en-NG", {
            year: "numeric",
            month: "short",
            day: "numeric",
          })
        : null;
      const decisionStamp = Date.now();

      if (input.decision === "approve") {
        await emitVerificationInAppNotification({
          userId: appMeta.user_id,
          category: appMeta.category,
          applicationId: input.applicationId,
          notificationType: appMeta.is_renewal
            ? "verification_renewal_approved"
            : "verification_approved",
          title: appMeta.is_renewal
            ? "Verification Renewal Approved"
            : "Verification Application Approved",
          body: `Congratulations! Your ${appMeta.category} verification ${appMeta.is_renewal ? "renewal " : ""}application (${appMeta.reference_code}) has been approved by an EasyLife administrator${expiryFormatted ? ` and is valid until ${expiryFormatted}` : ""}.`,
          dedupeKey: `decision_approve_${input.applicationId}_${decisionStamp}`,
          metadata: {
            decision: input.decision,
            reference_code: appMeta.reference_code,
            is_renewal: appMeta.is_renewal,
            expires_at: rpcRes.data.expires_at || null,
          },
        });

        await emitVerificationInAppNotification({
          userId: appMeta.user_id,
          category: appMeta.category,
          applicationId: input.applicationId,
          notificationType: "verification_activated",
          title: "Verification Badge Activated",
          body: `Your blue Verified ${appMeta.category.charAt(0).toUpperCase()}${appMeta.category.slice(1)} badge is now active across EasyLife${expiryFormatted ? ` until ${expiryFormatted}` : ""}.`,
          dedupeKey: `badge_activated_${input.applicationId}_${decisionStamp}`,
          sendEmail: false,
          metadata: {
            reference_code: appMeta.reference_code,
            activated_at: rpcRes.data.activated_at || null,
            expires_at: rpcRes.data.expires_at || null,
          },
        });
      } else {
        const notifCopy: Record<
          Exclude<AdminVerificationDecision, "approve">,
          { type: string; title: string; body: string }
        > = {
          reject: {
            type: "verification_rejected",
            title: "Verification Application Not Approved",
            body: `Your verification application (${appMeta.reference_code}) was not approved. Reason: ${input.reason || "Please review your account details and contact support."}`,
          },
          request_info: {
            type: "verification_additional_info_required",
            title: "Additional Clarification Requested for Verification",
            body: `An administrator requested written clarification for your verification application (${appMeta.reference_code}): "${input.reason || "Please log in to respond."}"`,
          },
          suspend: {
            type: "verification_suspended",
            title: "Verification Status Suspended",
            body: `Your verification (${appMeta.reference_code}) has been temporarily suspended and your public badge has been hidden. Reason: ${input.reason || "Administrative compliance review."}`,
          },
          reinstate: {
            type: "verification_reinstated",
            title: "Verification Status Reinstated",
            body: `Your verification (${appMeta.reference_code}) has been reinstated by an EasyLife administrator.`,
          },
          revoke: {
            type: "verification_revoked",
            title: "Verification Status Revoked",
            body: `Your verification (${appMeta.reference_code}) has been permanently revoked and your public badge has been removed. Reason: ${input.reason || "Policy violation."}`,
          },
        };

        const msg = notifCopy[input.decision];
        await emitVerificationInAppNotification({
          userId: appMeta.user_id,
          category: appMeta.category,
          applicationId: input.applicationId,
          notificationType: msg.type,
          title: msg.title,
          body: msg.body,
          dedupeKey: `decision_${input.decision}_${input.applicationId}_${decisionStamp}`,
          metadata: {
            decision: input.decision,
            reference_code: appMeta.reference_code,
            reason: input.reason || null,
          },
        });
      }
    }
  }

  return {
    ok: Boolean(rpcRes.data.ok),
    message: rpcRes.data.message,
    applicationId: rpcRes.data.application_id,
    previousStatus: rpcRes.data.previous_status,
    status: rpcRes.data.status,
    isBadgeActive: rpcRes.data.is_badge_active,
    activatedAt: rpcRes.data.activated_at,
    expiresAt: rpcRes.data.expires_at,
  };
}

/**
 * Admin updates configurable fee, validity period, or enablement for a category.
 */
export async function adminUpdateVerificationPricing(input: {
  category: VerificationCategory;
  priceNaira?: number;
  validityMonths?: number;
  isEnabled?: boolean;
  description?: string;
  adminUserId: string;
}): Promise<{ ok: boolean; config?: VerificationPricingConfig; message?: string }> {
  const existing = await getVerificationPricingForCategory(input.category);
  if (!existing) {
    return { ok: false, message: "Verification category not found." };
  }

  const patch: Record<string, unknown> = {
    updated_by: input.adminUserId,
    updated_at: new Date().toISOString(),
  };

  if (typeof input.priceNaira === "number") {
    if (!Number.isFinite(input.priceNaira) || input.priceNaira < 100 || input.priceNaira > 10000000) {
      return { ok: false, message: "Price must be between ₦100 and ₦10,000,000." };
    }
    patch.price_kobo = Math.round(input.priceNaira * 100);
  }

  if (typeof input.validityMonths === "number") {
    const months = Math.round(input.validityMonths);
    if (months < 1 || months > 60) {
      return { ok: false, message: "Validity period must be between 1 and 60 months." };
    }
    patch.validity_months = months;
  }

  if (typeof input.isEnabled === "boolean") {
    patch.is_enabled = input.isEnabled;
  }

  if (typeof input.description === "string") {
    patch.description = input.description.trim().slice(0, 500) || null;
  }

  const res = await supabaseAdminFetch<VerificationPricingConfig[]>(
    `/rest/v1/verification_pricing_configs?category=eq.${encodeURIComponent(input.category)}&select=*`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: patch,
    }
  );

  if (!res.ok || !Array.isArray(res.data) || !res.data[0]) {
    return {
      ok: false,
      message: (!res.ok ? res.message : null) || "Failed to update verification pricing configuration.",
    };
  }

  const updated = res.data[0];

  await supabaseAdminFetch("/rest/v1/audit_logs", {
    method: "POST",
    body: {
      actor_user_id: input.adminUserId,
      actor_role: "admin",
      action: "verification_pricing_updated",
      entity_type: "verification_pricing_config",
      entity_id: input.category,
      old_values: {
        price_kobo: existing.price_kobo,
        validity_months: existing.validity_months,
        is_enabled: existing.is_enabled,
      },
      new_values: {
        price_kobo: updated.price_kobo,
        validity_months: updated.validity_months,
        is_enabled: updated.is_enabled,
      },
      metadata: { category: input.category },
    },
  });

  return { ok: true, config: updated };
}

/**
 * Server-side expiry & upcoming-expiry sweep (Stage 3).
 *
 * 1. Marks all elapsed approved verifications (`expires_at <= now()`) as `expired`
 *    and deactivates their public badge (`is_badge_active = false`).
 * 2. Dispatches deduplicated `verification_expired` notifications (in-app + email).
 * 3. Queries active verifications expiring within 30 days (and 7 days) and sends
 *    deduplicated `verification_upcoming_expiry` reminders.
 * 4. Revalidates cached public badge surfaces immediately when any badge expires.
 */
export async function runVerificationExpirySweep(): Promise<{
  expiredCount: number;
  upcomingRemindersSent: number;
  expiredApplicationIds: string[];
}> {
  const expireRes = await supabaseAdminFetch<{
    expired_count: number;
    expired: Array<{
      application_id: string;
      user_id: string;
      category: VerificationCategory;
      reference_code: string;
      expires_at: string;
    }>;
  }>("/rest/v1/rpc/expire_elapsed_verifications_detailed", {
    method: "POST",
    body: {},
  });

  const expiredItems =
    expireRes.ok && Array.isArray(expireRes.data?.expired) ? expireRes.data.expired : [];

  for (const item of expiredItems) {
    await emitVerificationInAppNotification({
      userId: item.user_id,
      category: item.category,
      applicationId: item.application_id,
      notificationType: "verification_expired",
      title: "Your EasyLife Verification Has Expired",
      body: `Your ${item.category} verification (${item.reference_code}) expired on ${new Date(item.expires_at).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" })} and your public verification badge has been removed. You can renew anytime from your Get Verified dashboard.`,
      dedupeKey: `expired_${item.application_id}_${item.expires_at}`,
      metadata: {
        reference_code: item.reference_code,
        expired_at: item.expires_at,
      },
    });
  }

  if (expiredItems.length > 0) {
    revalidatePublicBadgeSurfaces();
  }

  // Send deduplicated upcoming-expiry reminders (30-day and 7-day reminder windows)
  const upcomingRes = await supabaseAdminFetch<
    Array<{
      application_id: string;
      user_id: string;
      category: VerificationCategory;
      reference_code: string;
      expires_at: string;
      days_remaining: number;
    }>
  >("/rest/v1/rpc/get_upcoming_expiring_verifications", {
    method: "POST",
    body: { p_within_days: 30 },
  });

  const upcomingItems = upcomingRes.ok && Array.isArray(upcomingRes.data) ? upcomingRes.data : [];
  let upcomingRemindersSent = 0;

  for (const item of upcomingItems) {
    const windowTag = item.days_remaining <= 7 ? "7d" : "30d";
    const sent = await emitVerificationInAppNotification({
      userId: item.user_id,
      category: item.category,
      applicationId: item.application_id,
      notificationType: "verification_upcoming_expiry",
      title: `Verification Expiring in ${item.days_remaining} Day${item.days_remaining === 1 ? "" : "s"}`,
      body: `Your ${item.category} verification (${item.reference_code}) will expire on ${new Date(item.expires_at).toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" })}. Renew early from your Get Verified dashboard to extend from your current expiry date without interruption.`,
      dedupeKey: `upcoming_${windowTag}_${item.application_id}_${item.expires_at.slice(0, 10)}`,
      metadata: {
        reference_code: item.reference_code,
        expires_at: item.expires_at,
        days_remaining: item.days_remaining,
        window: windowTag,
      },
    });
    if (sent) upcomingRemindersSent += 1;
  }

  return {
    expiredCount: expiredItems.length,
    upcomingRemindersSent,
    expiredApplicationIds: expiredItems.map((i) => i.application_id),
  };
}
