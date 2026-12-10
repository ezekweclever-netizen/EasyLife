/**
 * EasyLife Hybrid Marketplace Payment & Professional Wallet Commission Collection Service
 *
 * Unifies:
 * 1. Online Paystack Booking Payments (with Paystack Subaccount Payment Splitting when enrolled)
 * 2. Direct Payments (Cash / Bank Transfer / POS / Other) with Customer + Professional dual confirmation
 * 3. Commission Obligations & Automatic Professional Wallet Deductions
 * 4. Professional Wallet Top-Ups via Paystack + Automatic FIFO Commission Recovery
 * 5. Admin Reporting, Reconciliation, Arbitration & Obligation Adjustments
 *
 * Strictly Non-Escrow:
 * - Direct payments are NEVER recorded as EasyLife payment revenue.
 * - Unpaid commission obligations are NEVER counted as collected revenue.
 * - Wallet top-ups are NEVER counted as platform revenue (only recovered commissions are).
 * - Online Paystack split commissions are NEVER deducted a second time from the wallet.
 */

import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { resolveBookingCommission } from "./commission-engine";
import type {
  BookingPaymentMode,
  DirectPaymentMethod,
} from "./types";

export interface ProfessionalCommissionObligationItem {
  id: string;
  obligation_code: string;
  booking_id: string;
  professional_id: string;
  wallet_id: string;
  payment_mode: "direct_payment";
  direct_payment_method: DirectPaymentMethod;
  booking_gross_kobo: number;
  commission_bps: number;
  flat_fee_kobo: number;
  commission_due_kobo: number;
  commission_paid_kobo: number;
  commission_outstanding_kobo: number;
  status: "outstanding" | "partially_collected" | "collected" | "waived" | "reversed";
  customer_confirmed_at: string | null;
  pro_confirmed_at: string | null;
  settled_at: string | null;
  waived_or_reversed_reason: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  booking?: {
    reference_code: string;
    title: string;
    status: string;
    city: string;
  } | null;
  professional?: {
    business_name: string;
  } | null;
}

export interface CommissionDeductionItem {
  id: string;
  deduction_code: string;
  obligation_id: string;
  booking_id: string;
  professional_id: string;
  wallet_id: string;
  source_type:
    | "wallet_available_balance"
    | "future_online_earning"
    | "wallet_top_up"
    | "admin_settlement";
  source_payment_transaction_id: string | null;
  source_booking_id: string | null;
  ledger_entry_id: string | null;
  amount_kobo: number;
  remaining_obligation_after_kobo: number;
  notes: string | null;
  created_at: string;
}

export interface BookingHybridPaymentRecord {
  id: string;
  reference_code: string;
  title: string;
  customer_id: string;
  professional_id: string | null;
  service_id: string | null;
  category_id: string | null;
  city: string;
  status: string;
  agreed_amount_kobo: number | null;
  budget_estimate_kobo: number | null;
  payment_mode: BookingPaymentMode;
  payment_status: string;
  direct_payment_method: DirectPaymentMethod | null;
  direct_payment_amount_kobo: number | null;
  direct_payment_notes: string | null;
  customer_payment_confirmed_at: string | null;
  pro_payment_confirmed_at: string | null;
  commission_collection_status: string;
  platform_commission_kobo: number | null;
  professional_net_earnings_kobo: number | null;
  online_split_applied: boolean;
  paystack_subaccount_code: string | null;
}

/**
 * Backend wrapper for Paystack Split Online Booking Payment RPC
 */
export async function recordOnlineSplitBookingPaymentToLedger(params: {
  paymentTransactionId: string;
  subaccountCode: string;
  gatewayFeeKobo?: number;
  actorUserId?: string | null;
}): Promise<{ ok: boolean; idempotent?: boolean; error?: string }> {
  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_record_online_split_booking_payment",
    {
      method: "POST",
      body: {
        p_payment_transaction_id: params.paymentTransactionId,
        p_subaccount_code: params.subaccountCode,
        p_gateway_fee_kobo: Math.max(0, Math.round(params.gatewayFeeKobo || 0)),
        p_actor_user_id: params.actorUserId || null,
      },
    }
  );
  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: (!res.ok ? res.message : null) || "Failed to post online split payment to ledger.",
    };
  }
  return { ok: Boolean(res.data.ok), idempotent: Boolean(res.data.idempotent) };
}

/**
 * Backend wrapper for Professional Wallet Top-Up RPC (credits wallet + FIFO commission recovery)
 */
export async function creditProfessionalWalletTopUpToLedger(params: {
  paymentTransactionId: string;
  gatewayFeeKobo?: number;
  actorUserId?: string | null;
}): Promise<{
  ok: boolean;
  idempotent?: boolean;
  topUpAmountKobo?: number;
  recoveredKobo?: number;
  availableBalanceKobo?: number;
  outstandingCommissionKobo?: number;
  error?: string;
}> {
  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_credit_wallet_top_up",
    {
      method: "POST",
      body: {
        p_payment_transaction_id: params.paymentTransactionId,
        p_gateway_fee_kobo: Math.max(0, Math.round(params.gatewayFeeKobo || 0)),
        p_actor_user_id: params.actorUserId || null,
      },
    }
  );
  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: (!res.ok ? res.message : null) || "Failed to credit wallet top-up.",
    };
  }
  const recovery = (res.data.recovery as Record<string, unknown> | undefined) || {};
  return {
    ok: Boolean(res.data.ok),
    idempotent: Boolean(res.data.idempotent),
    topUpAmountKobo: Number(res.data.top_up_amount_kobo ?? res.data.amount_kobo ?? 0),
    recoveredKobo: Number(recovery.recovered_kobo ?? 0),
    availableBalanceKobo: Number(res.data.available_balance_kobo ?? 0),
    outstandingCommissionKobo: Number(res.data.outstanding_commission_kobo ?? 0),
  };
}

/**
 * Allows the booking's customer to select Online Paystack or Direct Payment
 * (before the booking is paid or cancelled).
 */
export async function selectBookingPaymentMode(params: {
  bookingId: string;
  customerUserId: string;
  paymentMode: "online_paystack" | "direct_payment";
  directPaymentMethod?: DirectPaymentMethod | null;
  notes?: string | null;
}): Promise<{
  ok: boolean;
  status: number;
  booking?: BookingHybridPaymentRecord;
  message?: string;
  error?: string;
}> {
  const res = await supabaseAdminFetch<BookingHybridPaymentRecord[]>(
    `/rest/v1/bookings?select=id,reference_code,title,customer_id,professional_id,service_id,category_id,city,status,agreed_amount_kobo,budget_estimate_kobo,payment_mode,payment_status,direct_payment_method,direct_payment_amount_kobo,direct_payment_notes,customer_payment_confirmed_at,pro_payment_confirmed_at,commission_collection_status,platform_commission_kobo,professional_net_earnings_kobo,online_split_applied,paystack_subaccount_code&id=eq.${encodeURIComponent(params.bookingId)}&deleted_at=is.null&limit=1`
  );
  const booking = res.ok ? res.data?.[0] : undefined;
  if (!booking) {
    return { ok: false, status: 404, error: "Booking not found." };
  }
  if (booking.customer_id !== params.customerUserId) {
    return { ok: false, status: 403, error: "Only the booking customer can choose the payment option." };
  }
  if (["cancelled", "refunded"].includes(booking.status) || booking.payment_status === "paid") {
    return {
      ok: false,
      status: 409,
      error: "Payment method cannot be changed after payment is confirmed or booking is cancelled.",
    };
  }

  const validMethod: DirectPaymentMethod | null =
    params.paymentMode === "direct_payment"
      ? params.directPaymentMethod && ["cash", "bank_transfer", "pos", "other"].includes(params.directPaymentMethod)
        ? params.directPaymentMethod
        : "cash"
      : null;

  const updateRes = await supabaseAdminFetch<BookingHybridPaymentRecord[]>(
    `/rest/v1/bookings?id=eq.${encodeURIComponent(booking.id)}&select=id,reference_code,title,customer_id,professional_id,service_id,category_id,city,status,agreed_amount_kobo,budget_estimate_kobo,payment_mode,payment_status,direct_payment_method,direct_payment_amount_kobo,direct_payment_notes,customer_payment_confirmed_at,pro_payment_confirmed_at,commission_collection_status,platform_commission_kobo,professional_net_earnings_kobo,online_split_applied,paystack_subaccount_code`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: {
        payment_mode: params.paymentMode,
        direct_payment_method: validMethod,
        direct_payment_notes: params.notes?.trim() ? params.notes.trim().slice(0, 300) : booking.direct_payment_notes,
        updated_at: new Date().toISOString(),
      },
    }
  );

  if (!updateRes.ok || !updateRes.data?.[0]) {
    return {
      ok: false,
      status: 500,
      error: (!updateRes.ok ? updateRes.message : null) || "Failed to update payment mode.",
    };
  }

  await supabaseAdminFetch("/rest/v1/audit_logs", {
    method: "POST",
    body: {
      actor_user_id: params.customerUserId,
      action: "booking.payment_mode_selected",
      entity_type: "booking",
      entity_id: booking.id,
      new_values: {
        payment_mode: params.paymentMode,
        direct_payment_method: validMethod,
      },
    },
  });

  return {
    ok: true,
    status: 200,
    booking: updateRes.data[0],
    message:
      params.paymentMode === "direct_payment"
        ? `Direct payment (${(validMethod || "cash").replace("_", " ")}) selected.`
        : "Online payment via EasyLife Paystack selected.",
  };
}

/**
 * Customer OR Professional confirms direct payment for a booking.
 * Once BOTH parties confirm, atomically invokes `finance_settle_direct_booking_payment`
 * to create the commission obligation & run immediate wallet deduction if balance is available.
 */
export async function confirmDirectBookingPayment(params: {
  bookingId: string;
  actorUserId: string;
  actorRole: "customer" | "professional";
  directPaymentMethod?: DirectPaymentMethod;
  confirmedAmountNaira?: number;
  notes?: string;
}): Promise<{
  ok: boolean;
  status: number;
  bothConfirmed: boolean;
  settled?: boolean;
  obligation?: Record<string, unknown>;
  message?: string;
  error?: string;
}> {
  const bRes = await supabaseAdminFetch<BookingHybridPaymentRecord[]>(
    `/rest/v1/bookings?select=id,reference_code,title,customer_id,professional_id,service_id,category_id,city,status,agreed_amount_kobo,budget_estimate_kobo,payment_mode,payment_status,direct_payment_method,direct_payment_amount_kobo,direct_payment_notes,customer_payment_confirmed_at,pro_payment_confirmed_at,commission_collection_status,platform_commission_kobo,professional_net_earnings_kobo,online_split_applied,paystack_subaccount_code&id=eq.${encodeURIComponent(params.bookingId)}&deleted_at=is.null&limit=1`
  );
  const booking = bRes.ok ? bRes.data?.[0] : undefined;
  if (!booking) {
    return { ok: false, status: 404, bothConfirmed: false, error: "Booking not found." };
  }

  if (["cancelled"].includes(booking.status)) {
    return {
      ok: false,
      status: 409,
      bothConfirmed: false,
      error: `Direct payment cannot be confirmed while booking is ${booking.status}.`,
    };
  }

  if (!booking.professional_id) {
    return {
      ok: false,
      status: 400,
      bothConfirmed: false,
      error: "A professional must be assigned to this booking before confirming direct payment.",
    };
  }

  // Verify caller authorization strictly against DB records
  if (params.actorRole === "customer") {
    if (booking.customer_id !== params.actorUserId) {
      return { ok: false, status: 403, bothConfirmed: false, error: "Only the booking customer can submit customer payment confirmation." };
    }
  } else {
    const proRes = await supabaseAdminFetch<Array<{ id: string; user_id: string }>>(
      `/rest/v1/professional_profiles?select=id,user_id&id=eq.${encodeURIComponent(booking.professional_id)}&limit=1`
    );
    const pro = proRes.ok ? proRes.data?.[0] : undefined;
    if (!pro || pro.user_id !== params.actorUserId) {
      return { ok: false, status: 403, bothConfirmed: false, error: "Only the assigned professional can confirm receipt of direct payment." };
    }
  }

  // Authoritative amount resolution: prefer agreed_amount_kobo, then existing direct amount, then validated input
  const inputKobo =
    typeof params.confirmedAmountNaira === "number" && Number.isFinite(params.confirmedAmountNaira) && params.confirmedAmountNaira > 0
      ? Math.round(params.confirmedAmountNaira * 100)
      : null;

  const authoritativeAmountKobo =
    booking.agreed_amount_kobo && booking.agreed_amount_kobo > 0
      ? booking.agreed_amount_kobo
      : booking.direct_payment_amount_kobo && booking.direct_payment_amount_kobo > 0
      ? booking.direct_payment_amount_kobo
      : inputKobo && inputKobo >= 10_000
      ? inputKobo
      : booking.budget_estimate_kobo && booking.budget_estimate_kobo > 0
      ? booking.budget_estimate_kobo
      : null;

  if (!authoritativeAmountKobo || authoritativeAmountKobo <= 0) {
    return {
      ok: false,
      status: 400,
      bothConfirmed: false,
      error: "Please enter the agreed service amount (minimum ₦100) to confirm direct payment.",
    };
  }

  const method: DirectPaymentMethod =
    params.directPaymentMethod && ["cash", "bank_transfer", "pos", "other"].includes(params.directPaymentMethod)
      ? params.directPaymentMethod
      : booking.direct_payment_method || "cash";

  const nowIso = new Date().toISOString();
  const patchBody: Record<string, unknown> = {
    payment_mode: "direct_payment",
    direct_payment_method: method,
    direct_payment_amount_kobo: authoritativeAmountKobo,
    updated_at: nowIso,
  };
  if (params.notes?.trim()) {
    patchBody.direct_payment_notes = params.notes.trim().slice(0, 300);
  }
  if (params.actorRole === "customer") {
    patchBody.customer_payment_confirmed_at = booking.customer_payment_confirmed_at || nowIso;
  } else {
    patchBody.pro_payment_confirmed_at = booking.pro_payment_confirmed_at || nowIso;
  }

  const patchRes = await supabaseAdminFetch<BookingHybridPaymentRecord[]>(
    `/rest/v1/bookings?id=eq.${encodeURIComponent(booking.id)}&select=id,reference_code,customer_payment_confirmed_at,pro_payment_confirmed_at,direct_payment_method,direct_payment_amount_kobo`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: patchBody,
    }
  );
  if (!patchRes.ok || !patchRes.data?.[0]) {
    return {
      ok: false,
      status: 500,
      bothConfirmed: false,
      error: (!patchRes.ok ? patchRes.message : null) || "Failed to save payment confirmation.",
    };
  }

  const updated = patchRes.data[0];
  const bothConfirmed = Boolean(updated.customer_payment_confirmed_at && updated.pro_payment_confirmed_at);

  await supabaseAdminFetch("/rest/v1/audit_logs", {
    method: "POST",
    body: {
      actor_user_id: params.actorUserId,
      action:
        params.actorRole === "customer"
          ? "booking.direct_payment_customer_confirmed"
          : "booking.direct_payment_pro_confirmed",
      entity_type: "booking",
      entity_id: booking.id,
      new_values: {
        direct_payment_method: method,
        direct_payment_amount_kobo: authoritativeAmountKobo,
        both_confirmed: bothConfirmed,
      },
    },
  });

  if (!bothConfirmed) {
    return {
      ok: true,
      status: 200,
      bothConfirmed: false,
      settled: false,
      message:
        params.actorRole === "customer"
          ? "Your direct payment confirmation has been recorded. Waiting for the professional to confirm receipt."
          : "Receipt of direct payment recorded. Waiting for the customer to confirm payment.",
    };
  }

  // Both parties have confirmed — atomically settle direct booking & create/deduct commission obligation
  const settleRes = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_settle_direct_booking_payment",
    {
      method: "POST",
      body: {
        p_booking_id: booking.id,
        p_confirmed_amount_kobo: authoritativeAmountKobo,
        p_direct_method: method,
        p_actor_user_id: params.actorUserId,
        p_override_dual_confirm: false,
      },
    }
  );

  if (!settleRes.ok || !settleRes.data || !settleRes.data.ok) {
    return {
      ok: false,
      status: 500,
      bothConfirmed: true,
      settled: false,
      error:
        (!settleRes.ok ? settleRes.message : String(settleRes.data?.reason || "")) ||
        "Failed to settle direct payment commission obligation.",
    };
  }

  return {
    ok: true,
    status: 200,
    bothConfirmed: true,
    settled: true,
    obligation: settleRes.data,
    message:
      Number(settleRes.data.commission_outstanding_kobo || 0) === 0
        ? "Direct payment confirmed by both parties and platform commission settled from wallet."
        : "Direct payment confirmed by both parties. Applicable commission has been logged to the professional wallet.",
  };
}

/**
 * Resolves authoritative booking payment calculation + optional Paystack Split Subaccount
 * for a customer initiating an online Paystack payment on a booking.
 */
export async function prepareOnlineBookingSplitContext(params: {
  bookingId: string;
  customerUserId: string;
}): Promise<{
  ok: boolean;
  status: number;
  booking?: BookingHybridPaymentRecord;
  amountKobo?: number;
  commissionKobo?: number;
  professionalNetKobo?: number;
  subaccountCode?: string | null;
  error?: string;
}> {
  const bRes = await supabaseAdminFetch<BookingHybridPaymentRecord[]>(
    `/rest/v1/bookings?select=id,reference_code,title,customer_id,professional_id,service_id,category_id,city,status,agreed_amount_kobo,budget_estimate_kobo,payment_mode,payment_status,direct_payment_method,direct_payment_amount_kobo,direct_payment_notes,customer_payment_confirmed_at,pro_payment_confirmed_at,commission_collection_status,platform_commission_kobo,professional_net_earnings_kobo,online_split_applied,paystack_subaccount_code&id=eq.${encodeURIComponent(params.bookingId)}&deleted_at=is.null&limit=1`
  );
  const booking = bRes.ok ? bRes.data?.[0] : undefined;
  if (!booking) {
    return { ok: false, status: 404, error: "Booking not found." };
  }
  if (booking.customer_id !== params.customerUserId) {
    return { ok: false, status: 403, error: "Only the booking customer can pay for this booking." };
  }
  if (booking.payment_status === "paid") {
    return { ok: false, status: 409, error: "This booking has already been paid." };
  }
  if (["cancelled"].includes(booking.status)) {
    return { ok: false, status: 409, error: `Cannot pay for a ${booking.status} booking.` };
  }
  if (!booking.professional_id) {
    return { ok: false, status: 400, error: "A professional must be assigned before online payment can be initiated." };
  }

  const amountKobo =
    booking.agreed_amount_kobo && booking.agreed_amount_kobo > 0
      ? booking.agreed_amount_kobo
      : booking.budget_estimate_kobo && booking.budget_estimate_kobo > 0
      ? booking.budget_estimate_kobo
      : 0;

  if (amountKobo < 10_000) {
    return {
      ok: false,
      status: 400,
      error: "An agreed quotation or service amount (minimum ₦100) is required before online payment.",
    };
  }

  const comm = await resolveBookingCommission({
    grossAmountKobo: amountKobo,
    professionalId: booking.professional_id,
    serviceId: booking.service_id,
    categoryId: booking.category_id,
    city: booking.city,
  });

  // Check if the assigned professional has an active Paystack subaccount for native split settlement
  const bankRes = await supabaseAdminFetch<Array<{ paystack_subaccount_code: string | null }>>(
    `/rest/v1/professional_bank_accounts?select=paystack_subaccount_code&professional_id=eq.${encodeURIComponent(booking.professional_id)}&is_active=eq.true&paystack_subaccount_code=not.is.null&order=is_default.desc,created_at.desc&limit=1`
  );
  const subaccountCode = bankRes.ok ? bankRes.data?.[0]?.paystack_subaccount_code || null : null;

  // Mark booking payment_mode as online_paystack
  await supabaseAdminFetch(`/rest/v1/bookings?id=eq.${encodeURIComponent(booking.id)}`, {
    method: "PATCH",
    body: {
      payment_mode: "online_paystack",
      updated_at: new Date().toISOString(),
    },
  });

  return {
    ok: true,
    status: 200,
    booking,
    amountKobo,
    commissionKobo: comm.commissionKobo,
    professionalNetKobo: comm.professionalNetKobo,
    subaccountCode,
  };
}

/**
 * Fetches hybrid commission obligations, deduction records, and direct/online booking stats
 * for a single Professional (used in /pro/earnings).
 */
export async function getProfessionalHybridCommissionData(professionalId: string): Promise<{
  obligations: ProfessionalCommissionObligationItem[];
  deductions: CommissionDeductionItem[];
  walletHybridMetrics: {
    outstanding_commission_kobo: number;
    total_commission_deducted_kobo: number;
    total_top_ups_kobo: number;
    total_direct_gmv_kobo: number;
    total_online_earned_kobo: number;
    total_split_settled_kobo: number;
  };
}> {
  const [obRes, dedRes, wRes] = await Promise.all([
    supabaseAdminFetch<ProfessionalCommissionObligationItem[]>(
      `/rest/v1/professional_commission_obligations?select=*,booking:bookings(reference_code,title,status,city)&professional_id=eq.${encodeURIComponent(professionalId)}&order=created_at.desc&limit=60`
    ),
    supabaseAdminFetch<CommissionDeductionItem[]>(
      `/rest/v1/commission_deduction_records?select=*&professional_id=eq.${encodeURIComponent(professionalId)}&order=created_at.desc&limit=80`
    ),
    supabaseAdminFetch<
      Array<{
        outstanding_commission_kobo: number;
        total_commission_deducted_kobo: number;
        total_top_ups_kobo: number;
        total_direct_gmv_kobo: number;
        total_online_earned_kobo: number;
        total_split_settled_kobo: number;
      }>
    >(
      `/rest/v1/professional_wallets?select=outstanding_commission_kobo,total_commission_deducted_kobo,total_top_ups_kobo,total_direct_gmv_kobo,total_online_earned_kobo,total_split_settled_kobo&professional_id=eq.${encodeURIComponent(professionalId)}&limit=1`
    ),
  ]);

  const w = wRes.ok ? wRes.data?.[0] : undefined;

  return {
    obligations: obRes.ok && Array.isArray(obRes.data) ? obRes.data : [],
    deductions: dedRes.ok && Array.isArray(dedRes.data) ? dedRes.data : [],
    walletHybridMetrics: {
      outstanding_commission_kobo: Number(w?.outstanding_commission_kobo || 0),
      total_commission_deducted_kobo: Number(w?.total_commission_deducted_kobo || 0),
      total_top_ups_kobo: Number(w?.total_top_ups_kobo || 0),
      total_direct_gmv_kobo: Number(w?.total_direct_gmv_kobo || 0),
      total_online_earned_kobo: Number(w?.total_online_earned_kobo || 0),
      total_split_settled_kobo: Number(w?.total_split_settled_kobo || 0),
    },
  };
}

/**
 * Admin Hybrid Commission & Direct/Online Marketplace Snapshot for /admin/finance
 */
export async function getAdminHybridCommissionSnapshot(): Promise<{
  obligations: ProfessionalCommissionObligationItem[];
  deductions: CommissionDeductionItem[];
  directBookings: Array<{
    id: string;
    reference_code: string;
    title: string;
    status: string;
    payment_mode: string;
    payment_status: string;
    direct_payment_method: string | null;
    direct_payment_amount_kobo: number | null;
    agreed_amount_kobo: number | null;
    platform_commission_kobo: number | null;
    commission_collection_status: string;
    customer_payment_confirmed_at: string | null;
    pro_payment_confirmed_at: string | null;
    created_at: string;
  }>;
  onlineBookings: Array<{
    id: string;
    reference_code: string;
    title: string;
    status: string;
    payment_mode: string;
    payment_status: string;
    agreed_amount_kobo: number | null;
    platform_commission_kobo: number | null;
    professional_net_earnings_kobo: number | null;
    commission_collection_status: string;
    online_split_applied: boolean;
    paystack_subaccount_code: string | null;
    created_at: string;
  }>;
  totals: {
    total_obligations_count: number;
    unpaid_obligations_count: number;
    total_commission_due_kobo: number;
    total_commission_collected_from_direct_kobo: number;
    total_commission_outstanding_kobo: number;
  };
}> {
  const [obRes, dedRes, directRes, onlineRes] = await Promise.all([
    supabaseAdminFetch<ProfessionalCommissionObligationItem[]>(
      "/rest/v1/professional_commission_obligations?select=*,booking:bookings(reference_code,title,status,city),professional:professional_profiles(business_name)&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<CommissionDeductionItem[]>(
      "/rest/v1/commission_deduction_records?select=*&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<Array<Record<string, unknown>>>(
      "/rest/v1/bookings?select=id,reference_code,title,status,payment_mode,payment_status,direct_payment_method,direct_payment_amount_kobo,agreed_amount_kobo,platform_commission_kobo,commission_collection_status,customer_payment_confirmed_at,pro_payment_confirmed_at,created_at&payment_mode=eq.direct_payment&deleted_at=is.null&order=created_at.desc&limit=60"
    ),
    supabaseAdminFetch<Array<Record<string, unknown>>>(
      "/rest/v1/bookings?select=id,reference_code,title,status,payment_mode,payment_status,agreed_amount_kobo,platform_commission_kobo,professional_net_earnings_kobo,commission_collection_status,online_split_applied,paystack_subaccount_code,created_at&payment_mode=eq.online_paystack&deleted_at=is.null&order=created_at.desc&limit=60"
    ),
  ]);

  const obligations = obRes.ok && Array.isArray(obRes.data) ? obRes.data : [];
  const deductions = dedRes.ok && Array.isArray(dedRes.data) ? dedRes.data : [];

  const totals = obligations.reduce(
    (acc, ob) => {
      acc.total_obligations_count += 1;
      if (ob.status === "outstanding" || ob.status === "partially_collected") {
        acc.unpaid_obligations_count += 1;
        acc.total_commission_outstanding_kobo += Number(ob.commission_outstanding_kobo || 0);
      }
      acc.total_commission_due_kobo += Number(ob.commission_due_kobo || 0);
      acc.total_commission_collected_from_direct_kobo += Number(ob.commission_paid_kobo || 0);
      return acc;
    },
    {
      total_obligations_count: 0,
      unpaid_obligations_count: 0,
      total_commission_due_kobo: 0,
      total_commission_collected_from_direct_kobo: 0,
      total_commission_outstanding_kobo: 0,
    }
  );

  return {
    obligations,
    deductions,
    directBookings: (directRes.ok && Array.isArray(directRes.data) ? directRes.data : []) as any,
    onlineBookings: (onlineRes.ok && Array.isArray(onlineRes.data) ? onlineRes.data : []) as any,
    totals,
  };
}

/**
 * Admin Arbitration / Commission Obligation Control Actions
 */
export async function adminAdjustCommissionObligation(params: {
  obligationId: string;
  action: "waived" | "reversed";
  reason: string;
  actorUserId: string;
}): Promise<{ ok: boolean; status: number; data?: Record<string, unknown>; error?: string }> {
  if (!params.reason || params.reason.trim().length < 5) {
    return { ok: false, status: 400, error: "Please provide a clear audit reason (minimum 5 characters)." };
  }

  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_waive_or_reverse_commission_obligation",
    {
      method: "POST",
      body: {
        p_obligation_id: params.obligationId,
        p_action: params.action,
        p_reason: params.reason.trim(),
        p_actor_user_id: params.actorUserId,
      },
    }
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      status: 500,
      error: (!res.ok ? res.message : null) || "Failed to update commission obligation.",
    };
  }
  return { ok: true, status: 200, data: res.data };
}

export async function adminTriggerFifoRecovery(params: {
  professionalId: string;
  actorUserId: string;
}): Promise<{ ok: boolean; status: number; data?: Record<string, unknown>; error?: string }> {
  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_recover_outstanding_commissions",
    {
      method: "POST",
      body: {
        p_professional_id: params.professionalId,
        p_source_type: "admin_settlement",
        p_source_payment_tx_id: null,
        p_source_booking_id: null,
        p_actor_user_id: params.actorUserId,
        p_idempotency_prefix: `admin_rec:${params.professionalId}:${Date.now()}`,
      },
    }
  );
  if (!res.ok || !res.data) {
    return {
      ok: false,
      status: 500,
      error: (!res.ok ? res.message : null) || "Failed to execute commission recovery.",
    };
  }
  return { ok: true, status: 200, data: res.data };
}

export async function adminArbitrateDirectPayment(params: {
  bookingId: string;
  confirmedAmountKobo?: number;
  directMethod?: DirectPaymentMethod;
  actorUserId: string;
}): Promise<{ ok: boolean; status: number; data?: Record<string, unknown>; error?: string }> {
  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_settle_direct_booking_payment",
    {
      method: "POST",
      body: {
        p_booking_id: params.bookingId,
        p_confirmed_amount_kobo: params.confirmedAmountKobo || null,
        p_direct_method: params.directMethod || null,
        p_actor_user_id: params.actorUserId,
        p_override_dual_confirm: true,
      },
    }
  );
  if (!res.ok || !res.data) {
    return {
      ok: false,
      status: 500,
      error: (!res.ok ? res.message : null) || "Failed to settle direct booking payment.",
    };
  }
  return { ok: true, status: 200, data: res.data };
}
