/**
 * EasyLife Professional Wallet Service (Stage 2)
 *
 * All wallet balances are derived from and reconciled against the central
 * `financial_ledger_entries` table. Professionals can NEVER directly mutate
 * wallet balances; every movement executes atomically via guarded SQL RPCs.
 */

import crypto from "crypto";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { validateNonNegativeKobo, validatePositiveKobo } from "./accounting-rules";
import { queryFinancialLedgerEntries } from "./ledger-service";
import type {
  FinancialLedgerEntry,
  ProfessionalWalletRecord,
  WalletReconciliationResult,
} from "./types";

function normalizeWallet(raw: Record<string, unknown>): ProfessionalWalletRecord {
  return {
    id: String(raw.id),
    professional_id: String(raw.professional_id),
    user_id: String(raw.user_id),
    currency_code: "NGN",
    pending_balance_kobo: Number(raw.pending_balance_kobo || 0),
    available_balance_kobo: Number(raw.available_balance_kobo || 0),
    reserved_withdrawal_kobo: Number(raw.reserved_withdrawal_kobo || 0),
    total_earned_kobo: Number(raw.total_earned_kobo || 0),
    total_commission_kobo: Number(raw.total_commission_kobo || 0),
    total_withdrawn_kobo: Number(raw.total_withdrawn_kobo || 0),
    status: (raw.status as "active" | "frozen" | "suspended") || "active",
    frozen_reason: typeof raw.frozen_reason === "string" ? raw.frozen_reason : null,
    last_reconciled_at: typeof raw.last_reconciled_at === "string" ? raw.last_reconciled_at : null,
    reconciliation_discrepancy_kobo: Number(raw.reconciliation_discrepancy_kobo || 0),
    created_at: String(raw.created_at),
    updated_at: String(raw.updated_at),
  };
}

export async function getOrCreateProfessionalWallet(
  professionalId: string
): Promise<ProfessionalWalletRecord> {
  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/ensure_professional_wallet",
    {
      method: "POST",
      body: { p_professional_id: professionalId },
    }
  );

  if (!res.ok || !res.data) {
    throw new Error((!res.ok ? res.message : null) || "Failed to load or initialize professional wallet.");
  }

  return normalizeWallet(res.data);
}

export async function getProfessionalWalletOverview(professionalId: string): Promise<{
  wallet: ProfessionalWalletRecord;
  recentLedgerEntries: FinancialLedgerEntry[];
}> {
  const wallet = await getOrCreateProfessionalWallet(professionalId);
  const recentLedgerEntries = await queryFinancialLedgerEntries({
    walletId: wallet.id,
    limit: 50,
  });

  return { wallet, recentLedgerEntries };
}

export async function reserveWalletWithdrawal(params: {
  professionalId: string;
  amountKobo: number;
  feeKobo?: number;
  bankName: string;
  bankCode?: string | null;
  accountName: string;
  accountNumberMasked: string;
  idempotencyKey?: string;
  notes?: string | null;
  bankAccountId?: string | null;
  transferRecipientCode?: string | null;
}): Promise<{
  ok: boolean;
  idempotent?: boolean;
  withdrawalId?: string;
  referenceCode?: string;
  status?: string;
  amountKobo?: number;
  feeKobo?: number;
  netPayoutKobo?: number;
  error?: string;
}> {
  const amountKobo = validatePositiveKobo(params.amountKobo, "amountKobo");
  const feeKobo = validateNonNegativeKobo(params.feeKobo ?? 0, "feeKobo");
  const idempotencyKey =
    params.idempotencyKey?.trim() ||
    `wdr_${params.professionalId}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_reserve_wallet_withdrawal",
    {
      method: "POST",
      body: {
        p_professional_id: params.professionalId,
        p_amount_kobo: amountKobo,
        p_fee_kobo: feeKobo,
        p_bank_name: params.bankName.trim(),
        p_bank_code: params.bankCode?.trim() || null,
        p_account_name: params.accountName.trim(),
        p_account_number_masked: params.accountNumberMasked.trim(),
        p_idempotency_key: idempotencyKey,
        p_notes: params.notes?.trim() || null,
        p_bank_account_id: params.bankAccountId || null,
        p_transfer_recipient_code: params.transferRecipientCode || null,
      },
    }
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: (!res.ok ? res.message : null) || "Failed to reserve wallet withdrawal.",
    };
  }

  return {
    ok: Boolean(res.data.ok),
    idempotent: Boolean(res.data.idempotent),
    withdrawalId: typeof res.data.withdrawal_id === "string" ? res.data.withdrawal_id : undefined,
    referenceCode: typeof res.data.reference_code === "string" ? res.data.reference_code : undefined,
    status: typeof res.data.status === "string" ? res.data.status : undefined,
    amountKobo: res.data.amount_kobo !== undefined ? Number(res.data.amount_kobo) : undefined,
    feeKobo: res.data.fee_kobo !== undefined ? Number(res.data.fee_kobo) : undefined,
    netPayoutKobo: res.data.net_payout_kobo !== undefined ? Number(res.data.net_payout_kobo) : undefined,
  };
}

export async function finalizeWalletWithdrawal(params: {
  withdrawalId: string;
  outcome: "completed" | "failed" | "reversed" | "rejected" | "cancelled";
  actorUserId?: string | null;
  reason?: string | null;
  paystackTransferCode?: string | null;
}): Promise<{
  ok: boolean;
  idempotent?: boolean;
  status?: string;
  error?: string;
}> {
  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_finalize_wallet_withdrawal",
    {
      method: "POST",
      body: {
        p_withdrawal_id: params.withdrawalId,
        p_outcome: params.outcome,
        p_actor_user_id: params.actorUserId || null,
        p_reason: params.reason || null,
        p_paystack_transfer_code: params.paystackTransferCode || null,
      },
    }
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: (!res.ok ? res.message : null) || "Failed to finalize wallet withdrawal.",
    };
  }

  return {
    ok: Boolean(res.data.ok),
    idempotent: Boolean(res.data.idempotent),
    status: typeof res.data.status === "string" ? res.data.status : undefined,
  };
}

export async function reconcileProfessionalWallet(
  professionalId: string,
  actorUserId?: string | null
): Promise<WalletReconciliationResult> {
  const res = await supabaseAdminFetch<WalletReconciliationResult>(
    "/rest/v1/rpc/finance_reconcile_wallet",
    {
      method: "POST",
      body: {
        p_professional_id: professionalId,
        p_actor_user_id: actorUserId || null,
      },
    }
  );

  if (!res.ok || !res.data) {
    throw new Error((!res.ok ? res.message : null) || "Failed to reconcile professional wallet against ledger.");
  }

  return res.data;
}
