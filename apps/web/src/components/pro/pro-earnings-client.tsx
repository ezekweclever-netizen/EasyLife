"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ProEarningsSummary } from "@/lib/supabase/pro";
import type {
  ProfessionalBankAccountRecord,
  WithdrawalPolicyConfig,
} from "@/lib/finance/bank-accounts-service";

interface PaystackBankOption {
  name: string;
  code: string;
}

interface ProEarningsClientProps {
  professionalId: string;
  businessName: string;
  earnings: ProEarningsSummary;
  initialBankAccounts: ProfessionalBankAccountRecord[];
  withdrawalPolicy: WithdrawalPolicyConfig;
  initialTab?: "ledger" | "transactions" | "withdrawals" | "banks";
}

function formatNaira(kobo: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 2,
  }).format((kobo || 0) / 100);
}

export function ProEarningsClient({
  earnings,
  initialBankAccounts,
  withdrawalPolicy,
  initialTab = "ledger",
}: ProEarningsClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"ledger" | "transactions" | "withdrawals" | "banks">(
    initialTab
  );
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>("all");
  const [bankAccounts, setBankAccounts] = useState<ProfessionalBankAccountRecord[]>(
    initialBankAccounts
  );

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Bank addition / Paystack NUBAN resolution state
  const [showAddBankModal, setShowAddBankModal] = useState(false);
  const [nigerianBanks, setNigerianBanks] = useState<PaystackBankOption[]>([]);
  const [loadingBanks, setLoadingBanks] = useState(false);
  const [bankSearch, setBankSearch] = useState("");
  const [selectedBankCode, setSelectedBankCode] = useState("");
  const [nubanInput, setNubanInput] = useState("");
  const [resolvedName, setResolvedName] = useState<string | null>(null);
  const [resolvingNuban, setResolvingNuban] = useState(false);
  const [savingBank, setSavingBank] = useState(false);

  // Verified withdrawal modal state
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const defaultBankId =
    bankAccounts.find((b) => b.is_default)?.id || bankAccounts[0]?.id || "";
  const [selectedBankAccountId, setSelectedBankAccountId] = useState(defaultBankId);

  const minNaira = Math.ceil(withdrawalPolicy.min_withdrawal_kobo / 100);
  const maxNaira = Math.floor(withdrawalPolicy.max_withdrawal_kobo / 100);
  const feeKobo = withdrawalPolicy.flat_fee_kobo;
  const availableNaira = Math.floor(earnings.wallet_balance_kobo / 100);

  const [amountNaira, setAmountNaira] = useState(
    availableNaira >= minNaira ? String(Math.min(availableNaira, maxNaira)) : ""
  );
  const [withdrawalNotes, setWithdrawalNotes] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, setIsPending] = useState(false);

  useEffect(() => {
    if (!selectedBankAccountId && bankAccounts.length > 0) {
      setSelectedBankAccountId(bankAccounts.find((b) => b.is_default)?.id || bankAccounts[0]!.id);
    }
  }, [bankAccounts, selectedBankAccountId]);

  const canWithdraw =
    withdrawalPolicy.withdrawals_enabled && availableNaira >= minNaira;

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return nigerianBanks;
    return nigerianBanks.filter(
      (b) => b.name.toLowerCase().includes(q) || b.code.includes(q)
    );
  }, [nigerianBanks, bankSearch]);

  const selectedBankMeta = useMemo(
    () => nigerianBanks.find((b) => b.code === selectedBankCode) || null,
    [nigerianBanks, selectedBankCode]
  );

  async function openAddBankModal() {
    setFeedback(null);
    setResolvedName(null);
    setNubanInput("");
    setBankSearch("");
    setShowAddBankModal(true);

    if (nigerianBanks.length === 0) {
      setLoadingBanks(true);
      try {
        const res = await fetch("/api/pro/banks", { cache: "no-store" });
        const json = await res.json();
        if (res.ok && Array.isArray(json.banks)) {
          setNigerianBanks(json.banks);
          if (json.banks[0]?.code) setSelectedBankCode(json.banks[0].code);
        } else {
          setFeedback({ ok: false, text: json.error || "Unable to fetch Nigerian bank list." });
        }
      } finally {
        setLoadingBanks(false);
      }
    }
  }

  async function handleResolveNuban() {
    setFeedback(null);
    setResolvedName(null);
    if (!selectedBankCode || nubanInput.length !== 10) {
      setFeedback({ ok: false, text: "Select a bank and enter a 10-digit Nigerian NUBAN account number." });
      return;
    }
    setResolvingNuban(true);
    try {
      const res = await fetch("/api/pro/bank-accounts/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankCode: selectedBankCode, accountNumber: nubanInput }),
      });
      const json = await res.json();
      if (!res.ok || !json.accountName) {
        setFeedback({ ok: false, text: json.error || "Could not verify bank account with Paystack." });
        return;
      }
      setResolvedName(json.accountName);
    } finally {
      setResolvingNuban(false);
    }
  }

  async function handleSaveVerifiedBank(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBankCode || nubanInput.length !== 10) return;
    setSavingBank(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/pro/bank-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bankCode: selectedBankCode,
          bankName: selectedBankMeta?.name || "Nigerian Bank",
          accountNumber: nubanInput,
          makeDefault: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.bankAccount) {
        setFeedback({ ok: false, text: json.error || "Failed to save verified bank account." });
        return;
      }
      const nextList = [
        json.bankAccount as ProfessionalBankAccountRecord,
        ...bankAccounts.map((b) => ({ ...b, is_default: false })),
      ];
      setBankAccounts(nextList);
      setSelectedBankAccountId(json.bankAccount.id);
      setShowAddBankModal(false);
      setFeedback({
        ok: true,
        text: `Verified & saved ${json.bankAccount.bank_name} (${json.bankAccount.account_number_masked}) — ${json.bankAccount.account_name}.`,
      });
      router.refresh();
    } finally {
      setSavingBank(false);
    }
  }

  async function handleBankAction(id: string, action: "set_default" | "remove") {
    setFeedback(null);
    const res = await fetch(`/api/pro/bank-accounts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const json = await res.json();
    setFeedback({ ok: res.ok, text: json.message || json.error || "Updated bank account." });
    if (res.ok) {
      if (action === "set_default") {
        setBankAccounts((prev) => prev.map((b) => ({ ...b, is_default: b.id === id })));
      } else {
        setBankAccounts((prev) => prev.filter((b) => b.id !== id));
      }
      router.refresh();
    }
  }

  async function handleSubmitWithdrawal(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBankAccountId) {
      setFeedback({ ok: false, text: "Please select a verified Nigerian bank account first." });
      return;
    }
    setFeedback(null);
    setIsPending(true);
    try {
      const res = await fetch("/api/pro/withdrawals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bankAccountId: selectedBankAccountId,
          amountNaira: Number(amountNaira),
          notes: withdrawalNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      setFeedback({ ok: res.ok, text: json.message || json.error || "Withdrawal processed." });
      if (res.ok) {
        setShowWithdrawModal(false);
        setWithdrawalNotes("");
        setActiveTab("withdrawals");
        router.refresh();
      }
    } catch {
      setFeedback({ ok: false, text: "Network error submitting withdrawal." });
    } finally {
      setIsPending(false);
    }
  }

  const parsedAmountKobo = Math.round((Number(amountNaira) || 0) * 100);
  const netPayoutKobo = Math.max(0, parsedAmountKobo - feeKobo);

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Wallet &amp; Earnings
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Track available funds, pending job earnings, verified Nigerian bank accounts, and payouts.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddBankModal}
          className="px-3 py-2 rounded-xl border border-[#E8590C]/40 bg-[#E8590C]/10 text-[#E8590C] text-xs font-bold shrink-0 cursor-pointer hover:bg-[#E8590C]/20 transition"
        >
          + Bank Account
        </button>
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
              {bankAccounts.length > 0
                ? ` • ${bankAccounts.length} verified bank account${bankAccounts.length === 1 ? "" : "s"}`
                : " • Add a verified Nigerian bank account to withdraw"}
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
            if (bankAccounts.length === 0) {
              openAddBankModal();
            } else {
              setShowWithdrawModal(true);
            }
          }}
          disabled={!canWithdraw}
          className="w-full min-h-[48px] rounded-2xl bg-[#E8590C] hover:bg-[#C84A06] disabled:bg-white/15 disabled:text-slate-400 text-white text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          {!withdrawalPolicy.withdrawals_enabled
            ? "Withdrawals Temporarily Paused"
            : canWithdraw
              ? bankAccounts.length === 0
                ? "Add Verified Bank Account to Withdraw"
                : "Withdraw to Verified Bank Account"
              : `Minimum ₦${minNaira.toLocaleString("en-NG")} needed to withdraw`}
        </button>
      </section>

      {/* Total Lifetime Earnings, Pending Earnings, Total Withdrawn & Commissions */}
      <section className="grid grid-cols-2 gap-3.5">
        <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
            Lifetime Earnings
          </span>
          <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white truncate">
            {formatNaira(earnings.total_earned_kobo)}
          </p>
          <span className="text-[11px] text-slate-400 block">Released net earnings</span>
        </div>

        <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
            Pending Earnings
          </span>
          <p className="text-xl sm:text-2xl font-black text-[#E8590C] truncate">
            {formatNaira(earnings.in_escrow_kobo)}
          </p>
          <span className="text-[11px] text-slate-400 block">Releases on confirmed completion</span>
        </div>

        <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
            Total Withdrawn
          </span>
          <p className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 truncate">
            {formatNaira(earnings.withdrawn_kobo)}
          </p>
          <span className="text-[11px] text-slate-400 block">
            {earnings.pending_withdrawals_kobo > 0
              ? `Reserved: ${formatNaira(earnings.pending_withdrawals_kobo)}`
              : "Completed bank payouts"}
          </span>
        </div>

        <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
            Commissions Deducted
          </span>
          <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white truncate">
            {formatNaira(earnings.total_platform_fees_kobo)}
          </p>
          <span className="text-[11px] text-slate-400 block">EasyLife platform fees</span>
        </div>
      </section>

      {feedback && !showWithdrawModal && !showAddBankModal && (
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
        aria-label="Wallet Sections"
        className="grid grid-cols-4 gap-1 p-1 bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B]"
      >
        {(
          [
            ["ledger", `Ledger (${earnings.ledger_entries?.length || 0})`],
            ["transactions", `Bookings (${earnings.transactions.length})`],
            ["withdrawals", `Payouts (${earnings.withdrawals.length})`],
            ["banks", `Banks (${bankAccounts.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            onClick={() => {
              setActiveTab(id);
              router.replace(`/pro/earnings?tab=${id}`, { scroll: false });
            }}
            className={`min-h-[40px] px-1.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-colors cursor-pointer ${
              activeTab === id
                ? "bg-[#E8590C] text-white shadow-xs"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB: WALLET LEDGER */}
      {activeTab === "ledger" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "All Activity"],
                ["pro_earnings_released", "Earnings Released"],
                ["pro_earnings_pending", "Pending Credits"],
                ["commission_earned", "Commissions"],
                ["withdrawal_reserved", "Withdrawals"],
                ["pro_earnings_clawback", "Refund Adj."],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setLedgerTypeFilter(val)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                  ledgerTypeFilter === val
                    ? "bg-[#1F2328] text-white border-[#1F2328] dark:bg-[#E8590C] dark:border-[#E8590C]"
                    : "bg-white dark:bg-[#1F2328] text-slate-600 dark:text-slate-300 border-[#E6E0D8] dark:border-[#2E343B]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {(earnings.ledger_entries || []).filter(
            (e) => ledgerTypeFilter === "all" || e.entry_type === ledgerTypeFilter
          ).length === 0 ? (
            <div className="p-8 text-center rounded-3xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] space-y-1.5">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                No wallet ledger entries yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                Verified booking payments, released earnings, commissions, and withdrawals will appear here automatically.
              </p>
            </div>
          ) : (
            (earnings.ledger_entries || [])
              .filter((e) => ledgerTypeFilter === "all" || e.entry_type === ledgerTypeFilter)
              .map((entry) => (
                <div
                  key={entry.id}
                  className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 shadow-2xs space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        {entry.description}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                        {entry.entry_code} • Ref: {entry.transaction_reference}
                      </div>
                    </div>
                    <span
                      className={`text-sm font-black shrink-0 ${
                        entry.direction === "credit"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-[#E8590C]"
                      }`}
                    >
                      {entry.direction === "credit" ? "+" : "-"}
                      {formatNaira(entry.amount_kobo)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                    <span className="capitalize">
                      {entry.entry_type.replace(/_/g, " ")} • {entry.status}
                    </span>
                    <span>
                      {new Date(entry.created_at).toLocaleString("en-NG", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </span>
                  </div>
                </div>
              ))
          )}
        </div>
      )}

      {/* TAB: BOOKING EARNINGS */}
      {activeTab === "transactions" &&
        (earnings.transactions.length === 0 ? (
          <div className="p-8 text-center rounded-3xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] space-y-1.5">
            <p className="text-sm font-bold text-slate-900 dark:text-white">No paid bookings yet</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
              Verified paid bookings and commission splits will appear here automatically.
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
                      ? "Released"
                      : tx.status === "in_escrow"
                        ? "Pending"
                        : "Awaiting Sign-off"}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Gross {formatNaira(tx.gross_kobo)} • Commission -{formatNaira(tx.platform_fee_kobo)}
                  </span>
                  <span className="text-sm font-extrabold text-[#E8590C]">
                    +{formatNaira(tx.net_kobo)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ))}

      {/* TAB: WITHDRAWALS */}
      {activeTab === "withdrawals" &&
        (earnings.withdrawals.length === 0 ? (
          <div className="p-8 text-center rounded-3xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] space-y-1.5">
            <p className="text-sm font-bold text-slate-900 dark:text-white">No withdrawals yet</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
              Your Paystack Nigerian bank withdrawal requests and payout statuses will appear here.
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
                        : w.status === "rejected" || w.status === "failed" || w.status === "reversed"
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
        ))}

      {/* TAB: VERIFIED NIGERIAN BANK ACCOUNTS */}
      {activeTab === "banks" && (
        <div className="space-y-3">
          {bankAccounts.length === 0 ? (
            <div className="p-8 text-center rounded-3xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] space-y-3">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                No verified Nigerian bank account saved yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                Add and verify your 10-digit NUBAN bank account via Paystack to receive fast payouts.
              </p>
              <button
                type="button"
                onClick={openAddBankModal}
                className="px-4 py-2.5 rounded-xl bg-[#E8590C] text-white text-xs font-bold cursor-pointer"
              >
                + Add Verified Bank Account
              </button>
            </div>
          ) : (
            bankAccounts.map((acct) => (
              <div
                key={acct.id}
                className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 shadow-2xs space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {acct.bank_name}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        Verified ✓
                      </span>
                      {acct.is_default && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E8590C]/15 text-[#E8590C]">
                          Default
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1">
                      {acct.account_name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      NUBAN: {acct.account_number_masked}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {!acct.is_default && (
                    <button
                      type="button"
                      onClick={() => handleBankAction(acct.id, "set_default")}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
                    >
                      Set Default
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleBankAction(acct.id, "remove")}
                    className="px-3 py-1.5 rounded-xl border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-bold cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* MODAL 1: ADD & VERIFY NIGERIAN BANK ACCOUNT (PAYSTACK /bank & /bank/resolve) */}
      {showAddBankModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#1F2328] rounded-t-3xl sm:rounded-3xl max-w-md w-full max-h-[90dvh] overflow-y-auto border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Add Verified Nigerian Bank Account
                </h3>
                <p className="text-xs text-slate-500">
                  Account holder name is verified directly with Paystack NUBAN lookup.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddBankModal(false)}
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

            <form onSubmit={handleSaveVerifiedBank} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Search Nigerian Bank
                </label>
                <input
                  type="search"
                  value={bankSearch}
                  onChange={(e) => setBankSearch(e.target.value)}
                  placeholder="Type bank name (e.g. GTBank, Access, Kuda, OPay)..."
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-xs mb-2"
                />
                <select
                  required
                  disabled={loadingBanks}
                  value={selectedBankCode}
                  onChange={(e) => {
                    setSelectedBankCode(e.target.value);
                    setResolvedName(null);
                  }}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm"
                >
                  {loadingBanks ? (
                    <option value="">Loading Nigerian banks from Paystack...</option>
                  ) : (
                    filteredBanks.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  10-Digit NUBAN Account Number
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    minLength={10}
                    maxLength={10}
                    value={nubanInput}
                    onChange={(e) => {
                      setNubanInput(e.target.value.replace(/\D/g, "").slice(0, 10));
                      setResolvedName(null);
                    }}
                    placeholder="0123456789"
                    className="flex-1 h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm font-mono"
                  />
                  <button
                    type="button"
                    disabled={resolvingNuban || nubanInput.length !== 10 || !selectedBankCode}
                    onClick={handleResolveNuban}
                    className="px-3.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    {resolvingNuban ? "Checking..." : "Verify"}
                  </button>
                </div>
              </div>

              {resolvedName && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3 text-xs">
                  <div className="text-emerald-700 dark:text-emerald-300 font-bold">
                    ✓ Account Holder Verified by Paystack
                  </div>
                  <div className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {resolvedName}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddBankModal(false)}
                  className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingBank || nubanInput.length !== 10 || !selectedBankCode}
                  className="min-h-[44px] rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
                >
                  {savingBank ? "Verifying & Saving..." : "Save Bank Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: VERIFIED WITHDRAWAL REQUEST */}
      {showWithdrawModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#1F2328] rounded-t-3xl sm:rounded-3xl max-w-md w-full max-h-[90dvh] overflow-y-auto border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Request Bank Withdrawal
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Available: {formatNaira(earnings.wallet_balance_kobo)} • Min ₦{minNaira.toLocaleString("en-NG")}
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
                  Destination Verified Bank Account
                </label>
                <select
                  required
                  value={selectedBankAccountId}
                  onChange={(e) => setSelectedBankAccountId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bank_name} ({b.account_number_masked}) — {b.account_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Withdrawal Amount (₦ NGN)
                </label>
                <input
                  type="number"
                  required
                  min={minNaira}
                  max={Math.min(availableNaira, maxNaira)}
                  step={100}
                  value={amountNaira}
                  onChange={(e) => setAmountNaira(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm font-bold"
                />
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Requested Amount</span>
                  <span className="font-bold">{formatNaira(parsedAmountKobo)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Transfer Fee</span>
                  <span className="font-bold">-{formatNaira(feeKobo)}</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-700 text-sm">
                  <span className="font-bold">Net Payout to Bank</span>
                  <span className="font-black text-emerald-600">{formatNaira(netPayoutKobo)}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Notes (optional)
                </label>
                <input
                  value={withdrawalNotes}
                  onChange={(e) => setWithdrawalNotes(e.target.value)}
                  placeholder="Optional reference note"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWithdrawModal(false)}
                  className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending || netPayoutKobo <= 0}
                  className="min-h-[44px] rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {isPending ? "Reserving Funds..." : "Request Payout"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
