"use client";

import React, { useState } from "react";
import type { WithdrawalPolicyConfig } from "@/lib/finance/bank-accounts-service";

interface PayoutsReconciliationClientProps {
  initialSnapshot: {
    withdrawals: any[];
    wallets: any[];
    reconciliations: any[];
    webhookEvents: any[];
    policy: WithdrawalPolicyConfig;
    paystackBalance: {
      ok: boolean;
      mode: "test" | "live" | "missing";
      balances: Array<{ currency: string; balance_kobo: number }>;
      error?: string;
    };
  };
  capabilities: {
    canApprove: boolean;
    canExecuteTransfer: boolean;
    canEditPolicy: boolean;
  };
}

function fmtNaira(kobo: number | string | null | undefined): string {
  const n = Number(kobo || 0) / 100;
  return `₦${n.toLocaleString("en-NG", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return iso;
  }
}

export function PayoutsReconciliationClient({
  initialSnapshot,
  capabilities,
}: PayoutsReconciliationClientProps) {
  const [data, setData] = useState(initialSnapshot);
  const [tab, setTab] = useState<"queue" | "wallets" | "reconciliation" | "policy">("queue");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [policyForm, setPolicyForm] = useState({
    withdrawals_enabled: initialSnapshot.policy.withdrawals_enabled,
    min_withdrawal_naira: String(initialSnapshot.policy.min_withdrawal_kobo / 100),
    max_withdrawal_naira: String(initialSnapshot.policy.max_withdrawal_kobo / 100),
    daily_limit_naira: String(initialSnapshot.policy.daily_limit_kobo / 100),
    flat_fee_naira: String(initialSnapshot.policy.flat_fee_kobo / 100),
    cooldown_minutes: String(initialSnapshot.policy.cooldown_minutes),
    require_admin_approval: initialSnapshot.policy.require_admin_approval,
    allow_live_paystack_transfers: initialSnapshot.policy.allow_live_paystack_transfers,
  });

  async function refresh() {
    const res = await fetch("/api/admin/finance/payouts", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      setData(json);
    }
  }

  async function runAction(payload: Record<string, unknown>) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/finance/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setBanner({ type: "error", text: json.error || json.message || "Payout action failed." });
        return;
      }
      setBanner({ type: "success", text: json.message || "Action completed cleanly." });
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const ngnBalance = data.paystackBalance.balances.find((b) => b.currency === "NGN");
  const pendingCount = data.withdrawals.filter((w) => w.status === "pending" || w.status === "approved").length;
  const totalWalletLiability = data.wallets.reduce(
    (acc, w) =>
      acc +
      Number(w.pending_balance_kobo || 0) +
      Number(w.available_balance_kobo || 0) +
      Number(w.reserved_withdrawal_kobo || 0),
    0
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#E8590C]">
            💸 Dual-Control Payouts &amp; Reconciliation
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
            Payouts, Wallets &amp; Reconciliation
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Approve professional withdrawal requests, execute Paystack transfers under dual-control permissions, and reconcile wallets against the central ledger.
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => runAction({ action: "reconcile_all_wallets" })}
          className="px-4 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50"
        >
          🔄 Reconcile All Wallets
        </button>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500">Paystack Balance ({data.paystackBalance.mode.toUpperCase()})</div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">
            {data.paystackBalance.ok ? fmtNaira(ngnBalance?.balance_kobo || 0) : "Unavailable"}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Live Transfers: {data.policy.allow_live_paystack_transfers ? "ENABLED" : "SAFETY LOCKED"}
          </div>
        </div>
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500">Total Pro Wallet Liability</div>
          <div className="text-xl font-extrabold text-[#E8590C] mt-1">{fmtNaira(totalWalletLiability)}</div>
          <div className="text-[11px] text-slate-400 mt-1">{data.wallets.length} active wallet(s)</div>
        </div>
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500">Pending / Approved Queue</div>
          <div className="text-xl font-extrabold text-amber-600 mt-1">{pendingCount}</div>
          <div className="text-[11px] text-slate-400 mt-1">Awaiting approval or transfer</div>
        </div>
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500">Dual-Control Role Rights</div>
          <div className="text-xs font-bold text-slate-800 dark:text-slate-100 mt-1.5 space-y-0.5">
            <div>Approve: {capabilities.canApprove ? "✓ Permitted" : "✕ Denied"}</div>
            <div>Execute Transfer: {capabilities.canExecuteTransfer ? "✓ Permitted" : "✕ Denied"}</div>
          </div>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-xl border p-4 text-sm flex items-start justify-between gap-3 ${
            banner.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
              : "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200"
          }`}
        >
          <span className="font-semibold">{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-xs font-bold">
            ✕
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-200 dark:border-[#343B44]">
        {(
          [
            ["queue", `Withdrawal Queue (${data.withdrawals.length})`],
            ["wallets", `Professional Wallets (${data.wallets.length})`],
            ["reconciliation", `Reconciliation & Webhooks (${data.reconciliations.length})`],
            ["policy", "Withdrawal Policy"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
              tab === id
                ? "bg-[#E8590C] text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: WITHDRAWAL QUEUE */}
      {tab === "queue" && (
        <div className="space-y-3">
          {data.withdrawals.length === 0 ? (
            <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-10 text-center text-sm text-slate-500">
              No professional withdrawal requests submitted yet.
            </div>
          ) : (
            data.withdrawals.map((w) => (
              <div
                key={w.id}
                className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-sm text-slate-900 dark:text-white">
                      {w.professional_name}
                    </span>
                    <span className="font-mono text-xs text-slate-500">{w.reference_code}</span>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-slate-100 dark:bg-slate-800">
                      {w.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    {w.bank_name} • {w.account_name} ({w.account_number_masked})
                    {w.transfer_recipient_code ? ` • ${w.transfer_recipient_code}` : ""}
                  </div>
                  <div className="text-xs font-bold">
                    Amount: {fmtNaira(w.amount_kobo)} • Fee: {fmtNaira(w.fee_kobo)} • Net Payout:{" "}
                    <span className="text-emerald-600">{fmtNaira(w.net_payout_kobo || w.amount_kobo)}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Requested: {fmtDate(w.created_at)}
                    {w.paystack_transfer_code ? ` • Transfer: ${w.paystack_transfer_code}` : ""}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {capabilities.canApprove && w.status === "pending" && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => runAction({ action: "approve_withdrawal", withdrawalId: w.id })}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const reason = window.prompt("Rejection reason (funds will be restored to wallet):");
                          if (reason) runAction({ action: "reject_withdrawal", withdrawalId: w.id, reason });
                        }}
                        className="px-3 py-1.5 rounded-xl border border-red-400 text-red-600 text-xs font-bold cursor-pointer"
                      >
                        Reject
                      </button>
                    </>
                  )}

                  {capabilities.canExecuteTransfer && w.status === "approved" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runAction({ action: "execute_transfer", withdrawalId: w.id })}
                      className="px-3.5 py-1.5 rounded-xl bg-[#E8590C] text-white text-xs font-bold cursor-pointer"
                    >
                      Execute Paystack Transfer
                    </button>
                  )}

                  {capabilities.canExecuteTransfer && w.status === "processing" && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => runAction({ action: "reconcile_transfer", withdrawalId: w.id })}
                        className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                      >
                        Verify Transfer
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction({
                            action: "finalize_withdrawal",
                            withdrawalId: w.id,
                            outcome: "completed",
                            reason: "Confirmed settled",
                          })
                        }
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                      >
                        Mark Completed
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          runAction({
                            action: "finalize_withdrawal",
                            withdrawalId: w.id,
                            outcome: "failed",
                            reason: "Transfer failed — restoring balance",
                          })
                        }
                        className="px-3 py-1.5 rounded-xl border border-red-400 text-red-600 text-xs font-bold cursor-pointer"
                      >
                        Mark Failed
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: PROFESSIONAL WALLETS */}
      {tab === "wallets" && (
        <div className="space-y-3">
          {data.wallets.map((w) => (
            <div
              key={w.id}
              className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-sm">{w.professional_name}</span>
                  <span className="text-xs text-slate-400">{w.primary_city}</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold uppercase bg-emerald-500/15 text-emerald-700">
                    {w.status}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                      Number(w.reconciliation_discrepancy_kobo || 0) === 0
                        ? "bg-emerald-500/10 text-emerald-700"
                        : "bg-red-500/15 text-red-700"
                    }`}
                  >
                    Discrepancy: {fmtNaira(w.reconciliation_discrepancy_kobo)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <span>Available: <strong className="text-emerald-600">{fmtNaira(w.available_balance_kobo)}</strong></span>
                  <span>Pending: <strong className="text-[#E8590C]">{fmtNaira(w.pending_balance_kobo)}</strong></span>
                  <span>Reserved: <strong>{fmtNaira(w.reserved_withdrawal_kobo)}</strong></span>
                  <span>Withdrawn: <strong>{fmtNaira(w.total_withdrawn_kobo)}</strong></span>
                </div>
                <div className="text-[11px] text-slate-400">
                  Last reconciled: {fmtDate(w.last_reconciled_at)}
                </div>
              </div>

              {capabilities.canApprove && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction({
                      action: "set_wallet_status",
                      walletId: w.id,
                      status: w.status === "active" ? "frozen" : "active",
                      reason: w.status === "active" ? "Admin risk review hold" : "Restored to active",
                    })
                  }
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold shrink-0 cursor-pointer"
                >
                  {w.status === "active" ? "Freeze Wallet" : "Unfreeze Wallet"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: RECONCILIATION & WEBHOOK LOGS */}
      {tab === "reconciliation" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 space-y-3">
            <h2 className="text-sm font-extrabold">Reconciliation Records ({data.reconciliations.length})</h2>
            {data.reconciliations.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Click &ldquo;Reconcile All Wallets&rdquo; to run a ledger reconciliation audit.</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {data.reconciliations.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs flex justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold">{r.reconciliation_type} • {r.reference}</div>
                      <div className="text-slate-500">{fmtDate(r.created_at)}</div>
                    </div>
                    <div className="text-right">
                      <span className={`font-extrabold uppercase ${r.status === "matched" ? "text-emerald-600" : "text-red-600"}`}>
                        {r.status}
                      </span>
                      <div className="text-[11px] text-slate-400">Diff: {fmtNaira(r.discrepancy_kobo)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 space-y-3">
            <h2 className="text-sm font-extrabold">Paystack Transfer &amp; Refund Webhooks ({data.webhookEvents.length})</h2>
            {data.webhookEvents.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No transfer or refund webhook events received yet.</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {data.webhookEvents.map((ev) => (
                  <div key={ev.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs flex justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold">{ev.event_type}</div>
                      <div className="text-slate-500">{ev.reference || ev.event_key}</div>
                    </div>
                    <div className="text-right">
                      <span className="font-bold uppercase text-emerald-600">{ev.processing_status}</span>
                      <div className="text-[11px] text-slate-400">{fmtDate(ev.created_at)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: CONFIGURABLE WITHDRAWAL POLICY (SUPER ADMIN ONLY) */}
      {tab === "policy" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runAction({ action: "update_withdrawal_policy", ...policyForm });
          }}
          className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-4 max-w-2xl"
        >
          <h2 className="text-sm font-extrabold uppercase tracking-wider">
            Configurable Withdrawal Limits, Fees &amp; Safety Guard
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-bold mb-1">Minimum Withdrawal (₦)</label>
              <input type="number" min={100} disabled={!capabilities.canEditPolicy} value={policyForm.min_withdrawal_naira} onChange={(e) => setPolicyForm({ ...policyForm, min_withdrawal_naira: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2" />
            </div>
            <div>
              <label className="block font-bold mb-1">Maximum Single Withdrawal (₦)</label>
              <input type="number" min={1000} disabled={!capabilities.canEditPolicy} value={policyForm.max_withdrawal_naira} onChange={(e) => setPolicyForm({ ...policyForm, max_withdrawal_naira: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2" />
            </div>
            <div>
              <label className="block font-bold mb-1">24h Daily Withdrawal Limit (₦)</label>
              <input type="number" min={1000} disabled={!capabilities.canEditPolicy} value={policyForm.daily_limit_naira} onChange={(e) => setPolicyForm({ ...policyForm, daily_limit_naira: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2" />
            </div>
            <div>
              <label className="block font-bold mb-1">Flat Transfer Fee (₦)</label>
              <input type="number" min={0} disabled={!capabilities.canEditPolicy} value={policyForm.flat_fee_naira} onChange={(e) => setPolicyForm({ ...policyForm, flat_fee_naira: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2" />
            </div>
            <div>
              <label className="block font-bold mb-1">Request Cooldown (Minutes)</label>
              <input type="number" min={0} disabled={!capabilities.canEditPolicy} value={policyForm.cooldown_minutes} onChange={(e) => setPolicyForm({ ...policyForm, cooldown_minutes: e.target.value })} className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2" />
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" disabled={!capabilities.canEditPolicy} checked={policyForm.withdrawals_enabled} onChange={(e) => setPolicyForm({ ...policyForm, withdrawals_enabled: e.target.checked })} className="accent-[#E8590C]" />
              <span className="font-semibold">Allow professionals to submit new withdrawal requests</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" disabled={!capabilities.canEditPolicy} checked={policyForm.require_admin_approval} onChange={(e) => setPolicyForm({ ...policyForm, require_admin_approval: e.target.checked })} className="accent-[#E8590C]" />
              <span className="font-semibold">Require administrator approval before transfer execution (Dual Control)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" disabled={!capabilities.canEditPolicy} checked={policyForm.allow_live_paystack_transfers} onChange={(e) => setPolicyForm({ ...policyForm, allow_live_paystack_transfers: e.target.checked })} className="accent-[#E8590C]" />
              <span className="font-semibold text-amber-700 dark:text-amber-300">Allow LIVE Paystack bank transfers (also requires PAYSTACK_LIVE_TRANSFERS_ENABLED=true &amp; live Paystack compliance)</span>
            </label>
          </div>

          {capabilities.canEditPolicy && (
            <button type="submit" disabled={busy} className="px-5 py-2.5 rounded-xl bg-[#E8590C] text-white text-xs font-bold cursor-pointer disabled:opacity-50">
              Save Withdrawal Policy
            </button>
          )}
        </form>
      )}
    </div>
  );
}
