"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ProEarningsSummary } from "@/lib/supabase/pro";
import type {
  ProfessionalBankAccountRecord,
  WithdrawalPolicyConfig,
} from "@/lib/finance/bank-accounts-service";
import type {
  CommissionDeductionItem,
  ProfessionalCommissionObligationItem,
} from "@/lib/finance/hybrid-payments-service";
import { DirectSupportPanel } from "@/components/support/support-actions";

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
  hybridData?: {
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
  };
  initialTab?: "ledger" | "commissions" | "transactions" | "withdrawals" | "banks";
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
  hybridData,
  initialTab = "ledger",
}: ProEarningsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<
    "ledger" | "commissions" | "transactions" | "withdrawals" | "banks"
  >(initialTab);
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>("all");
  const [bankAccounts, setBankAccounts] = useState<ProfessionalBankAccountRecord[]>(
    initialBankAccounts
  );

  // Wallet Top-Up state
  const outstandingKobo =
    hybridData?.walletHybridMetrics.outstanding_commission_kobo ??
    earnings.outstanding_commission_kobo ??
    0;
  const totalTopUpsKobo =
    hybridData?.walletHybridMetrics.total_top_ups_kobo ?? earnings.total_top_ups_kobo ?? 0;
  const totalDirectGmvKobo =
    hybridData?.walletHybridMetrics.total_direct_gmv_kobo ?? earnings.total_direct_gmv_kobo ?? 0;
  const totalOnlineEarnedKobo =
    hybridData?.walletHybridMetrics.total_online_earned_kobo ??
    earnings.total_online_earned_kobo ??
    0;
  const obligations = hybridData?.obligations || [];
  const deductions = hybridData?.deductions || [];

  const [showTopUpModal, setShowTopUpModal] = useState(false);
  const [topUpAmountNaira, setTopUpAmountNaira] = useState<string>(
    outstandingKobo > 0 ? String(Math.max(500, Math.ceil(outstandingKobo / 100))) : "5000"
  );
  const [topUpBusy, setTopUpBusy] = useState(false);
  const [verifyingTopUp, setVerifyingTopUp] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Verify Paystack wallet top-up callback (?reference=... or ?trxref=...)
  useEffect(() => {
    const ref = searchParams.get("reference") || searchParams.get("trxref");
    if (!ref || verifyingTopUp) return;
    let active = true;
    setVerifyingTopUp(true);
    fetch("/api/pro/wallet/top-up", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "verify", reference: ref }),
    })
      .then((r) => r.json().then((j) => ({ ok: r.ok && j.ok, json: j })))
      .then(({ ok, json }) => {
        if (!active) return;
        setFeedback({
          ok,
          text: ok
            ? `Wallet top-up verified (${ref}). Any outstanding commissions were automatically settled in FIFO order.`
            : json.error || "Unable to verify wallet top-up yet.",
        });
        if (ok) {
          router.replace("/pro/earnings?tab=commissions");
          router.refresh();
        }
      })
      .finally(() => {
        if (active) setVerifyingTopUp(false);
      });
    return () => {
      active = false;
    };
  }, [searchParams, verifyingTopUp, router]);

  async function handleStartWalletTopUp(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(topUpAmountNaira);
    if (!Number.isFinite(amount) || amount < 500) {
      setFeedback({ ok: false, text: "Minimum wallet top-up amount is ₦500." });
      return;
    }
    setTopUpBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/pro/wallet/top-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "initiate", amountNaira: amount }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.authorizationUrl) {
        setFeedback({
          ok: false,
          text: json.error || "Unable to launch Paystack wallet top-up checkout right now.",
        });
        return;
      }
      window.location.href = json.authorizationUrl;
    } finally {
      setTopUpBusy(false);
    }
  }

  // Bank addition / Paystack NUBAN automatic resolution state
  const [showAddBankModal, setShowAddBankModal] = useState(false);
  const [nigerianBanks, setNigerianBanks] = useState<PaystackBankOption[]>([]);
  const [paystackMode, setPaystackMode] = useState<"test" | "live" | "missing" | null>(null);
  const [loadingBanks, setLoadingBanks] = useState(false);
  const [bankSearch, setBankSearch] = useState("");
  const [selectedBankCode, setSelectedBankCode] = useState("");
  const [nubanInput, setNubanInput] = useState("");
  const [resolvedAccount, setResolvedAccount] = useState<{
    bankCode: string;
    accountNumber: string;
    accountName: string;
  } | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolvingNuban, setResolvingNuban] = useState(false);
  const [resolveNonce, setResolveNonce] = useState(0);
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
    withdrawalPolicy.withdrawals_enabled &&
    outstandingKobo === 0 &&
    availableNaira >= minNaira;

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

  const isCurrentNubanVerified = Boolean(
    resolvedAccount &&
      resolvedAccount.bankCode === selectedBankCode &&
      resolvedAccount.accountNumber === nubanInput &&
      resolvedAccount.accountName.trim().length > 0
  );

  // Keep selectedBankCode strictly synchronized with bankSearch filter so the visible
  // dropdown option NEVER diverges from the bank code submitted to Paystack!
  useEffect(() => {
    if (!showAddBankModal || loadingBanks) return;
    const q = bankSearch.trim();
    if (!q) return;
    if (filteredBanks.length === 1) {
      const only = filteredBanks[0]!;
      if (selectedBankCode !== only.code) {
        setSelectedBankCode(only.code);
        setResolvedAccount(null);
        setResolveError(null);
      }
      return;
    }
    if (selectedBankCode && !filteredBanks.some((b) => b.code === selectedBankCode)) {
      setSelectedBankCode("");
      setResolvedAccount(null);
      setResolveError(null);
    }
  }, [showAddBankModal, loadingBanks, bankSearch, filteredBanks, selectedBankCode]);

  // Automatic server-side Paystack account-name resolution whenever a bank is selected
  // and a valid 10-digit Nigerian NUBAN account number has been entered (debounced + abort-safe).
  useEffect(() => {
    if (!showAddBankModal) return;

    if (!selectedBankCode || nubanInput.length !== 10) {
      setResolvingNuban(false);
      setResolveError(null);
      if (
        resolvedAccount &&
        (resolvedAccount.bankCode !== selectedBankCode || resolvedAccount.accountNumber !== nubanInput)
      ) {
        setResolvedAccount(null);
      }
      return;
    }

    // Already verified for this exact (bankCode, accountNumber) pair unless user clicked Retry
    if (
      resolveNonce === 0 &&
      resolvedAccount &&
      resolvedAccount.bankCode === selectedBankCode &&
      resolvedAccount.accountNumber === nubanInput
    ) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setResolvingNuban(true);
      setResolveError(null);
      setFeedback(null);
      try {
        const res = await fetch("/api/pro/bank-accounts/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bankCode: selectedBankCode,
            accountNumber: nubanInput,
            bypassCache: resolveNonce > 0,
          }),
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (!res.ok || !json.ok || !json.accountName) {
          setResolvedAccount(null);
          setResolveError(
            json.error ||
              "Could not retrieve the account holder name. Please verify the bank and 10-digit account number."
          );
          return;
        }

        setResolvedAccount({
          bankCode: selectedBankCode,
          accountNumber: nubanInput,
          accountName: String(json.accountName).trim(),
        });
        setResolveError(null);
        setResolveNonce(0);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setResolvedAccount(null);
        setResolveError("Network error while verifying bank account. Please retry.");
      } finally {
        if (!controller.signal.aborted) {
          setResolvingNuban(false);
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [showAddBankModal, selectedBankCode, nubanInput, resolveNonce]);

  async function openAddBankModal() {
    setFeedback(null);
    setResolvedAccount(null);
    setResolveError(null);
    setResolveNonce(0);
    setNubanInput("");
    setBankSearch("");
    setSelectedBankCode("");
    setShowAddBankModal(true);

    if (nigerianBanks.length === 0) {
      setLoadingBanks(true);
      try {
        const res = await fetch("/api/pro/banks", { cache: "no-store" });
        const json = await res.json();
        if (json.mode) setPaystackMode(json.mode);
        if (res.ok && Array.isArray(json.banks)) {
          setNigerianBanks(json.banks);
        } else {
          setFeedback({ ok: false, text: json.error || "Unable to fetch Nigerian bank list." });
        }
      } catch {
        setFeedback({ ok: false, text: "Network error loading Nigerian banks." });
      } finally {
        setLoadingBanks(false);
      }
    }
  }

  function handleRetryResolveNuban() {
    if (!selectedBankCode || nubanInput.length !== 10) {
      setResolveError("Select a Nigerian bank and enter a 10-digit account number first.");
      return;
    }
    setResolvedAccount(null);
    setResolveError(null);
    setResolveNonce((n) => n + 1);
  }

  async function handleSaveVerifiedBank(e: React.FormEvent) {
    e.preventDefault();
    if (!isCurrentNubanVerified || !selectedBankCode || nubanInput.length !== 10) {
      setFeedback({
        ok: false,
        text: "Please wait for Paystack to verify the account holder's name before saving.",
      });
      return;
    }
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
    } catch {
      setFeedback({ ok: false, text: "Network error saving verified bank account." });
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
            Track available funds, verified Nigerian bank accounts, commission deductions, and payouts.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              setShowTopUpModal(true);
            }}
            className="px-3 py-2 rounded-xl bg-[#1F2328] dark:bg-white/10 text-white text-xs font-bold cursor-pointer hover:bg-black transition"
          >
            + Top Up Wallet
          </button>
          <button
            type="button"
            onClick={openAddBankModal}
            className="px-3 py-2 rounded-xl border border-[#E8590C]/40 bg-[#E8590C]/10 text-[#E8590C] text-xs font-bold cursor-pointer hover:bg-[#E8590C]/20 transition"
          >
            + Bank Account
          </button>
        </div>
      </div>

      {/* Outstanding Direct-Payment Commission Banner */}
      {outstandingKobo > 0 && (
        <section className="rounded-2xl border-2 border-amber-400/70 bg-amber-50 dark:bg-amber-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300">
              Outstanding Direct-Payment Commission
            </span>
            <p className="text-sm font-extrabold text-amber-950 dark:text-amber-100">
              {formatNaira(outstandingKobo)} due from confirmed direct-payment bookings
            </p>
            <p className="text-[11px] text-amber-800/90 dark:text-amber-200/80">
              Automatically recovered from future online earnings or instantly settled via a wallet top-up.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setTopUpAmountNaira(String(Math.max(500, Math.ceil(outstandingKobo / 100))));
              setShowTopUpModal(true);
            }}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold shrink-0 cursor-pointer"
          >
            Top Up &amp; Settle
          </button>
        </section>
      )}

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
            {formatNaira(earnings.pending_earnings_kobo)}
          </p>
          <span className="text-[11px] text-slate-400 block">Pending online settlement</span>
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

        <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
            Outstanding Commission
          </span>
          <p
            className={`text-xl sm:text-2xl font-black truncate ${
              outstandingKobo > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"
            }`}
          >
            {formatNaira(outstandingKobo)}
          </p>
          <span className="text-[11px] text-slate-400 block">
            Top-ups funded: {formatNaira(totalTopUpsKobo)}
          </span>
        </div>

        <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 shadow-2xs">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
            Online vs Direct Bookings
          </span>
          <p className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
            {formatNaira(totalOnlineEarnedKobo)} <span className="text-slate-400 font-normal">/</span> {formatNaira(totalDirectGmvKobo)}
          </p>
          <span className="text-[11px] text-slate-400 block">Online net / Direct GMV</span>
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
        className="grid grid-cols-5 gap-1 p-1 bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B]"
      >
        {(
          [
            ["ledger", `Ledger (${earnings.ledger_entries?.length || 0})`],
            ["commissions", `Commissions (${obligations.length})`],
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
                        : tx.status === "pending_settlement"
                          ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
                          : "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                    }`}
                  >
                    {tx.status === "paid_to_wallet"
                      ? "Credited"
                      : tx.status === "paystack_split"
                        ? "Paystack Split"
                        : tx.status === "direct_payment"
                          ? "Direct Payment"
                          : tx.status === "pending_settlement"
                            ? "Pending"
                            : "Processing"}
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

      {/* Wallet & Bank Withdrawal Direct Customer Support */}
      <DirectSupportPanel
        title="Wallet or Withdrawal Issue?"
        description="Need help with a bank account, payout, wallet top-up, or commission deduction? Contact EasyLife Customer Support directly."
        accountType="professional"
        category="bank_withdrawal_issue"
      />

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

            <form onSubmit={handleSaveVerifiedBank} className="space-y-4">
              {paystackMode === "test" && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                  <strong>Paystack Test Mode Active:</strong> You can test automatic verification immediately using{" "}
                  <strong>Test Bank (001)</strong> and account number <code className="font-mono font-bold">0001234567</code>.
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="pro-bank-select" className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Bank Name
                  </label>
                  {nigerianBanks.length > 0 && (
                    <span className="text-[11px] text-slate-400">
                      {bankSearch.trim()
                        ? `${filteredBanks.length} match${filteredBanks.length === 1 ? "" : "es"}`
                        : `${nigerianBanks.length} banks`}
                    </span>
                  )}
                </div>
                <input
                  type="search"
                  value={bankSearch}
                  onChange={(e) => setBankSearch(e.target.value)}
                  placeholder="Filter banks (e.g. GTBank, Access, OPay, Kuda, Zenith)..."
                  aria-label="Filter Nigerian banks"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-xs mb-2"
                />
                <select
                  id="pro-bank-select"
                  required
                  disabled={loadingBanks}
                  value={selectedBankCode}
                  onChange={(e) => {
                    setSelectedBankCode(e.target.value);
                    setResolvedAccount(null);
                    setResolveError(null);
                    setResolveNonce(0);
                  }}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm"
                >
                  {loadingBanks ? (
                    <option value="">Loading Nigerian banks from Paystack...</option>
                  ) : filteredBanks.length === 0 ? (
                    <option value="">No banks match &ldquo;{bankSearch}&rdquo;</option>
                  ) : (
                    <>
                      <option value="">-- Select Bank --</option>
                      {filteredBanks.map((b) => (
                        <option key={b.code} value={b.code}>
                          {b.name}
                        </option>
                      ))}
                    </>
                  )}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="pro-bank-nuban" className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Account Number (10-Digit NUBAN)
                  </label>
                  <span
                    className={`text-[11px] font-mono font-bold ${
                      nubanInput.length === 10
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-400"
                    }`}
                  >
                    {nubanInput.length}/10 digits
                  </span>
                </div>
                <input
                  id="pro-bank-nuban"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  minLength={10}
                  maxLength={10}
                  value={nubanInput}
                  onChange={(e) => {
                    const nextDigits = e.target.value.replace(/\D/g, "").slice(0, 10);
                    setNubanInput(nextDigits);
                    setResolvedAccount(null);
                    setResolveError(null);
                    setResolveNonce(0);
                  }}
                  placeholder="Enter 10-digit account number"
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm font-mono tracking-wider"
                />
              </div>

              {/* Automatic Account Name Resolution Display */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Account Name
                </label>

                {resolvingNuban ? (
                  <div
                    role="status"
                    className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 p-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300"
                  >
                    <span className="inline-block w-4 h-4 rounded-full border-2 border-[#E8590C] border-t-transparent animate-spin shrink-0" />
                    <span className="font-semibold">
                      Automatically verifying account holder name with Paystack...
                    </span>
                  </div>
                ) : isCurrentNubanVerified && resolvedAccount ? (
                  <div
                    role="status"
                    className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 p-3 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                        ✓ Account Name Verified
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/70 text-emerald-800 dark:text-emerald-200">
                        Paystack NUBAN
                      </span>
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white pt-0.5">
                      {resolvedAccount.accountName}
                    </div>
                    {selectedBankMeta && (
                      <div className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                        {selectedBankMeta.name} • {nubanInput}
                      </div>
                    )}
                  </div>
                ) : resolveError ? (
                  <div
                    role="alert"
                    className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-3 text-xs text-red-800 dark:text-red-200 space-y-2"
                  >
                    <p className="font-semibold leading-relaxed">{resolveError}</p>
                    <button
                      type="button"
                      onClick={handleRetryResolveNuban}
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Retry Account Verification
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-dashed border-slate-300 dark:border-slate-700 p-3 text-xs text-slate-500 dark:text-slate-400">
                    {!selectedBankCode
                      ? "Select your bank and enter your 10-digit account number — the account holder's name will appear here automatically."
                      : "Enter all 10 digits of your account number to automatically retrieve the registered account holder's name."}
                  </div>
                )}
              </div>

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
                  disabled={savingBank || resolvingNuban || !isCurrentNubanVerified}
                  className="min-h-[44px] rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-sm font-bold disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  {savingBank ? "Saving Verified Account..." : "Confirm & Save Account"}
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
      {/* Commissions Tab: Direct-Payment Obligations & Automatic Deductions */}
      {activeTab === "commissions" && (
        <section className="space-y-4">
          <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Direct-Payment Commission Obligations
              </h2>
              <span className="text-[11px] font-bold text-slate-500">
                FIFO Auto-Recovery
              </span>
            </div>

            {obligations.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                No direct-payment commission obligations recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {obligations.map((ob) => (
                  <div key={ob.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-100">
                          {ob.obligation_code}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {ob.direct_payment_method.replace(/_/g, " ")}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            ob.status === "collected"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : ob.status === "partially_collected"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300"
                          }`}
                        >
                          {ob.status.replace(/_/g, " ")}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                        {ob.booking?.title || ob.booking?.reference_code || "Direct-Payment Booking"} — Gross {formatNaira(ob.booking_gross_kobo)} ({(ob.commission_bps / 100).toFixed(1)}%)
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-extrabold text-slate-900 dark:text-white">
                        Due: {formatNaira(ob.commission_due_kobo)}
                      </p>
                      <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                        Paid: {formatNaira(ob.commission_paid_kobo)}
                      </p>
                      {ob.commission_outstanding_kobo > 0 && (
                        <p className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                          Bal: {formatNaira(ob.commission_outstanding_kobo)}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              Automatic Wallet Deduction History
            </h2>
            {deductions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                No automatic commission deductions recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {deductions.map((ded) => (
                  <div key={ded.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 dark:text-slate-100">
                        {ded.deduction_code} • {ded.source_type.replace(/_/g, " ")}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {new Date(ded.created_at).toLocaleString("en-NG", { timeZone: "Africa/Lagos" })} • Remaining obligation: {formatNaira(ded.remaining_obligation_after_kobo)}
                      </p>
                    </div>
                    <span className="font-extrabold text-[#E8590C] shrink-0">
                      -{formatNaira(ded.amount_kobo)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Wallet Top-Up Modal (Paystack) */}
      {showTopUpModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1F2328] rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-[#2E343B]">
            <div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Top Up Professional Wallet
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Fund your EasyLife wallet securely via Paystack. Top-ups automatically clear your oldest outstanding commissions first (FIFO); any surplus stays available in your wallet.
              </p>
            </div>

            {outstandingKobo > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs">
                <span className="font-bold text-amber-900 dark:text-amber-200 block">
                  Current Outstanding Commission: {formatNaira(outstandingKobo)}
                </span>
              </div>
            )}

            <form onSubmit={handleStartWalletTopUp} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Top-Up Amount (₦ NGN)
                </label>
                <input
                  type="number"
                  required
                  min={500}
                  max={5000000}
                  step={100}
                  value={topUpAmountNaira}
                  onChange={(e) => setTopUpAmountNaira(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm font-bold"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[2000, 5000, 10000, 25000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTopUpAmountNaira(String(preset))}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 hover:border-[#E8590C] cursor-pointer"
                    >
                      ₦{preset.toLocaleString("en-NG")}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTopUpModal(false)}
                  className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={topUpBusy}
                  className="min-h-[44px] rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {topUpBusy ? "Launching Paystack..." : "Pay via Paystack"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
