/**
 * EasyLife Central Financial Ledger & Transaction Service (Stage 2)
 *
 * Server-only backend service wrapping atomic PostgreSQL financial RPCs.
 * Enforces idempotency, immutability, revenue classification, refund reversals,
 * and structured audit logging in `public.audit_logs`.
 */

import crypto from "crypto";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import {
  REVENUE_STREAM_LEDGER_CLASSIFICATION,
  validateNonNegativeKobo,
  validatePositiveKobo,
} from "./accounting-rules";
import type {
  FinancialLedgerEntry,
  NonBookingRevenueStream,
  PlatformFinancialSummary,
} from "./types";

export async function recordBookingPaymentToLedger(params: {
  paymentTransactionId: string;
  gatewayFeeKobo?: number;
  actorUserId?: string | null;
}): Promise<{
  ok: boolean;
  idempotent?: boolean;
  bookingId?: string;
  walletId?: string;
  commissionKobo?: number;
  professionalNetKobo?: number;
  error?: string;
}> {
  const feeKobo = validateNonNegativeKobo(params.gatewayFeeKobo ?? 0, "gatewayFeeKobo");

  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_settle_online_booking_payment",
    {
      method: "POST",
      body: {
        p_payment_transaction_id: params.paymentTransactionId,
        p_gateway_fee_kobo: feeKobo,
        p_actor_user_id: params.actorUserId || null,
      },
    }
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: (!res.ok ? res.message : null) || "Failed to post booking payment to financial ledger.",
    };
  }

  return {
    ok: Boolean(res.data.ok),
    idempotent: Boolean(res.data.idempotent),
    bookingId: typeof res.data.booking_id === "string" ? res.data.booking_id : undefined,
    walletId: typeof res.data.wallet_id === "string" ? res.data.wallet_id : undefined,
    commissionKobo: res.data.commission_kobo !== undefined ? Number(res.data.commission_kobo) : undefined,
    professionalNetKobo:
      res.data.professional_net_kobo !== undefined ? Number(res.data.professional_net_kobo) : undefined,
  };
}

export async function releaseBookingEarningsToWallet(params: {
  bookingId: string;
  actorUserId?: string | null;
  sourceEvent?: string;
}): Promise<{
  ok: boolean;
  released: boolean;
  idempotent?: boolean;
  reason?: string;
  walletId?: string;
  professionalNetKobo?: number;
  platformCommissionKobo?: number;
  error?: string;
}> {
  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_release_booking_earnings",
    {
      method: "POST",
      body: {
        p_booking_id: params.bookingId,
        p_actor_user_id: params.actorUserId || null,
        p_source_event: params.sourceEvent || "booking.completion.confirmed",
      },
    }
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      released: false,
      error: (!res.ok ? res.message : null) || "Failed to release booking earnings.",
    };
  }

  return {
    ok: Boolean(res.data.ok),
    released: Boolean(res.data.released),
    idempotent: Boolean(res.data.idempotent),
    reason: typeof res.data.reason === "string" ? res.data.reason : undefined,
    walletId: typeof res.data.wallet_id === "string" ? res.data.wallet_id : undefined,
    professionalNetKobo:
      res.data.professional_net_kobo !== undefined ? Number(res.data.professional_net_kobo) : undefined,
    platformCommissionKobo:
      res.data.platform_commission_kobo !== undefined
        ? Number(res.data.platform_commission_kobo)
        : undefined,
  };
}

export async function recordPlatformRevenueToLedger(params: {
  paymentTransactionId: string;
  revenueStream: NonBookingRevenueStream;
  sourceEntityType: string;
  sourceEntityId?: string | null;
  description: string;
  gatewayFeeKobo?: number;
  actorUserId?: string | null;
}): Promise<{
  ok: boolean;
  idempotent?: boolean;
  ledgerEntryId?: string;
  error?: string;
}> {
  const mapping = REVENUE_STREAM_LEDGER_CLASSIFICATION[params.revenueStream];
  if (!mapping) {
    return { ok: false, error: `Unsupported revenue stream: ${params.revenueStream}` };
  }

  const feeKobo = validateNonNegativeKobo(params.gatewayFeeKobo ?? 0, "gatewayFeeKobo");

  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_post_platform_revenue",
    {
      method: "POST",
      body: {
        p_payment_transaction_id: params.paymentTransactionId,
        p_revenue_stream: params.revenueStream,
        p_account_bucket: mapping.accountBucket,
        p_entry_type: mapping.entryType,
        p_source_entity_type: params.sourceEntityType,
        p_source_entity_id: params.sourceEntityId || null,
        p_description: params.description,
        p_gateway_fee_kobo: feeKobo,
        p_actor_user_id: params.actorUserId || null,
      },
    }
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: (!res.ok ? res.message : null) || "Failed to post platform revenue to ledger.",
    };
  }

  return {
    ok: Boolean(res.data.ok),
    idempotent: Boolean(res.data.idempotent),
    ledgerEntryId: typeof res.data.ledger_entry_id === "string" ? res.data.ledger_entry_id : undefined,
  };
}

export async function recordRefundAndLedgerAdjustment(params: {
  paymentTransactionId: string;
  userId: string;
  amountKobo: number;
  reason: string;
  bookingId?: string | null;
  paystackRefundId?: string | null;
  actorUserId?: string | null;
  idempotencyKey?: string;
}): Promise<{
  ok: boolean;
  idempotent?: boolean;
  refundId?: string;
  commissionReversedKobo?: number;
  proClawbackKobo?: number;
  clawbackShortfallKobo?: number;
  error?: string;
}> {
  const amountKobo = validatePositiveKobo(params.amountKobo, "amountKobo");
  const idempotencyKey =
    params.idempotencyKey?.trim() ||
    `ref_${params.paymentTransactionId}_${amountKobo}_${crypto.randomBytes(4).toString("hex")}`;
  const reference = `EL-REF-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  // Check existing refund by idempotency key first
  const existing = await supabaseAdminFetch<Array<{ id: string }>>(
    `/rest/v1/financial_refunds?idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=id&limit=1`
  );

  let refundId: string | undefined = existing.ok && existing.data?.[0]?.id ? existing.data[0].id : undefined;

  if (!refundId) {
    const insertRes = await supabaseAdminFetch<Array<{ id: string }>>(
      "/rest/v1/financial_refunds?select=id",
      {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: {
          reference,
          payment_transaction_id: params.paymentTransactionId,
          booking_id: params.bookingId || null,
          user_id: params.userId,
          amount_kobo: amountKobo,
          currency_code: "NGN",
          reason: params.reason.trim(),
          status: "approved",
          paystack_refund_id: params.paystackRefundId || null,
          initiated_by: params.actorUserId || null,
          approved_by: params.actorUserId || null,
          idempotency_key: idempotencyKey,
        },
      }
    );

    if (!insertRes.ok || !insertRes.data?.[0]?.id) {
      return {
        ok: false,
        error: (!insertRes.ok ? insertRes.message : null) || "Failed to create refund record.",
      };
    }
    refundId = insertRes.data[0].id;
  }

  const adjRes = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_record_refund_adjustment",
    {
      method: "POST",
      body: {
        p_refund_id: refundId,
        p_actor_user_id: params.actorUserId || null,
      },
    }
  );

  if (!adjRes.ok || !adjRes.data) {
    return {
      ok: false,
      error: (!adjRes.ok ? adjRes.message : null) || "Failed to apply refund ledger adjustment.",
    };
  }

  return {
    ok: Boolean(adjRes.data.ok),
    idempotent: Boolean(adjRes.data.idempotent),
    refundId,
    commissionReversedKobo: Number(adjRes.data.commission_reversed_kobo || 0),
    proClawbackKobo: Number(adjRes.data.pro_clawback_kobo || 0),
    clawbackShortfallKobo: Number(adjRes.data.clawback_shortfall_kobo || 0),
  };
}

export async function getPlatformFinancialSummary(params?: {
  startAt?: string | null;
  endAt?: string | null;
}): Promise<PlatformFinancialSummary> {
  const res = await supabaseAdminFetch<PlatformFinancialSummary>(
    "/rest/v1/rpc/get_platform_financial_summary",
    {
      method: "POST",
      retryOnNetworkError: true,
      body: {
        p_start_at: params?.startAt || null,
        p_end_at: params?.endAt || null,
      },
    }
  );

  if (!res.ok || !res.data) {
    console.error("[Finance] get_platform_financial_summary failed:", {
      status: res.status,
      message: !res.ok ? res.message : "empty_payload",
    });
    throw new Error((!res.ok ? res.message : null) || "Failed to compute platform financial summary.");
  }

  return res.data;
}

export async function queryFinancialLedgerEntries(filters?: {
  walletId?: string;
  professionalId?: string;
  bookingId?: string;
  revenueStream?: string;
  accountBucket?: string;
  limit?: number;
}): Promise<FinancialLedgerEntry[]> {
  const clauses: string[] = ["select=*", "order=created_at.desc"];
  if (filters?.walletId) clauses.push(`wallet_id=eq.${encodeURIComponent(filters.walletId)}`);
  if (filters?.professionalId) clauses.push(`professional_id=eq.${encodeURIComponent(filters.professionalId)}`);
  if (filters?.bookingId) clauses.push(`booking_id=eq.${encodeURIComponent(filters.bookingId)}`);
  if (filters?.revenueStream) clauses.push(`revenue_stream=eq.${encodeURIComponent(filters.revenueStream)}`);
  if (filters?.accountBucket) clauses.push(`account_bucket=eq.${encodeURIComponent(filters.accountBucket)}`);
  clauses.push(`limit=${Math.min(500, Math.max(1, filters?.limit ?? 100))}`);

  const res = await supabaseAdminFetch<FinancialLedgerEntry[]>(
    `/rest/v1/financial_ledger_entries?${clauses.join("&")}`
  );

  if (!res.ok || !Array.isArray(res.data)) {
    return [];
  }

  return res.data.map((row) => ({
    ...row,
    amount_kobo: Number(row.amount_kobo),
  }));
}

export async function recordFinancialAuditLog(params: {
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
}): Promise<boolean> {
  const res = await supabaseAdminFetch("/rest/v1/audit_logs", {
    method: "POST",
    body: {
      actor_user_id: params.actorUserId || null,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId,
      old_values: params.oldValues ?? null,
      new_values: params.newValues ?? null,
      metadata: params.metadata ?? {},
    },
  });
  return res.ok;
}
