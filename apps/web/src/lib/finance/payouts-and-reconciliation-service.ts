/**
 * EasyLife Admin Payout Management, Transfer Webhook Automation &
 * Paystack Reconciliation Service (Stage 7)
 *
 * Security & Accounting Guarantees:
 * - Dual-control separation:
 *     * Approving/Rejecting withdrawals requires `wallets_payouts:approve`
 *     * Executing Paystack bank transfers requires `wallets_payouts:financial_execute`
 * - Live Paystack bank transfers remain blocked by safety guard unless BOTH
 *   environment `PAYSTACK_LIVE_TRANSFERS_ENABLED=true` AND policy
 *   `allow_live_paystack_transfers=true` are explicitly enabled.
 * - Idempotent Paystack webhook deduplication in `public.paystack_webhook_events`.
 * - Failed / rejected / reversed transfers automatically restore reserved funds
 *   back into the professional's available wallet balance via Stage 2 atomic RPCs.
 */

import { supabaseAdminFetch } from "@/lib/supabase/admin";
import type { AdminCheckResult } from "@/lib/auth/admin-guard";
import { paystackTransfersService } from "@/lib/payments/paystack-transfers-service";
import { getWithdrawalPolicy } from "./bank-accounts-service";
import { recordFinancialAuditLog, recordRefundAndLedgerAdjustment } from "./ledger-service";
import { finalizeWalletWithdrawal, reconcileProfessionalWallet } from "./wallet-service";

async function notifyProPayoutEvent(params: {
  userId: string;
  withdrawalId: string;
  notificationType: string;
  title: string;
  body: string;
  metadata?: Record<string, unknown>;
}) {
  await supabaseAdminFetch("/rest/v1/notifications", {
    method: "POST",
    body: {
      user_id: params.userId,
      notification_type: params.notificationType,
      title: params.title,
      body: params.body,
      action_url: "/pro/earnings?tab=withdrawals",
      entity_type: "professional_withdrawal",
      entity_id: params.withdrawalId,
      channels: ["in_app"],
      is_read: false,
      metadata: params.metadata || {},
    },
  });
}

export async function getAdminPayoutsSnapshot() {
  const [withdrawalsRes, walletsRes, prosRes, reconRes, webhooksRes, policy, paystackBalance] =
    await Promise.all([
      supabaseAdminFetch<any[]>(
        "/rest/v1/professional_withdrawals?select=*&order=created_at.desc&limit=150"
      ),
      supabaseAdminFetch<any[]>(
        "/rest/v1/professional_wallets?select=*&order=available_balance_kobo.desc&limit=150"
      ),
      supabaseAdminFetch<any[]>(
        "/rest/v1/professional_profiles?deleted_at=is.null&select=id,user_id,business_name,primary_city"
      ),
      supabaseAdminFetch<any[]>(
        "/rest/v1/financial_reconciliation_records?select=*&order=created_at.desc&limit=100"
      ),
      supabaseAdminFetch<any[]>(
        "/rest/v1/paystack_webhook_events?select=id,event_key,event_type,reference,signature_valid,processing_status,error_message,processed_at,created_at&order=created_at.desc&limit=80"
      ),
      getWithdrawalPolicy(),
      paystackTransfersService.getBalance(),
    ]);

  const prosById = new Map<string, { business_name: string; primary_city: string }>();
  if (prosRes.ok && Array.isArray(prosRes.data)) {
    for (const p of prosRes.data) {
      prosById.set(p.id, {
        business_name: p.business_name,
        primary_city: p.primary_city,
      });
    }
  }

  const withdrawals = (withdrawalsRes.ok && Array.isArray(withdrawalsRes.data) ? withdrawalsRes.data : []).map(
    (w) => ({
      ...w,
      professional_name: prosById.get(w.professional_id)?.business_name || "Professional",
    })
  );

  const wallets = (walletsRes.ok && Array.isArray(walletsRes.data) ? walletsRes.data : []).map(
    (w) => ({
      ...w,
      professional_name: prosById.get(w.professional_id)?.business_name || "Professional",
      primary_city: prosById.get(w.professional_id)?.primary_city || "",
    })
  );

  return {
    withdrawals,
    wallets,
    reconciliations: reconRes.ok && Array.isArray(reconRes.data) ? reconRes.data : [],
    webhookEvents: webhooksRes.ok && Array.isArray(webhooksRes.data) ? webhooksRes.data : [],
    policy,
    paystackBalance,
  };
}

export async function approveWithdrawalRequest(
  actor: AdminCheckResult,
  withdrawalId: string,
  notes?: string
): Promise<{ ok: boolean; status: number; message: string }> {
  if (!actor.permissions.wallets_payouts?.approve) {
    return { ok: false, status: 403, message: "Requires wallets_payouts:approve permission." };
  }

  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/professional_withdrawals?id=eq.${encodeURIComponent(withdrawalId)}&select=*&limit=1`
  );
  const wdr = res.ok ? res.data?.[0] : null;
  if (!wdr) return { ok: false, status: 404, message: "Withdrawal request not found." };
  if (wdr.status !== "pending") {
    return {
      ok: false,
      status: 400,
      message: `Cannot approve withdrawal in status '${wdr.status}'.`,
    };
  }

  const nowIso = new Date().toISOString();
  const upd = await supabaseAdminFetch(
    `/rest/v1/professional_withdrawals?id=eq.${encodeURIComponent(wdr.id)}`,
    {
      method: "PATCH",
      body: {
        status: "approved",
        approved_by: actor.user.id,
        approved_at: nowIso,
        notes: notes?.trim() || wdr.notes || null,
        updated_at: nowIso,
      },
    }
  );
  if (!upd.ok) {
    return { ok: false, status: 500, message: upd.message || "Failed to approve withdrawal." };
  }

  await Promise.all([
    supabaseAdminFetch("/rest/v1/financial_transaction_status_history", {
      method: "POST",
      body: {
        entity_type: "withdrawal",
        entity_id: wdr.id,
        reference: wdr.reference_code,
        from_status: "pending",
        to_status: "approved",
        actor_user_id: actor.user.id,
        source: "admin_payout_queue",
        reason: notes?.trim() || "Approved by authorised administrator",
      },
    }),
    recordFinancialAuditLog({
      actorUserId: actor.user.id,
      action: "finance.withdrawal_approved",
      entityType: "professional_withdrawal",
      entityId: wdr.id,
      oldValues: { status: "pending" },
      newValues: { status: "approved", notes: notes?.trim() || null },
    }),
    notifyProPayoutEvent({
      userId: wdr.user_id,
      withdrawalId: wdr.id,
      notificationType: "withdrawal_approved",
      title: "Withdrawal Approved",
      body: `Your withdrawal ${wdr.reference_code} to ${wdr.bank_name} (${wdr.account_number_masked}) has been approved and queued for Paystack transfer.`,
      metadata: { reference_code: wdr.reference_code },
    }),
  ]);

  return { ok: true, status: 200, message: `Withdrawal ${wdr.reference_code} approved.` };
}

export async function rejectWithdrawalRequest(
  actor: AdminCheckResult,
  withdrawalId: string,
  reason: string
): Promise<{ ok: boolean; status: number; message: string }> {
  if (!actor.permissions.wallets_payouts?.approve) {
    return { ok: false, status: 403, message: "Requires wallets_payouts:approve permission." };
  }
  if (!reason.trim()) {
    return { ok: false, status: 400, message: "A rejection reason is required." };
  }

  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/professional_withdrawals?id=eq.${encodeURIComponent(withdrawalId)}&select=*&limit=1`
  );
  const wdr = res.ok ? res.data?.[0] : null;
  if (!wdr) return { ok: false, status: 404, message: "Withdrawal request not found." };
  // A transfer already sent to Paystack must never be 'rejected' (funds could be paid AND restored).
  if (!["pending", "approved"].includes(wdr.status)) {
    return {
      ok: false,
      status: 400,
      message: `Cannot reject a withdrawal in status '${wdr.status}'. Use transfer reconciliation / finalize for processing payouts.`,
    };
  }

  const fin = await finalizeWalletWithdrawal({
    withdrawalId: wdr.id,
    outcome: "rejected",
    actorUserId: actor.user.id,
    reason: reason.trim(),
  });

  if (!fin.ok) {
    return { ok: false, status: 400, message: fin.error || "Failed to reject withdrawal." };
  }

  await notifyProPayoutEvent({
    userId: wdr.user_id,
    withdrawalId: wdr.id,
    notificationType: "withdrawal_rejected",
    title: "Withdrawal Rejected — Balance Restored",
    body: `Your withdrawal ${wdr.reference_code} was rejected (${reason.trim()}). The reserved funds have been restored to your available wallet balance.`,
    metadata: { reference_code: wdr.reference_code, reason: reason.trim() },
  });

  return {
    ok: true,
    status: 200,
    message: `Withdrawal ${wdr.reference_code} rejected and funds restored to professional's available balance.`,
  };
}

/**
 * Initiates the actual Paystack Bank Transfer for an approved withdrawal.
 * Strictly requires separate `wallets_payouts:financial_execute` permission (dual control!).
 */
export async function executeWithdrawalPayout(
  actor: AdminCheckResult,
  withdrawalId: string
): Promise<{
  ok: boolean;
  status: number;
  message: string;
  transferCode?: string;
  transferStatus?: string;
}> {
  if (!actor.permissions.wallets_payouts?.financial_execute) {
    return {
      ok: false,
      status: 403,
      message: "Permission denied: requires wallets_payouts:financial_execute capability to execute payouts.",
    };
  }

  const [res, policy] = await Promise.all([
    supabaseAdminFetch<any[]>(
      `/rest/v1/professional_withdrawals?id=eq.${encodeURIComponent(withdrawalId)}&select=*&limit=1`
    ),
    getWithdrawalPolicy(),
  ]);

  const wdr = res.ok ? res.data?.[0] : null;
  if (!wdr) return { ok: false, status: 404, message: "Withdrawal request not found." };

  const autoApproveEligible =
    !policy.require_admin_approval &&
    wdr.status === "pending" &&
    Number(wdr.amount_kobo) <= policy.auto_approve_below_kobo;

  if (wdr.status !== "approved" && !autoApproveEligible) {
    return {
      ok: false,
      status: 400,
      message: `Withdrawal must be in 'approved' status before transfer execution (current: '${wdr.status}').`,
    };
  }

  if (!wdr.transfer_recipient_code) {
    return {
      ok: false,
      status: 400,
      message: "Withdrawal lacks a Paystack verified transfer recipient code (RCP_...).",
    };
  }

  // Atomically claim the withdrawal (approved|pending -> processing) so two admins / double clicks
  // can never initiate two transfers for the same withdrawal.
  const claimNowIso = new Date().toISOString();
  const claim = await supabaseAdminFetch<any[]>(
    `/rest/v1/professional_withdrawals?id=eq.${encodeURIComponent(wdr.id)}&status=eq.${encodeURIComponent(wdr.status)}&select=id`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: { status: "processing", executed_by: actor.user.id, executed_at: claimNowIso, updated_at: claimNowIso },
    }
  );
  if (!claim.ok || !Array.isArray(claim.data) || claim.data.length === 0) {
    return {
      ok: false,
      status: 409,
      message: "This withdrawal is already being processed or its status has changed. Refresh and retry.",
    };
  }

  const netPayoutKobo = Number(wdr.net_payout_kobo || wdr.amount_kobo);
  const transferRes = await paystackTransfersService.initiateTransfer({
    amountKobo: netPayoutKobo,
    recipientCode: wdr.transfer_recipient_code,
    reference: wdr.reference_code,
    reason: `EasyLife Payout ${wdr.reference_code}`,
    allowLiveTransfersFromPolicy: policy.allow_live_paystack_transfers,
  });

  if (!transferRes.ok) {
    // Release the claim so the payout can be retried after the cause is fixed.
    await supabaseAdminFetch(
      `/rest/v1/professional_withdrawals?id=eq.${encodeURIComponent(wdr.id)}&status=eq.processing`,
      {
        method: "PATCH",
        body: { status: wdr.status, executed_by: null, executed_at: null, updated_at: new Date().toISOString() },
      }
    );
    await recordFinancialAuditLog({
      actorUserId: actor.user.id,
      action: transferRes.blockedBySafetyGuard
        ? "finance.payout_blocked_safety_guard"
        : "finance.payout_initiation_failed",
      entityType: "professional_withdrawal",
      entityId: wdr.id,
      newValues: { error: transferRes.error, reference_code: wdr.reference_code },
    });

    return {
      ok: false,
      status: transferRes.blockedBySafetyGuard ? 403 : 502,
      message: transferRes.error || "Paystack transfer initiation failed.",
    };
  }

  const nowIso = new Date().toISOString();
  await supabaseAdminFetch(
    `/rest/v1/professional_withdrawals?id=eq.${encodeURIComponent(wdr.id)}`,
    {
      method: "PATCH",
      body: {
        status: "processing",
        paystack_transfer_code: transferRes.transferCode || null,
        paystack_transfer_id: transferRes.transferId || null,
        executed_by: actor.user.id,
        executed_at: nowIso,
        updated_at: nowIso,
      },
    }
  );

  await Promise.all([
    supabaseAdminFetch("/rest/v1/financial_transaction_status_history", {
      method: "POST",
      body: {
        entity_type: "withdrawal",
        entity_id: wdr.id,
        reference: wdr.reference_code,
        from_status: wdr.status,
        to_status: "processing",
        actor_user_id: actor.user.id,
        source: "paystack_transfer_api",
        reason: `Paystack transfer initiated (${transferRes.transferCode || "pending"})`,
      },
    }),
    recordFinancialAuditLog({
      actorUserId: actor.user.id,
      action: "finance.payout_executed",
      entityType: "professional_withdrawal",
      entityId: wdr.id,
      newValues: {
        reference_code: wdr.reference_code,
        paystack_transfer_code: transferRes.transferCode,
        paystack_status: transferRes.status,
        net_payout_kobo: netPayoutKobo,
      },
    }),
  ]);

  // If Paystack synchronously confirms success (common in test mode), finalize atomically!
  if (transferRes.status === "success") {
    await finalizeWalletWithdrawal({
      withdrawalId: wdr.id,
      outcome: "completed",
      actorUserId: actor.user.id,
      reason: "Paystack transfer succeeded",
      paystackTransferCode: transferRes.transferCode || null,
    });
    await notifyProPayoutEvent({
      userId: wdr.user_id,
      withdrawalId: wdr.id,
      notificationType: "withdrawal_completed",
      title: "Payout Completed",
      body: `Your payout ${wdr.reference_code} of ₦${(netPayoutKobo / 100).toLocaleString("en-NG")} to ${wdr.bank_name} (${wdr.account_number_masked}) has been completed.`,
    });
  }

  return {
    ok: true,
    status: 200,
    message: `Paystack transfer initiated for ${wdr.reference_code} (${transferRes.transferCode || transferRes.status}).`,
    transferCode: transferRes.transferCode,
    transferStatus: transferRes.status,
  };
}

export async function manualFinalizeWithdrawal(
  actor: AdminCheckResult,
  withdrawalId: string,
  outcome: "completed" | "failed" | "reversed",
  reason: string
): Promise<{ ok: boolean; status: number; message: string }> {
  if (!actor.permissions.wallets_payouts?.financial_execute) {
    return { ok: false, status: 403, message: "Requires wallets_payouts:financial_execute permission." };
  }

  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/professional_withdrawals?id=eq.${encodeURIComponent(withdrawalId)}&select=*&limit=1`
  );
  const wdr = res.ok ? res.data?.[0] : null;
  if (!wdr) return { ok: false, status: 404, message: "Withdrawal not found." };

  // Never mark a live in-flight / paid transfer as failed or reversed without checking Paystack:
  // doing so would restore funds that were actually paid out (double payment).
  if ((outcome === "failed" || outcome === "reversed") && wdr.status === "processing" && wdr.reference_code) {
    const verify = await paystackTransfersService.verifyTransfer(wdr.reference_code);
    const paystackStatus = verify.ok ? String(verify.status || "").toLowerCase() : "";
    if (verify.ok && ["success", "pending", "otp", "received", "processing"].includes(paystackStatus)) {
      return {
        ok: false,
        status: 409,
        message: `Paystack reports this transfer as '${paystackStatus}'. It cannot be marked ${outcome} while it may still be paid. Wait for the Paystack webhook or reconcile the transfer first.`,
      };
    }
  }

  const fin = await finalizeWalletWithdrawal({
    withdrawalId: wdr.id,
    outcome,
    actorUserId: actor.user.id,
    reason: reason.trim() || `Marked ${outcome} by administrator`,
  });

  if (!fin.ok) return { ok: false, status: 400, message: fin.error || "Failed to finalize withdrawal." };

  await notifyProPayoutEvent({
    userId: wdr.user_id,
    withdrawalId: wdr.id,
    notificationType: `withdrawal_${outcome}`,
    title:
      outcome === "completed"
        ? "Payout Completed"
        : outcome === "reversed"
          ? "Withdrawal Reversed — Funds Restored"
          : "Withdrawal Failed — Funds Restored",
    body:
      outcome === "completed"
        ? `Your payout ${wdr.reference_code} to ${wdr.bank_name} (${wdr.account_number_masked}) is completed.`
        : `Your withdrawal ${wdr.reference_code} was marked ${outcome} (${reason.trim() || "bank transfer issue"}). Reserved funds have been restored to your available balance.`,
  });

  return { ok: true, status: 200, message: `Withdrawal ${wdr.reference_code} finalized as ${outcome}.` };
}

export async function setProfessionalWalletStatus(
  actor: AdminCheckResult,
  walletId: string,
  status: "active" | "frozen" | "suspended",
  reason?: string
): Promise<{ ok: boolean; status: number; message: string }> {
  if (!actor.permissions.wallets_payouts?.approve) {
    return { ok: false, status: 403, message: "Requires wallets_payouts:approve permission." };
  }

  const upd = await supabaseAdminFetch(
    `/rest/v1/professional_wallets?id=eq.${encodeURIComponent(walletId)}`,
    {
      method: "PATCH",
      body: {
        status,
        frozen_reason: status === "active" ? null : reason?.trim() || `Set to ${status} by administrator`,
        updated_at: new Date().toISOString(),
      },
    }
  );

  if (!upd.ok) return { ok: false, status: 500, message: upd.message || "Failed to update wallet status." };

  await recordFinancialAuditLog({
    actorUserId: actor.user.id,
    action: `finance.wallet_${status}`,
    entityType: "professional_wallet",
    entityId: walletId,
    newValues: { status, reason: reason?.trim() || null },
  });

  return { ok: true, status: 200, message: `Professional wallet status set to ${status}.` };
}

// ----------------------------------------------------------------------------
// AUTOMATED PAYSTACK TRANSFER & REFUND WEBHOOK PROCESSOR (IDEMPOTENT)
// ----------------------------------------------------------------------------

export async function processPaystackTransferOrRefundWebhook(payload: {
  event: string;
  data?: {
    reference?: string;
    transaction_reference?: string;
    transfer_code?: string;
    id?: number | string;
    status?: string;
    reason?: string;
    merchant_note?: string;
    customer_note?: string;
    amount?: number;
  };
}): Promise<{ processed: boolean; idempotent?: boolean; status: string; reason?: string }> {
  const eventType = String(payload.event || "");
  const reference = payload.data?.reference ? String(payload.data.reference) : null;
  const txReference = payload.data?.transaction_reference
    ? String(payload.data.transaction_reference)
    : reference;
  const transferCode = payload.data?.transfer_code ? String(payload.data.transfer_code) : null;
  const paystackId = payload.data?.id !== undefined ? String(payload.data.id) : null;
  const eventKey = `${eventType}:${reference || txReference || transferCode || paystackId || Date.now()}`;

  // 1. Idempotency check in paystack_webhook_events
  const existingEvt = await supabaseAdminFetch<Array<{ id: string; processing_status: string }>>(
    `/rest/v1/paystack_webhook_events?event_key=eq.${encodeURIComponent(eventKey)}&select=id,processing_status&limit=1`
  );
  if (existingEvt.ok && existingEvt.data && existingEvt.data.length > 0) {
    return { processed: true, idempotent: true, status: "already_processed" };
  }

  await supabaseAdminFetch("/rest/v1/paystack_webhook_events", {
    method: "POST",
    body: {
      event_key: eventKey,
      event_type: eventType,
      reference,
      paystack_event_id: paystackId,
      signature_valid: true,
      processing_status: "received",
      payload: payload as unknown as Record<string, unknown>,
    },
  });

  if (eventType.startsWith("transfer.")) {
    const query = reference
      ? `/rest/v1/professional_withdrawals?reference_code=eq.${encodeURIComponent(reference)}&select=*&limit=1`
      : transferCode
        ? `/rest/v1/professional_withdrawals?paystack_transfer_code=eq.${encodeURIComponent(transferCode)}&select=*&limit=1`
        : null;

    if (!query) {
      await markWebhookStatus(eventKey, "ignored", "Missing transfer reference/code");
      return { processed: false, status: "ignored", reason: "Missing transfer reference" };
    }

    const wdrRes = await supabaseAdminFetch<any[]>(query);
    const wdr = wdrRes.ok ? wdrRes.data?.[0] : null;
    if (!wdr) {
      await markWebhookStatus(eventKey, "ignored", "Withdrawal record not found");
      return { processed: false, status: "ignored", reason: "Withdrawal record not found" };
    }

    const outcome =
      eventType === "transfer.success"
        ? "completed"
        : eventType === "transfer.reversed"
          ? "reversed"
          : "failed";

    const fin = await finalizeWalletWithdrawal({
      withdrawalId: wdr.id,
      outcome,
      reason: payload.data?.reason || `Paystack webhook ${eventType}`,
      paystackTransferCode: transferCode,
    });

    if (!fin.ok) {
      await markWebhookStatus(eventKey, "failed", fin.error || "Finalization failed");
      return { processed: false, status: "failed", reason: fin.error };
    }

    if (!fin.idempotent) {
      await notifyProPayoutEvent({
        userId: wdr.user_id,
        withdrawalId: wdr.id,
        notificationType: `withdrawal_${outcome}`,
        title:
          outcome === "completed"
            ? "Bank Payout Completed"
            : outcome === "reversed"
              ? "Bank Transfer Reversed — Balance Restored"
              : "Bank Transfer Failed — Balance Restored",
        body:
          outcome === "completed"
            ? `Your payout ${wdr.reference_code} to ${wdr.bank_name} (${wdr.account_number_masked}) has been settled.`
            : `Your payout ${wdr.reference_code} could not be completed (${outcome}). Your funds have been restored to your available wallet balance.`,
        metadata: { reference_code: wdr.reference_code, event: eventType },
      });
    }

    await markWebhookStatus(eventKey, "processed");
    return { processed: true, idempotent: fin.idempotent, status: `transfer_${outcome}` };
  }

  // Process Paystack refund.processed webhooks into financial_refunds & central ledger idempotently
  if (eventType === "refund.processed") {
    const refundAmountKobo = Math.round(Number(payload.data?.amount || 0));
    if (!txReference || refundAmountKobo <= 0) {
      await markWebhookStatus(eventKey, "ignored", "Missing transaction reference or positive refund amount");
      return { processed: false, status: "ignored", reason: "Missing refund transaction reference or amount" };
    }

    const txRes = await supabaseAdminFetch<
      Array<{ id: string; user_id: string; booking_id: string | null; reference: string; amount_kobo: number }>
    >(
      `/rest/v1/payment_transactions?reference=eq.${encodeURIComponent(txReference)}&select=id,user_id,booking_id,reference,amount_kobo&limit=1`
    );
    const tx = txRes.ok ? txRes.data?.[0] : null;
    if (!tx) {
      await markWebhookStatus(eventKey, "ignored", `Payment transaction ${txReference} not found`);
      return { processed: false, status: "ignored", reason: "Matching payment transaction not found" };
    }

    const refundReason =
      payload.data?.merchant_note ||
      payload.data?.customer_note ||
      payload.data?.reason ||
      "Paystack refund processed";
    const adj = await recordRefundAndLedgerAdjustment({
      paymentTransactionId: tx.id,
      userId: tx.user_id,
      bookingId: tx.booking_id || null,
      amountKobo: Math.min(refundAmountKobo, Number(tx.amount_kobo || refundAmountKobo)),
      reason: refundReason,
      paystackRefundId: paystackId,
      idempotencyKey: `paystack_webhook_refund:${paystackId || tx.id}:${refundAmountKobo}`,
    });

    if (!adj.ok) {
      await markWebhookStatus(eventKey, "failed", adj.error || "Refund ledger adjustment failed");
      return { processed: false, status: "failed", reason: adj.error };
    }

    await markWebhookStatus(eventKey, "processed");
    return { processed: true, idempotent: Boolean(adj.idempotent), status: "refund_processed" };
  }

  // Record other refund.* lifecycle events cleanly
  await markWebhookStatus(eventKey, "processed");
  return { processed: true, status: "logged" };
}

async function markWebhookStatus(eventKey: string, status: "processed" | "ignored" | "failed", errorMessage?: string) {
  await supabaseAdminFetch(
    `/rest/v1/paystack_webhook_events?event_key=eq.${encodeURIComponent(eventKey)}`,
    {
      method: "PATCH",
      body: {
        processing_status: status,
        error_message: errorMessage || null,
        processed_at: new Date().toISOString(),
      },
    }
  );
}

// ----------------------------------------------------------------------------
// RECONCILIATION RUNNERS (WALLET-TO-LEDGER, PAYSTACK PAYMENTS & TRANSFERS)
// ----------------------------------------------------------------------------

export async function reconcileAllProfessionalWallets(actorUserId: string) {
  const walletsRes = await supabaseAdminFetch<Array<{ id: string; professional_id: string }>>(
    "/rest/v1/professional_wallets?select=id,professional_id"
  );
  const wallets = walletsRes.ok && Array.isArray(walletsRes.data) ? walletsRes.data : [];

  const results = [];
  let matched = 0;
  let discrepancies = 0;

  for (const w of wallets) {
    const r = await reconcileProfessionalWallet(w.professional_id, actorUserId);
    results.push(r);
    if (r.status === "matched") matched++;
    else discrepancies++;
  }

  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.wallets_batch_reconciled",
    entityType: "professional_wallet",
    entityId: "batch",
    newValues: { total: wallets.length, matched, discrepancies },
  });

  return { ok: true, total: wallets.length, matched, discrepancies, results };
}

export async function reconcileTransferWithPaystack(
  actorUserId: string,
  withdrawalId: string
): Promise<{ ok: boolean; status: string; discrepancyKobo: number; message: string }> {
  const wdrRes = await supabaseAdminFetch<any[]>(
    `/rest/v1/professional_withdrawals?id=eq.${encodeURIComponent(withdrawalId)}&select=*&limit=1`
  );
  const wdr = wdrRes.ok ? wdrRes.data?.[0] : null;
  if (!wdr) {
    return { ok: false, status: "discrepancy", discrepancyKobo: 0, message: "Withdrawal not found." };
  }

  const verify = await paystackTransfersService.verifyTransfer(wdr.reference_code);
  const expectedKobo = Number(wdr.net_payout_kobo || wdr.amount_kobo);
  const actualKobo = verify.ok ? Number(verify.amountKobo || 0) : 0;
  const discrepancyKobo = verify.ok ? Math.abs(expectedKobo - actualKobo) : expectedKobo;
  const status = verify.ok && discrepancyKobo === 0 ? "matched" : "discrepancy";

  await supabaseAdminFetch("/rest/v1/financial_reconciliation_records", {
    method: "POST",
    body: {
      reconciliation_type: "paystack_transfer",
      scope_entity_id: wdr.id,
      reference: wdr.reference_code,
      expected_amount_kobo: expectedKobo,
      actual_amount_kobo: actualKobo,
      discrepancy_kobo: discrepancyKobo,
      status,
      notes: verify.ok
        ? `Paystack transfer status: ${verify.status}`
        : verify.error || "Transfer verification failed",
      details: verify.raw || {},
      performed_by: actorUserId,
    },
  });

  return {
    ok: verify.ok,
    status,
    discrepancyKobo,
    message: verify.ok
      ? `Paystack transfer ${wdr.reference_code} status: ${verify.status} (${status}).`
      : verify.error || "Unable to verify transfer with Paystack.",
  };
}
