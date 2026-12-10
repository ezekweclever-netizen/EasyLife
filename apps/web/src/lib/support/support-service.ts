/**
 * EasyLife Customer Support Enquiries Service (Stage 2)
 *
 * Manages straightforward Customer Support enquiries saved in `public.support_tickets`.
 * Notifies support administrators through the existing `notifications` table.
 * Strictly NOT a dispute-resolution system.
 */

import crypto from "crypto";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { storageService } from "@/lib/storage/storage-service";
import { dispatchPlatformNotification } from "@/lib/notifications/dispatch";
import {
  getSupportIssueCategoryLabel,
  type SupportAccountType,
  type SupportIssueCategory,
} from "./support-config";

export interface SupportEnquiryRecord {
  id: string;
  ticket_ref: string;
  user_id: string | null;
  sender_name: string | null;
  sender_email: string | null;
  sender_phone: string | null;
  account_type: string | null;
  issue_category: string | null;
  city: string | null;
  booking_reference: string | null;
  transaction_reference: string | null;
  subject: string;
  category: string;
  priority: string;
  status: "open" | "received" | "in_progress" | "resolved" | "closed";
  user_message: string;
  ai_summary: string | null;
  resolution_notes: string | null;
  internal_notes: string | null;
  attachment_bucket: string | null;
  attachment_path: string | null;
  attachment_name: string | null;
  attachment_signed_url?: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateSupportEnquiryInput {
  userId?: string | null;
  fullName: string;
  email: string;
  phone?: string | null;
  accountType: SupportAccountType;
  issueCategory: SupportIssueCategory;
  city?: string | null;
  bookingReference?: string | null;
  transactionReference?: string | null;
  subject: string;
  description: string;
  attachmentBucket?: string | null;
  attachmentPath?: string | null;
  attachmentName?: string | null;
  clientIp?: string;
}

export function generateSupportReference(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `EL-SUP-${datePart}-${rand}`;
}

export async function createSupportEnquiry(input: CreateSupportEnquiryInput): Promise<{
  ok: boolean;
  reference?: string;
  enquiryId?: string;
  error?: string;
}> {
  const ticketRef = generateSupportReference();
  const categoryLabel = getSupportIssueCategoryLabel(input.issueCategory);

  const formattedBody = [
    `Sender: ${input.fullName} <${input.email}>`,
    input.phone ? `Phone: ${input.phone}` : null,
    `Account Type: ${input.accountType.replace(/_/g, " ")}`,
    `Issue Category: ${categoryLabel}`,
    input.city ? `City: ${input.city}` : null,
    input.bookingReference ? `Booking Reference: ${input.bookingReference}` : null,
    input.transactionReference ? `Transaction Reference: ${input.transactionReference}` : null,
    "",
    input.description,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  const res = await supabaseAdminFetch<Array<{ id: string; ticket_ref: string }>>(
    "/rest/v1/support_tickets?select=id,ticket_ref",
    {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        ticket_ref: ticketRef,
        user_id: input.userId || null,
        session_id: `web-support-${input.clientIp || "direct"}`,
        sender_name: input.fullName.trim(),
        sender_email: input.email.trim().toLowerCase(),
        sender_phone: input.phone?.trim() || null,
        account_type: input.accountType,
        issue_category: input.issueCategory,
        city: input.city?.trim() || null,
        booking_reference: input.bookingReference?.trim() || null,
        transaction_reference: input.transactionReference?.trim() || null,
        subject: input.subject.trim(),
        category: input.issueCategory,
        priority: ["payment_issue", "bank_withdrawal_issue"].includes(input.issueCategory)
          ? "high"
          : "medium",
        status: "received",
        user_message: formattedBody,
        ai_summary: `${categoryLabel} from ${input.fullName.trim()} (${input.accountType.replace(/_/g, " ")})`,
        attachment_bucket: input.attachmentBucket || null,
        attachment_path: input.attachmentPath || null,
        attachment_name: input.attachmentName || null,
      },
    }
  );

  if (!res.ok || !res.data?.[0]) {
    return {
      ok: false,
      error: (!res.ok ? res.message : null) || "Unable to save your support request right now.",
    };
  }

  const created = res.data[0];

  // Notify active Support & Super Administrators via existing notifications table
  try {
    const adminsRes = await supabaseAdminFetch<Array<{ user_id: string }>>(
      "/rest/v1/admin_accounts?select=user_id&status=eq.active&admin_role=in.(super_admin,support_admin,operations_admin)&limit=25"
    );
    const adminIds = (adminsRes.ok && Array.isArray(adminsRes.data) ? adminsRes.data : [])
      .map((a) => a.user_id)
      .filter(Boolean);

    if (adminIds.length > 0) {
      const refHint = input.bookingReference
        ? ` (Booking: ${input.bookingReference})`
        : input.transactionReference
          ? ` (Tx: ${input.transactionReference})`
          : "";
      await Promise.allSettled(
        adminIds.map((uid) =>
          dispatchPlatformNotification({
            userId: uid,
            notificationType: "support_enquiry",
            title: `New Support Enquiry ${ticketRef}`,
            body: `${input.fullName.trim()} submitted a ${categoryLabel}${refHint}: ${input.subject.trim()}`,
            actionUrl: "/admin/support",
            entityType: "support_ticket",
            entityId: created.id,
            channels: ["in_app"],
            metadata: {
              ticket_ref: ticketRef,
              issue_category: input.issueCategory,
              booking_reference: input.bookingReference || null,
              transaction_reference: input.transactionReference || null,
            },
          })
        )
      );
    }
  } catch (err) {
    console.warn("[Support] Admin notification skipped:", err);
  }

  return {
    ok: true,
    reference: created.ticket_ref,
    enquiryId: created.id,
  };
}

export async function listSupportEnquiriesForAdmin(params?: {
  status?: string | null;
  category?: string | null;
}): Promise<SupportEnquiryRecord[]> {
  const filters: string[] = ["select=*", "order=created_at.desc", "limit=100"];
  if (params?.status && params.status !== "all") {
    if (params.status === "received") {
      filters.push("status=in.(received,open)");
    } else {
      filters.push(`status=eq.${encodeURIComponent(params.status)}`);
    }
  }
  if (params?.category && params.category !== "all") {
    filters.push(`issue_category=eq.${encodeURIComponent(params.category)}`);
  }

  const res = await supabaseAdminFetch<SupportEnquiryRecord[]>(
    `/rest/v1/support_tickets?${filters.join("&")}`
  );
  const rows = res.ok && Array.isArray(res.data) ? res.data : [];

  return Promise.all(
    rows.map(async (row) => {
      let signedUrl: string | null = null;
      if (row.attachment_bucket && row.attachment_path) {
        try {
          const signed = await storageService.createSignedUrl(
            row.attachment_bucket as any,
            row.attachment_path,
            3600
          );
          signedUrl = signed.signedUrl || null;
        } catch {
          signedUrl = null;
        }
      }
      return {
        ...row,
        attachment_signed_url: signedUrl,
      };
    })
  );
}

export async function updateSupportEnquiryByAdmin(params: {
  enquiryId: string;
  status: "received" | "in_progress" | "resolved";
  internalNotes?: string | null;
  resolutionNotes?: string | null;
  actorUserId: string;
}): Promise<{ ok: boolean; error?: string }> {
  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    status: params.status,
    updated_at: nowIso,
  };
  if (params.internalNotes !== undefined) {
    patch.internal_notes = params.internalNotes?.trim() || null;
  }
  if (params.resolutionNotes !== undefined) {
    patch.resolution_notes = params.resolutionNotes?.trim() || null;
  }
  if (params.status === "resolved") {
    patch.resolved_by = params.actorUserId;
    patch.resolved_at = nowIso;
  }

  const res = await supabaseAdminFetch(
    `/rest/v1/support_tickets?id=eq.${encodeURIComponent(params.enquiryId)}`,
    { method: "PATCH", body: patch }
  );

  if (!res.ok) {
    return { ok: false, error: res.message || "Failed to update support enquiry." };
  }

  await supabaseAdminFetch("/rest/v1/audit_logs", {
    method: "POST",
    body: {
      actor_user_id: params.actorUserId,
      action: "support.enquiry_updated",
      entity_type: "support_ticket",
      entity_id: params.enquiryId,
      new_values: { status: params.status },
    },
  });

  return { ok: true };
}
