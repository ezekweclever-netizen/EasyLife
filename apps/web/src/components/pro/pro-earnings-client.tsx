"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ProEarningsSummary } from "@/lib/supabase/pro";
import { requestProWithdrawalAction } from "@/app/actions/pro";
import { SelectableWithOther } from "@/components/ui/selectable-with-other";

interface ProEarningsClientProps {
  professionalId: string;
  businessName: string;
  earnings: ProEarningsSummary;
  initialTab?: "transactions" | "withdrawals";
}

const NIGERIAN_BANKS = [
  "Access Bank",
  "First Bank of Nigeria",
  "Guaranty Trust Bank (GTBank)",
  "United Bank for Africa (UBA)",
  "Zenith Bank",
  "Fidelity Bank",
  "First City Monument Bank (FCMB)",
  "Kuda Bank",
  "OPay",
  "PalmPay",
  "Moniepoint MFB",
  "Sterling Bank",
  "Union Bank",
  "Wema Bank",
];

function formatNaira(kobo: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format((kobo || 0) / 100);
}

export function ProEarningsClient({
  professionalId,
  businessName,
  earnings,
  initialTab = "transactions",
}: ProEarningsClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"transactions" | "withdrawals">(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [amountNaira, setAmountNaira] = useState(
    earnings.wallet_balance_kobo >= 100000 ? String(Math.floor(earnings.wallet_balance_kobo / 100)) : ""
  );
  const [bankName, setBankName] = useState("Access Bank");
  const [accountName, setAccountName] = useState(businessName);
  const [accountNumber, setAccountNumber] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, setIsPending] = useState(false);

  const availableNaira = Math.floor(earnings.wallet_balance_kobo / 100);
  const canWithdraw = availableNaira >= 1000;

  const handleSubmitWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsPending(true);

    try {
      const res = await requestProWithdrawalAction({
        professionalId,
        amountNaira: Number(amountNaira),
        bankName,
        accountName,
        accountNumber,
      });

      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setShowWithdrawModal(false);
        setAccountNumber("");
        setActiveTab("withdrawals");
        router.refresh();
      }
    } catch {
      setFeedback({ ok: false, text: "Network error submitting withdrawal." });
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
          Earnings
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Track your income, pending payments, and payouts.
        </p>
      </div>

      {/* Hero Available Balance Card */}
      <section className="rounded-3xl bg-[#1F2328] text-white p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-xs font-semibold text-slate-300 block">
              Available Balance
            </span>
            <p className="text-3xl sm:text-4xl font-black tracking-tight mt-1">
              {formatNaira(earnings.wallet_balance_kobo)}
            </p>
            <span className="text-[11px] text-slate-400 mt-1 block">
              From {earnings.completed_jobs_count} completed job{earnings.completed_jobs_count === 1 ? "" : "s"}
            </span>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-white/10 text-slate-200 shrink-0">
            NGN
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setFeedback(null);
            setShowWithdrawModal(true);
          }}
          disabled={!canWithdraw}
          className="w-full min-h-[48px] rounded-2xl bg-[#E8590C] hover:bg-[#C84A06] disabled:bg-white/15 disabled:text-slate-400 text-white text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          {canWithdraw ? "Withdraw to Bank Account" : "Minimum ₦1,000 needed to withdraw"}
        </button>
      </section>

      {/* Total Earnings & Pending Payments */}
      <section className="grid grid-cols-2 gap-3.5">
        <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
            Total Earnings
          </span>
          <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white truncate">
            {formatNaira(earnings.total_earned_kobo)}
          </p>
          <span className="text-[11px] text-slate-400 block">Net after 10% fee</span>
        </div>

        <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
            Pending Payments
          </span>
          <p className="text-xl sm:text-2xl font-black text-[#E8590C] truncate">
            {formatNaira(earnings.in_escrow_kobo)}
          </p>
          <span className="text-[11px] text-slate-400 block">Protected in escrow</span>
        </div>
      </section>

      {feedback && !showWithdrawModal && (
        <div
          role={feedback.ok ? "status" : "alert"}
          className={`p-3.5 rounded-2xl text-xs sm:text-sm font-semibold border ${
            feedback.ok
              ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
              : "bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Segmented History Tabs */}
      <div
        role="tablist"
        aria-label="Earnings Sections"
        className="grid grid-cols-2 gap-1.5 p-1 bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "transactions"}
          onClick={() => {
            setActiveTab("transactions");
            router.replace("/pro/earnings?tab=transactions", { scroll: false });
          }}
          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
            activeTab === "transactions"
              ? "bg-[#E8590C] text-white shadow-xs"
              : "text-slate-600 dark:text-slate-300"
          }`}
        >
          Transactions ({earnings.transactions.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "withdrawals"}
          onClick={() => {
            setActiveTab("withdrawals");
            router.replace("/pro/earnings?tab=withdrawals", { scroll: false });
          }}
          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
            activeTab === "withdrawals"
              ? "bg-[#E8590C] text-white shadow-xs"
              : "text-slate-600 dark:text-slate-300"
          }`}
        >
          Withdrawals ({earnings.withdrawals.length})
        </button>
      </div>

      {/* Tab Content: Mobile-First Cards (No Horizontal Tables) */}
      {activeTab === "transactions" ? (
        earnings.transactions.length === 0 ? (
          <div className="p-8 text-center rounded-3xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] space-y-1.5">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              No transactions yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
              Completed jobs and pending escrow payments will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {earnings.transactions.map((tx) => (
              <div
                key={tx.id}
                className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 shadow-2xs space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {tx.title}
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {tx.booking_reference} • {new Date(tx.date).toLocaleDateString("en-NG")}
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      tx.status === "paid_to_wallet"
                        ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                        : tx.status === "in_escrow"
                        ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
                        : "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                    }`}
                  >
                    {tx.status === "paid_to_wallet"
                      ? "Completed"
                      : tx.status === "in_escrow"
                      ? "Pending"
                      : "Awaiting Sign-off"}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Gross {formatNaira(tx.gross_kobo)} • Fee -{formatNaira(tx.platform_fee_kobo)}
                  </span>
                  <span className="text-sm font-extrabold text-[#E8590C]">
                    +{formatNaira(tx.net_kobo)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )
      ) : earnings.withdrawals.length === 0 ? (
        <div className="p-8 text-center rounded-3xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] space-y-1.5">
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            No withdrawals yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
            Your Nigerian bank transfer requests and payout history will be tracked here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {earnings.withdrawals.map((w) => (
            <div
              key={w.id}
              className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 shadow-2xs space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {w.bank_name} ({w.account_number_masked})
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {w.account_name} • {w.reference_code}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                    w.status === "completed"
                      ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                      : w.status === "rejected"
                      ? "bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300"
                      : "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                  }`}
                >
                  {w.status}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-slate-500 dark:text-slate-400">
                  {new Date(w.created_at).toLocaleDateString("en-NG", { dateStyle: "medium" })}
                </span>
                <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {formatNaira(w.amount_kobo)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Mobile-Fitted Withdrawal Modal */}
      {showWithdrawModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#1F2328] rounded-t-3xl sm:rounded-3xl max-w-md w-full max-h-[90dvh] overflow-y-auto border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Request Bank Withdrawal
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Available: {formatNaira(earnings.wallet_balance_kobo)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWithdrawModal(false)}
                aria-label="Close"
                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {feedback && (
              <div
                role="alert"
                className={`p-3 rounded-xl text-xs font-semibold border ${
                  feedback.ok
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-red-50 border-red-200 text-red-800"
                }`}
              >
                {feedback.text}
              </div>
            )}

            <form onSubmit={handleSubmitWithdrawal} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Amount (₦ NGN)
                </label>
                <input
                  type="number"
                  required
                  min={1000}
                  max={availableNaira}
                  step={100}
                  value={amountNaira}
                  onChange={(e) => setAmountNaira(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Bank Name
                </label>
                <SelectableWithOther
                  options={NIGERIAN_BANKS}
                  value={bankName}
                  onChange={setBankName}
                  otherLabel="Other (Enter bank name)"
                  customPlaceholder="Enter Nigerian bank or MFB name"
                  required
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Account Holder Name
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  10-Digit Account Number (NUBAN)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  minLength={10}
                  maxLength={12}
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))}
                  placeholder="0123456789"
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm font-mono text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWithdrawModal(false)}
                  className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="min-h-[44px] rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {isPending ? "Submitting..." : "Submit"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
