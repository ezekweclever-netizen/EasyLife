/**
 * EasyLife Super Admin Revenue Stream Controls Service (Stage 4)
 *
 * Manages independent ON/OFF switches for the 8 approved EasyLife revenue streams:
 *   1. booking_commission
 *   2. professional_subscription
 *   3. business_subscription
 *   4. employer_subscription
 *   5. verification_payment
 *   6. advertising
 *   7. job_posting
 *   8. premium_tools
 *
 * Corporate Contract Revenue Management is explicitly excluded.
 *
 * Security & Integrity Rules:
 * - Only active Super Administrators with `revenue_controls:edit` may toggle switches.
 * - Disabling a stream blocks NEW payment initiation (frontend + backend) while:
 *     * Preserving all historical financial records & ledger entries
 *     * Allowing legitimate previously initiated in-flight payments to verify within
 *       the stream's configured `in_flight_validity_hours` window (default 24h)
 *     * Preserving refunds, reversals, active subscriptions/badges, and ALL professional
 *       wallet balances & legitimate pending withdrawals.
 */

import { supabaseAdminFetch } from "@/lib/supabase/admin";
import type { AdminCheckResult } from "@/lib/auth/admin-guard";

export const CONTROLLED_REVENUE_STREAM_KEYS = [
  "booking_commission",
  "direct_payment_commission",
  "professional_subscription",
  "business_subscription",
  "employer_subscription",
  "verification_payment",
  "featured_listing",
  "advertising",
  "lead_generation",
  "job_posting",
  "premium_tools",
  "marketplace_rental_commission",
] as const;

export type ControlledRevenueStreamKey =
  (typeof CONTROLLED_REVENUE_STREAM_KEYS)[number];

export interface RevenueStreamControlRecord {
  stream_key: ControlledRevenueStreamKey;
  display_name: string;
  description: string;
  is_enabled: boolean;
  disabled_message: string;
  in_flight_validity_hours: number;
  display_order: number;
  last_changed_at: string;
  last_changed_by: string | null;
  last_changed_by_name: string | null;
  last_change_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface RevenueStreamControlHistoryRecord {
  id: string;
  stream_key: ControlledRevenueStreamKey;
  previous_status: boolean;
  new_status: boolean;
  actor_user_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  reason: string | null;
  operation_result: "success" | "denied" | "failed";
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface PublicRevenueStreamStatus {
  streamKey: ControlledRevenueStreamKey;
  displayName: string;
  isEnabled: boolean;
  disabledMessage: string;
  inFlightValidityHours: number;
}

export function isValidControlledRevenueStream(
  value: unknown
): value is ControlledRevenueStreamKey {
  return (
    typeof value === "string" &&
    (CONTROLLED_REVENUE_STREAM_KEYS as readonly string[]).includes(value)
  );
}

export async function getRevenueStreamControlsWithHistory(): Promise<{
  controls: RevenueStreamControlRecord[];
  history: RevenueStreamControlHistoryRecord[];
}> {
  const [controlsRes, historyRes] = await Promise.all([
    supabaseAdminFetch<RevenueStreamControlRecord[]>(
      "/rest/v1/revenue_stream_controls?select=*&order=display_order.asc"
    ),
    supabaseAdminFetch<RevenueStreamControlHistoryRecord[]>(
      "/rest/v1/revenue_stream_control_history?select=*&order=created_at.desc&limit=100"
    ),
  ]);

  return {
    controls: controlsRes.ok && Array.isArray(controlsRes.data) ? controlsRes.data : [],
    history: historyRes.ok && Array.isArray(historyRes.data) ? historyRes.data : [],
  };
}

export async function getRevenueStreamControl(
  streamKey: ControlledRevenueStreamKey
): Promise<RevenueStreamControlRecord | null> {
  const res = await supabaseAdminFetch<RevenueStreamControlRecord[]>(
    `/rest/v1/revenue_stream_controls?stream_key=eq.${encodeURIComponent(streamKey)}&select=*&limit=1`
  );
  return res.ok && Array.isArray(res.data) && res.data[0] ? res.data[0] : null;
}

export async function getPublicRevenueStreamStatuses(): Promise<
  Record<ControlledRevenueStreamKey, PublicRevenueStreamStatus>
> {
  const res = await supabaseAdminFetch<RevenueStreamControlRecord[]>(
    "/rest/v1/revenue_stream_controls?select=stream_key,display_name,is_enabled,disabled_message,in_flight_validity_hours&order=display_order.asc"
  );

  const map = {} as Record<ControlledRevenueStreamKey, PublicRevenueStreamStatus>;
  const rows = res.ok && Array.isArray(res.data) ? res.data : [];

  for (const row of rows) {
    map[row.stream_key] = {
      streamKey: row.stream_key,
      displayName: row.display_name,
      isEnabled: Boolean(row.is_enabled),
      disabledMessage: row.disabled_message,
      inFlightValidityHours: Number(row.in_flight_validity_hours || 24),
    };
  }

  return map;
}

/**
 * Authoritative backend payment initiation guard.
 * MUST be checked by every payment initialization endpoint before creating a
 * payment reference or calling Paystack.
 */
export async function assertRevenueStreamEnabled(
  streamKey: ControlledRevenueStreamKey
): Promise<
  | { allowed: true; control: RevenueStreamControlRecord }
  | { allowed: false; code: "REVENUE_STREAM_DISABLED"; message: string; streamKey: ControlledRevenueStreamKey }
> {
  const control = await getRevenueStreamControl(streamKey);
  if (!control) {
    return {
      allowed: false,
      code: "REVENUE_STREAM_DISABLED",
      streamKey,
      message: "This payment stream is currently unavailable.",
    };
  }

  if (!control.is_enabled) {
    return {
      allowed: false,
      code: "REVENUE_STREAM_DISABLED",
      streamKey,
      message:
        control.disabled_message ||
        `${control.display_name} payments are temporarily paused by EasyLife administration.`,
    };
  }

  return { allowed: true, control };
}

/**
 * Documented validity rule for previously initiated payments when a revenue stream
 * is subsequently disabled:
 * - If stream is currently enabled -> allowed.
 * - If stream is disabled -> allowed ONLY if payment was initiated BEFORE deactivation
 *   (or explicitly flagged `initiated_before_stream_disable`) AND is still within its
 *   `expires_at` / `in_flight_validity_hours` window (default 24 hours).
 */
export async function evaluateInFlightPaymentValidity(params: {
  streamKey: ControlledRevenueStreamKey;
  createdAt: string;
  initiatedBeforeStreamDisable?: boolean | null;
  expiresAt?: string | null;
}): Promise<{ allowed: boolean; reason: string }> {
  const control = await getRevenueStreamControl(params.streamKey);
  if (!control) {
    return { allowed: false, reason: "stream_not_configured" };
  }

  if (control.is_enabled) {
    return { allowed: true, reason: "stream_enabled" };
  }

  const createdMs = Date.parse(params.createdAt);
  const changedMs = Date.parse(control.last_changed_at);
  const validityMs = Math.max(1, Number(control.in_flight_validity_hours || 24)) * 60 * 60 * 1000;
  const expiryMs = params.expiresAt ? Date.parse(params.expiresAt) : createdMs + validityMs;

  const initiatedBeforeDisable =
    Boolean(params.initiatedBeforeStreamDisable) ||
    (!Number.isNaN(createdMs) && !Number.isNaN(changedMs) && createdMs <= changedMs);

  if (!initiatedBeforeDisable) {
    return { allowed: false, reason: "initiated_after_stream_disabled" };
  }

  if (!Number.isNaN(expiryMs) && Date.now() > expiryMs) {
    return { allowed: false, reason: "in_flight_validity_window_expired" };
  }

  return { allowed: true, reason: "valid_in_flight_payment" };
}

/**
 * Super Admin toggle operation for an independent revenue stream switch.
 */
export async function toggleRevenueStreamControl(
  actor: AdminCheckResult,
  input: {
    streamKey: ControlledRevenueStreamKey;
    isEnabled: boolean;
    reason?: string;
    disabledMessage?: string;
    inFlightValidityHours?: number;
  }
): Promise<
  | { ok: true; control: RevenueStreamControlRecord; markedInFlightCount: number }
  | { ok: false; status: number; message: string }
> {
  if (!isValidControlledRevenueStream(input.streamKey)) {
    return { ok: false, status: 400, message: "Invalid revenue stream key." };
  }

  const current = await getRevenueStreamControl(input.streamKey);
  if (!current) {
    return { ok: false, status: 404, message: "Revenue stream control not found." };
  }

  // Strictly enforce Super Administrator authority server-side
  if (actor.adminRole !== "super_admin" || !actor.permissions.revenue_controls?.edit) {
    await supabaseAdminFetch("/rest/v1/revenue_stream_control_history", {
      method: "POST",
      body: {
        stream_key: input.streamKey,
        previous_status: current.is_enabled,
        new_status: Boolean(input.isEnabled),
        actor_user_id: actor.user.id,
        actor_name: actor.fullName,
        actor_email: actor.user.email || null,
        reason: input.reason?.trim() || "Unauthorised toggle attempt blocked",
        operation_result: "denied",
        metadata: { actor_role: actor.adminRole },
      },
    });
    return {
      ok: false,
      status: 403,
      message: "Only an authorised Super Administrator may change global revenue stream controls.",
    };
  }

  const nextEnabled = Boolean(input.isEnabled);
  const nowIso = new Date().toISOString();
  const nextValidityHours =
    typeof input.inFlightValidityHours === "number" &&
    Number.isInteger(input.inFlightValidityHours) &&
    input.inFlightValidityHours >= 1 &&
    input.inFlightValidityHours <= 168
      ? input.inFlightValidityHours
      : current.in_flight_validity_hours;

  const patch: Record<string, unknown> = {
    is_enabled: nextEnabled,
    in_flight_validity_hours: nextValidityHours,
    last_changed_at: nowIso,
    last_changed_by: actor.user.id,
    last_changed_by_name: actor.fullName,
    last_change_reason: input.reason?.trim() || null,
    updated_at: nowIso,
  };

  if (typeof input.disabledMessage === "string" && input.disabledMessage.trim().length >= 8) {
    patch.disabled_message = input.disabledMessage.trim();
  }

  const updRes = await supabaseAdminFetch<RevenueStreamControlRecord[]>(
    `/rest/v1/revenue_stream_controls?stream_key=eq.${encodeURIComponent(input.streamKey)}&select=*`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: patch,
    }
  );

  const updated = updRes.ok ? updRes.data?.[0] : undefined;
  if (!updated) {
    return {
      ok: false,
      status: 500,
      message: (!updRes.ok ? updRes.message : null) || "Failed to update revenue stream control.",
    };
  }

  // When disabling a stream, explicitly tag currently pending payment_transactions
  // so legitimate already-initiated checkouts remain verifiable within their validity window!
  let markedInFlightCount = 0;
  if (current.is_enabled && !nextEnabled) {
    const pendingRes = await supabaseAdminFetch<Array<{ id: string; created_at: string; expires_at: string | null }>>(
      `/rest/v1/payment_transactions?revenue_stream=eq.${encodeURIComponent(input.streamKey)}&status=in.(pending,processing)&select=id,created_at,expires_at`
    );
    const pendingRows = pendingRes.ok && Array.isArray(pendingRes.data) ? pendingRes.data : [];
    for (const row of pendingRows) {
      const createdMs = Date.parse(row.created_at) || Date.now();
      const computedExpiry =
        row.expires_at ||
        new Date(createdMs + nextValidityHours * 60 * 60 * 1000).toISOString();
      const markRes = await supabaseAdminFetch(
        `/rest/v1/payment_transactions?id=eq.${encodeURIComponent(row.id)}`,
        {
          method: "PATCH",
          body: {
            initiated_before_stream_disable: true,
            expires_at: computedExpiry,
            updated_at: nowIso,
          },
        }
      );
      if (markRes.ok) markedInFlightCount++;
    }
  }

  // Append immutable history entry + central audit_logs entry
  await Promise.all([
    supabaseAdminFetch("/rest/v1/revenue_stream_control_history", {
      method: "POST",
      body: {
        stream_key: input.streamKey,
        previous_status: current.is_enabled,
        new_status: nextEnabled,
        actor_user_id: actor.user.id,
        actor_name: actor.fullName,
        actor_email: actor.user.email || null,
        reason: input.reason?.trim() || null,
        operation_result: "success",
        metadata: {
          in_flight_validity_hours: nextValidityHours,
          marked_in_flight_count: markedInFlightCount,
        },
      },
    }),
    supabaseAdminFetch("/rest/v1/audit_logs", {
      method: "POST",
      body: {
        actor_user_id: actor.user.id,
        actor_role: "admin",
        action: nextEnabled
          ? "finance.revenue_stream_enabled"
          : "finance.revenue_stream_disabled",
        entity_type: "revenue_stream_control",
        entity_id: input.streamKey,
        old_values: {
          is_enabled: current.is_enabled,
          in_flight_validity_hours: current.in_flight_validity_hours,
        },
        new_values: {
          is_enabled: nextEnabled,
          in_flight_validity_hours: nextValidityHours,
          reason: input.reason?.trim() || null,
          marked_in_flight_count: markedInFlightCount,
        },
        metadata: {
          display_name: current.display_name,
        },
      },
    }),
  ]);

  return { ok: true, control: updated, markedInFlightCount };
}
