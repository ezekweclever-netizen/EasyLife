/**
 * EasyLife Nigerian Bank Account Management & Verified Withdrawal Service (Stage 6)
 *
 * Security & Accounting Rules:
 * - Every saved bank account is verified against Paystack /bank/resolve (NUBAN)
 *   and registered as a Paystack Transfer Recipient (/transferrecipient) server-side.
 * - Full NUBAN is NEVER returned to frontend queries; only masked `******1234` + `last4` + hash stored.
 * - Withdrawal limits, transfer fees, cooldown, and approval rules are loaded dynamically
 *   from `platform_settings` (`finance.withdrawal_policy`) — NEVER hardcoded!
 * - All withdrawal requests reserve wallet funds atomically via Stage 2 `reserveWalletWithdrawal()`.
 */

import crypto from "crypto";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { paystackTransfersService } from "@/lib/payments/paystack-transfers-service";
import { recordFinancialAuditLog } from "./ledger-service";
import { reserveWalletWithdrawal } from "./wallet-service";
import { resolveBookingCommission } from "./commission-engine";

export interface WithdrawalPolicyConfig {
  withdrawals_enabled: boolean;
  min_withdrawal_kobo: number;
  max_withdrawal_kobo: number;
  daily_limit_kobo: number;
  flat_fee_kobo: number;
  auto_approve_below_kobo: number;
  require_admin_approval: boolean;
  allow_live_paystack_transfers: boolean;
  cooldown_minutes: number;
}

export const DEFAULT_WITHDRAWAL_POLICY: WithdrawalPolicyConfig = {
  withdrawals_enabled: true,
  min_withdrawal_kobo: 100_000, // ₦1,000
  max_withdrawal_kobo: 500_000_000, // ₦5,000,000
  daily_limit_kobo: 1_000_000_000, // ₦10,000,000
  flat_fee_kobo: 5_000, // ₦50
  auto_approve_below_kobo: 0,
  require_admin_approval: true,
  allow_live_paystack_transfers: false,
  cooldown_minutes: 5,
};

export interface ProfessionalBankAccountRecord {
  id: string;
  professional_id: string;
  user_id: string;
  bank_code: string;
  bank_name: string;
  account_number_last4: string;
  account_number_masked: string;
  account_name: string;
  currency_code: "NGN";
  paystack_recipient_code: string | null;
  paystack_subaccount_code?: string | null;
  verification_status: "pending" | "verified" | "failed" | "revoked";
  verified_at: string | null;
  is_default: boolean;
  is_active: boolean;
  created_at: string;
}

function hashAccount(bankCode: string, accountNumber: string): string {
  return crypto
    .createHash("sha256")
    .update(`${bankCode.trim()}:${accountNumber.replace(/\D/g, "")}`)
    .digest("hex");
}

export async function getWithdrawalPolicy(): Promise<WithdrawalPolicyConfig> {
  const res = await supabaseAdminFetch<Array<{ value: Partial<WithdrawalPolicyConfig> }>>(
    "/rest/v1/platform_settings?key=eq.finance.withdrawal_policy&select=value&limit=1"
  );
  const raw = res.ok && res.data?.[0]?.value ? res.data[0].value : {};
  return {
    withdrawals_enabled: raw.withdrawals_enabled !== false,
    min_withdrawal_kobo: Math.max(10_000, Number(raw.min_withdrawal_kobo ?? DEFAULT_WITHDRAWAL_POLICY.min_withdrawal_kobo)),
    max_withdrawal_kobo: Math.max(100_000, Number(raw.max_withdrawal_kobo ?? DEFAULT_WITHDRAWAL_POLICY.max_withdrawal_kobo)),
    daily_limit_kobo: Math.max(100_000, Number(raw.daily_limit_kobo ?? DEFAULT_WITHDRAWAL_POLICY.daily_limit_kobo)),
    flat_fee_kobo: Math.max(0, Number(raw.flat_fee_kobo ?? DEFAULT_WITHDRAWAL_POLICY.flat_fee_kobo)),
    auto_approve_below_kobo: Math.max(0, Number(raw.auto_approve_below_kobo ?? DEFAULT_WITHDRAWAL_POLICY.auto_approve_below_kobo)),
    require_admin_approval: raw.require_admin_approval !== false,
    allow_live_paystack_transfers: Boolean(raw.allow_live_paystack_transfers),
    cooldown_minutes: Math.max(0, Number(raw.cooldown_minutes ?? DEFAULT_WITHDRAWAL_POLICY.cooldown_minutes)),
  };
}

export async function updateWithdrawalPolicy(
  actorUserId: string,
  patch: Partial<WithdrawalPolicyConfig>
): Promise<{ ok: boolean; policy?: WithdrawalPolicyConfig; error?: string }> {
  const current = await getWithdrawalPolicy();
  const next: WithdrawalPolicyConfig = {
    ...current,
    ...patch,
    min_withdrawal_kobo: Math.max(10_000, Math.round(Number(patch.min_withdrawal_kobo ?? current.min_withdrawal_kobo))),
    max_withdrawal_kobo: Math.max(100_000, Math.round(Number(patch.max_withdrawal_kobo ?? current.max_withdrawal_kobo))),
    daily_limit_kobo: Math.max(100_000, Math.round(Number(patch.daily_limit_kobo ?? current.daily_limit_kobo))),
    flat_fee_kobo: Math.max(0, Math.round(Number(patch.flat_fee_kobo ?? current.flat_fee_kobo))),
    auto_approve_below_kobo: Math.max(0, Math.round(Number(patch.auto_approve_below_kobo ?? current.auto_approve_below_kobo))),
    cooldown_minutes: Math.max(0, Math.round(Number(patch.cooldown_minutes ?? current.cooldown_minutes))),
  };

  if (next.min_withdrawal_kobo > next.max_withdrawal_kobo) {
    return { ok: false, error: "Minimum withdrawal limit cannot exceed maximum withdrawal limit." };
  }

  const res = await supabaseAdminFetch(
    "/rest/v1/platform_settings?key=eq.finance.withdrawal_policy",
    {
      method: "PATCH",
      body: {
        value: next,
        updated_by: actorUserId,
        updated_at: new Date().toISOString(),
      },
    }
  );

  if (!res.ok) {
    return { ok: false, error: res.message || "Failed to update withdrawal policy." };
  }

  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.withdrawal_policy_updated",
    entityType: "platform_setting",
    entityId: "finance.withdrawal_policy",
    oldValues: current as unknown as Record<string, unknown>,
    newValues: next as unknown as Record<string, unknown>,
  });

  return { ok: true, policy: next };
}

export async function listProfessionalBankAccounts(
  professionalId: string
): Promise<ProfessionalBankAccountRecord[]> {
  const res = await supabaseAdminFetch<ProfessionalBankAccountRecord[]>(
    `/rest/v1/professional_bank_accounts?professional_id=eq.${encodeURIComponent(professionalId)}&is_active=eq.true&select=id,professional_id,user_id,bank_code,bank_name,account_number_last4,account_number_masked,account_name,currency_code,paystack_recipient_code,paystack_subaccount_code,verification_status,verified_at,is_default,is_active,created_at&order=is_default.desc,created_at.desc`
  );
  return res.ok && Array.isArray(res.data) ? res.data : [];
}

export async function addAndVerifyProfessionalBankAccount(params: {
  professionalId: string;
  userId: string;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  makeDefault?: boolean;
}): Promise<
  | { ok: true; bankAccount: ProfessionalBankAccountRecord }
  | { ok: false; status: number; message: string }
> {
  const digits = params.accountNumber.replace(/\D/g, "");
  const bankCode = params.bankCode.trim();
  const bankName = params.bankName.trim();

  if (digits.length !== 10) {
    return { ok: false, status: 400, message: "Nigerian bank account number (NUBAN) must be exactly 10 digits." };
  }
  if (!bankCode || !bankName) {
    return { ok: false, status: 400, message: "Please select a valid Nigerian bank." };
  }

  const acctHash = hashAccount(bankCode, digits);

  // Check duplicate active bank account
  const dupRes = await supabaseAdminFetch<Array<{ id: string }>>(
    `/rest/v1/professional_bank_accounts?professional_id=eq.${encodeURIComponent(params.professionalId)}&account_number_hash=eq.${encodeURIComponent(acctHash)}&is_active=eq.true&select=id&limit=1`
  );
  if (dupRes.ok && dupRes.data && dupRes.data.length > 0) {
    return { ok: false, status: 409, message: "This Nigerian bank account is already saved to your profile." };
  }

  // Resolve official bank name from Paystack list (never trust arbitrary client bankName alone)
  const bankListRes = await paystackTransfersService.listNigerianBanks();
  const officialBank = bankListRes.ok
    ? bankListRes.banks.find((b) => b.code === bankCode)
    : undefined;
  const resolvedBankLabel = officialBank?.name || bankName;

  // 1. Live NUBAN verification with Paystack /bank/resolve (uses 10m verified server cache if just resolved)
  const resolved = await paystackTransfersService.resolveNigerianBankAccount({
    accountNumber: digits,
    bankCode,
  });

  if (!resolved.ok || !resolved.accountName) {
    const status =
      resolved.errorCode === "PAYSTACK_NOT_CONFIGURED"
        ? 503
        : resolved.errorCode === "TEST_MODE_RATE_LIMIT"
          ? 429
          : 422;
    return {
      ok: false,
      status,
      message: resolved.error || "Unable to verify this bank account with Paystack.",
    };
  }

  // 2. Register Paystack NUBAN Transfer Recipient (/transferrecipient)
  // In live mode, transfer recipient registration is strictly required before saving.
  // In Paystack test mode (`sk_test_`), Paystack's official Test Bank (`001`) resolves cleanly via
  // /bank/resolve but /transferrecipient does not accept code `001` (or may hit the 3/day test cap);
  // allow saving the already Paystack-verified account with `paystack_recipient_code: null` in test mode only.
  const paystackMode = paystackTransfersService.getKeyMode();
  const recipient = await paystackTransfersService.createTransferRecipient({
    name: resolved.accountName,
    accountNumber: digits,
    bankCode,
    description: `EasyLife Pro ${params.professionalId}`,
    metadata: {
      professional_id: params.professionalId,
      user_id: params.userId,
    },
  });

  const allowDeferredRecipientInTestMode =
    paystackMode === "test" && (!recipient.ok || !recipient.recipientCode);

  if ((!recipient.ok || !recipient.recipientCode) && !allowDeferredRecipientInTestMode) {
    return {
      ok: false,
      status: 502,
      message: recipient.error || "Verified account name, but failed to register Paystack transfer recipient.",
    };
  }

  // 2b. Best-effort Paystack Subaccount enrollment for online booking payment splitting
  // Dynamically loads the active commission rate from the central commission engine (never hardcoded).
  let subaccountCode: string | null = null;
  try {
    const resolvedRule = await resolveBookingCommission({
      grossAmountKobo: 100_000,
      professionalId: params.professionalId,
    });
    const dynamicPercentageCharge = Math.min(
      50,
      Math.max(0, Number((resolvedRule.commissionBps / 100).toFixed(2)))
    );
    const subRes = await paystackTransfersService.createPaymentSplitSubaccount({
      businessName: resolved.accountName,
      bankCode,
      accountNumber: digits,
      percentageCharge: dynamicPercentageCharge,
      description: `EasyLife Pro Split Subaccount (${params.professionalId})`,
    });
    if (subRes.ok && subRes.subaccountCode) {
      subaccountCode = subRes.subaccountCode;
    }
  } catch {
    // Non-blocking fallback: online payments continue cleanly via standard wallet settlement
  }

  const existingActive = await listProfessionalBankAccounts(params.professionalId);
  const shouldBeDefault = params.makeDefault !== false || existingActive.length === 0;

  if (shouldBeDefault && existingActive.length > 0) {
    await supabaseAdminFetch(
      `/rest/v1/professional_bank_accounts?professional_id=eq.${encodeURIComponent(params.professionalId)}&is_default=eq.true`,
      {
        method: "PATCH",
        body: { is_default: false, updated_at: new Date().toISOString() },
      }
    );
  }

  const last4 = digits.slice(-4);
  const masked = `******${last4}`;
  const nowIso = new Date().toISOString();

  const insRes = await supabaseAdminFetch<ProfessionalBankAccountRecord[]>(
    "/rest/v1/professional_bank_accounts?select=id,professional_id,user_id,bank_code,bank_name,account_number_last4,account_number_masked,account_name,currency_code,paystack_recipient_code,paystack_subaccount_code,verification_status,verified_at,is_default,is_active,created_at",
    {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        professional_id: params.professionalId,
        user_id: params.userId,
        bank_code: bankCode,
        bank_name: recipient.bankName || resolvedBankLabel,
        account_number_hash: acctHash,
        account_number_last4: last4,
        account_number_masked: masked,
        account_name: resolved.accountName,
        currency_code: "NGN",
        paystack_recipient_code: recipient.ok ? recipient.recipientCode || null : null,
        paystack_recipient_id: recipient.ok ? recipient.recipientId || null : null,
        paystack_subaccount_code: subaccountCode,
        verification_status: "verified",
        verified_at: nowIso,
        is_default: shouldBeDefault,
        is_active: true,
        metadata: {
          paystack_mode: paystackMode,
          recipient_deferred_in_test_mode: allowDeferredRecipientInTestMode,
          ...(allowDeferredRecipientInTestMode && recipient.error
            ? { recipient_test_note: recipient.error }
            : {}),
        },
      },
    }
  );

  const saved = insRes.ok ? insRes.data?.[0] : undefined;
  if (!saved) {
    return {
      ok: false,
      status: 500,
      message: (!insRes.ok ? insRes.message : null) || "Failed to save verified bank account.",
    };
  }

  await recordFinancialAuditLog({
    actorUserId: params.userId,
    action: "pro.bank_account_verified",
    entityType: "professional_bank_account",
    entityId: saved.id,
    newValues: {
      bank_code: bankCode,
      bank_name: saved.bank_name,
      account_number_masked: masked,
      account_name: saved.account_name,
      paystack_recipient_code: saved.paystack_recipient_code,
      is_default: shouldBeDefault,
    },
  });

  return { ok: true, bankAccount: saved };
}

export async function setDefaultProfessionalBankAccount(params: {
  professionalId: string;
  userId: string;
  bankAccountId: string;
}): Promise<{ ok: boolean; message: string }> {
  const accounts = await listProfessionalBankAccounts(params.professionalId);
  const target = accounts.find((a) => a.id === params.bankAccountId);
  if (!target) {
    return { ok: false, message: "Verified bank account not found." };
  }

  const nowIso = new Date().toISOString();
  await supabaseAdminFetch(
    `/rest/v1/professional_bank_accounts?professional_id=eq.${encodeURIComponent(params.professionalId)}&is_default=eq.true`,
    { method: "PATCH", body: { is_default: false, updated_at: nowIso } }
  );

  const upd = await supabaseAdminFetch(
    `/rest/v1/professional_bank_accounts?id=eq.${encodeURIComponent(target.id)}`,
    { method: "PATCH", body: { is_default: true, updated_at: nowIso } }
  );

  if (!upd.ok) return { ok: false, message: upd.message || "Failed to set default bank account." };
  return { ok: true, message: `${target.bank_name} (${target.account_number_masked}) set as default payout account.` };
}

export async function deactivateProfessionalBankAccount(params: {
  professionalId: string;
  userId: string;
  bankAccountId: string;
}): Promise<{ ok: boolean; message: string }> {
  // Prevent removing an account tied to an active pending/processing withdrawal
  const activeWdr = await supabaseAdminFetch<Array<{ id: string }>>(
    `/rest/v1/professional_withdrawals?bank_account_id=eq.${encodeURIComponent(params.bankAccountId)}&status=in.(pending,approved,processing)&select=id&limit=1`
  );
  if (activeWdr.ok && activeWdr.data && activeWdr.data.length > 0) {
    return {
      ok: false,
      message: "Cannot remove a bank account while a withdrawal to it is currently pending or processing.",
    };
  }

  const upd = await supabaseAdminFetch(
    `/rest/v1/professional_bank_accounts?id=eq.${encodeURIComponent(params.bankAccountId)}&professional_id=eq.${encodeURIComponent(params.professionalId)}`,
    {
      method: "PATCH",
      body: { is_active: false, is_default: false, updated_at: new Date().toISOString() },
    }
  );
  if (!upd.ok) return { ok: false, message: upd.message || "Failed to remove bank account." };

  await recordFinancialAuditLog({
    actorUserId: params.userId,
    action: "pro.bank_account_removed",
    entityType: "professional_bank_account",
    entityId: params.bankAccountId,
  });

  return { ok: true, message: "Bank account removed." };
}

export async function requestVerifiedProWithdrawal(params: {
  professionalId: string;
  userId: string;
  bankAccountId: string;
  amountNaira: number;
  notes?: string;
}): Promise<{
  ok: boolean;
  status: number;
  message: string;
  withdrawalId?: string;
  referenceCode?: string;
  feeKobo?: number;
  netPayoutKobo?: number;
}> {
  const policy = await getWithdrawalPolicy();
  if (!policy.withdrawals_enabled) {
    return {
      ok: false,
      status: 403,
      message: "Withdrawals are temporarily paused by EasyLife administration.",
    };
  }

  const amountNaira = Number(params.amountNaira);
  const amountKobo = Math.round(amountNaira * 100);
  if (!Number.isFinite(amountNaira) || amountKobo < policy.min_withdrawal_kobo) {
    return {
      ok: false,
      status: 400,
      message: `Minimum withdrawal amount is ₦${Math.round(policy.min_withdrawal_kobo / 100).toLocaleString("en-NG")}.`,
    };
  }
  if (amountKobo > policy.max_withdrawal_kobo) {
    return {
      ok: false,
      status: 400,
      message: `Maximum single withdrawal limit is ₦${Math.round(policy.max_withdrawal_kobo / 100).toLocaleString("en-NG")}.`,
    };
  }

  const feeKobo = policy.flat_fee_kobo;
  if (amountKobo - feeKobo <= 0) {
    return {
      ok: false,
      status: 400,
      message: "Withdrawal amount must exceed the transfer processing fee.",
    };
  }

  // Verify bank account ownership, verified status, and Paystack recipient code
  const accounts = await listProfessionalBankAccounts(params.professionalId);
  const bank = accounts.find((a) => a.id === params.bankAccountId);
  const paystackMode = paystackTransfersService.getKeyMode();
  const isDeferredTestBank =
    paystackMode === "test" && Boolean(bank && bank.verification_status === "verified" && !bank.paystack_recipient_code);

  if (!bank || bank.verification_status !== "verified" || (!bank.paystack_recipient_code && !isDeferredTestBank)) {
    return {
      ok: false,
      status: 400,
      message:
        bank && bank.verification_status === "verified" && !bank.paystack_recipient_code
          ? "This bank account requires a Paystack transfer recipient code before live bank withdrawals can be initiated. Please re-add a supported Nigerian bank account."
          : "Please select a Paystack-verified Nigerian bank account before requesting a withdrawal.",
    };
  }

  // Enforce daily withdrawal limit & cooldown window
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recentRes = await supabaseAdminFetch<Array<{ amount_kobo: number; created_at: string; status: string }>>(
    `/rest/v1/professional_withdrawals?professional_id=eq.${encodeURIComponent(params.professionalId)}&created_at=gte.${encodeURIComponent(since24h)}&status=not.in.(failed,rejected,cancelled,reversed)&select=amount_kobo,created_at,status&order=created_at.desc`
  );
  const recentRows = recentRes.ok && Array.isArray(recentRes.data) ? recentRes.data : [];
  const dailyUsedKobo = recentRows.reduce((acc, r) => acc + Number(r.amount_kobo || 0), 0);
  if (dailyUsedKobo + amountKobo > policy.daily_limit_kobo) {
    return {
      ok: false,
      status: 400,
      message: `Daily withdrawal limit of ₦${Math.round(policy.daily_limit_kobo / 100).toLocaleString("en-NG")} would be exceeded.`,
    };
  }

  if (policy.cooldown_minutes > 0 && recentRows[0]?.created_at) {
    const elapsedMin = (Date.now() - Date.parse(recentRows[0].created_at)) / 60_000;
    if (elapsedMin < policy.cooldown_minutes) {
      return {
        ok: false,
        status: 429,
        message: `Please wait ${Math.ceil(policy.cooldown_minutes - elapsedMin)} minute(s) before submitting another withdrawal request.`,
      };
    }
  }

  // Atomic wallet reservation via Stage 2 row-locked SQL RPC (prevents overdraft & race conditions)
  const effectiveNotes = isDeferredTestBank
    ? [params.notes?.trim(), "[Test Mode] Bank verified via Paystack Test Bank; live payout requires a live Nigerian bank transfer recipient."].filter(Boolean).join(" | ")
    : params.notes;
  const reserve = await reserveWalletWithdrawal({
    professionalId: params.professionalId,
    amountKobo,
    feeKobo,
    bankName: bank.bank_name,
    bankCode: bank.bank_code,
    accountName: bank.account_name,
    accountNumberMasked: bank.account_number_masked,
    bankAccountId: bank.id,
    transferRecipientCode: bank.paystack_recipient_code || undefined,
    notes: effectiveNotes,
  });

  if (!reserve.ok) {
    return {
      ok: false,
      status: 400,
      message: reserve.error || "Insufficient available wallet balance for this withdrawal.",
    };
  }

  // Notify professional in-app about reserved withdrawal request
  await supabaseAdminFetch("/rest/v1/notifications", {
    method: "POST",
    body: {
      user_id: params.userId,
      notification_type: "withdrawal_requested",
      title: "Withdrawal Request Submitted",
      body: `Your withdrawal ${reserve.referenceCode} of ₦${amountNaira.toLocaleString("en-NG")} (net ₦${((reserve.netPayoutKobo || 0) / 100).toLocaleString("en-NG")} after fee) to ${bank.bank_name} (${bank.account_number_masked}) has been reserved for payout processing.`,
      action_url: "/pro/earnings?tab=withdrawals",
      entity_type: "professional_withdrawal",
      entity_id: reserve.withdrawalId || null,
      channels: ["in_app"],
      is_read: false,
      metadata: {
        reference_code: reserve.referenceCode,
        amount_kobo: amountKobo,
        fee_kobo: feeKobo,
        net_payout_kobo: reserve.netPayoutKobo,
      },
    },
  });

  return {
    ok: true,
    status: 201,
    message: `Withdrawal request ${reserve.referenceCode} submitted to ${bank.bank_name} (${bank.account_number_masked}).`,
    withdrawalId: reserve.withdrawalId,
    referenceCode: reserve.referenceCode,
    feeKobo: reserve.feeKobo,
    netPayoutKobo: reserve.netPayoutKobo,
  };
}
