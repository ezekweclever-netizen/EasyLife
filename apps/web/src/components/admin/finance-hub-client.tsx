"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import type { PlatformFinancialSummary } from "@/lib/finance/types";
import { RevenueStreamControlsClient } from "./revenue-stream-controls-client";

interface FinanceHubClientProps {
  initialSnapshot: {
    summary: PlatformFinancialSummary;
    revenueControls: any[];
    revenueControlHistory?: any[];
    ledgerEntries: any[];
    transactions: any[];
    commissionRules: any[];
    paidBookings: any[];
    professionals: any[];
    subscriptionPlans: any[];
    userSubscriptions: any[];
    verificationApplications: any[];
    verificationPayments: any[];
    verificationPricing: any[];
    advertisingPackages: any[];
    advertisingCampaigns: any[];
    jobPackages: any[];
    jobVacancies: any[];
    toolProducts: any[];
    toolPurchases: any[];
    refunds: any[];
    expenses: any[];
    leadPackages?: any[];
    businessLeads?: any[];
    leadPurchases?: any[];
    hybridCommissions?: {
      obligations: any[];
      deductions: any[];
      directBookings: any[];
      onlineBookings: any[];
      totals: {
        total_obligations_count: number;
        unpaid_obligations_count: number;
        total_commission_due_kobo: number;
        total_commission_collected_from_direct_kobo: number;
        total_commission_outstanding_kobo: number;
      };
    };
  };
  initialTab?: string;
  capabilities: {
    canReadReports?: boolean;
    canReadFinance?: boolean;
    canReadSubscriptions?: boolean;
    canReadVerification?: boolean;
    canReadAds?: boolean;
    canReadLeads?: boolean;
    canReadJobs?: boolean;
    canReadRefunds?: boolean;
    canReadExpenses?: boolean;
    canReadControls?: boolean;
    canEditFinance: boolean;
    canExportReports: boolean;
    canApproveRefunds: boolean;
    canCreateExpenses: boolean;
    canApproveExpenses: boolean;
    canEditSubscriptions: boolean;
    canEditAds: boolean;
    canEditJobs: boolean;
    canManageRevenueControls: boolean;
  };
}

type HubTab =
  | "overview"
  | "controls"
  | "hybrid"
  | "transactions"
  | "commissions"
  | "subscriptions"
  | "verification"
  | "advertising"
  | "leads"
  | "jobs"
  | "tools"
  | "refunds"
  | "expenses";

const TABS: Array<{ id: HubTab; label: string }> = [
  { id: "overview", label: "Overview & Reports" },
  { id: "controls", label: "⚡ Revenue Stream Controls" },
  { id: "hybrid", label: "Hybrid Payments & Obligations" },
  { id: "transactions", label: "Transactions & Ledger" },
  { id: "commissions", label: "Booking Commissions" },
  { id: "subscriptions", label: "Subscriptions" },
  { id: "verification", label: "Verification Revenue" },
  { id: "advertising", label: "Featured & Advertising" },
  { id: "leads", label: "Qualified Leads" },
  { id: "jobs", label: "Job Revenue" },
  { id: "tools", label: "Premium Tools" },
  { id: "refunds", label: "Refunds & Reversals" },
  { id: "expenses", label: "Expenses" },
];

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

export function FinanceHubClient({
  initialSnapshot,
  initialTab,
  capabilities,
}: FinanceHubClientProps) {
  const visibleTabs = useMemo(() => {
    const readReports = capabilities.canReadReports !== false;
    const readFinance = capabilities.canReadFinance !== false;
    const readSubs = capabilities.canReadSubscriptions !== false;
    const readVer = capabilities.canReadVerification !== false;
    const readAds = capabilities.canReadAds !== false;
    const readLeads = capabilities.canReadLeads !== false;
    const readJobs = capabilities.canReadJobs !== false;
    const readRefunds = capabilities.canReadRefunds !== false;
    const readExpenses = capabilities.canReadExpenses !== false;
    const readControls = Boolean(capabilities.canReadControls || capabilities.canManageRevenueControls);

    return TABS.filter((t) => {
      if (t.id === "overview") return readReports;
      if (t.id === "controls") return readControls;
      if (t.id === "hybrid" || t.id === "transactions" || t.id === "commissions" || t.id === "tools") {
        return readFinance;
      }
      if (t.id === "subscriptions") return readSubs;
      if (t.id === "verification") return readVer;
      if (t.id === "advertising") return readAds;
      if (t.id === "leads") return readLeads;
      if (t.id === "jobs") return readJobs;
      if (t.id === "refunds") return readRefunds;
      if (t.id === "expenses") return readExpenses;
      return true;
    });
  }, [capabilities]);

  const fallbackTab: HubTab = visibleTabs[0]?.id || "overview";
  const resolvedInitialTab: HubTab = visibleTabs.some((t) => t.id === initialTab)
    ? (initialTab as HubTab)
    : fallbackTab;
  const [data, setData] = useState(initialSnapshot);
  const [activeTab, setActiveTab] = useState<HubTab>(resolvedInitialTab);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Filters
  const [txSearch, setTxSearch] = useState("");
  const [streamFilter, setStreamFilter] = useState("all");
  const [subAudienceFilter, setSubAudienceFilter] = useState("all");

  // Commission form
  const [commForm, setCommForm] = useState({
    professionalId: "",
    city: "",
    ruleLabel: "",
    commissionPct: "10",
    flatFeeNaira: "0",
  });

  // Expense form
  const [expForm, setExpForm] = useState({
    title: "",
    category: "operations",
    vendorName: "",
    amountNaira: "",
    expenseDate: new Date().toISOString().slice(0, 10),
    notes: "",
    autoApprove: true,
  });

  // Refund form
  const [refundForm, setRefundForm] = useState({
    paymentTransactionId: "",
    amountNaira: "",
    reason: "",
  });

  // Quick Plan / Tool / Ad package forms
  const [newPlanForm, setNewPlanForm] = useState({
    code: "",
    audience: "professional",
    tierSlug: "starter",
    name: "",
    description: "",
    monthlyPriceNaira: "",
    annualPriceNaira: "",
  });

  const [newToolForm, setNewToolForm] = useState({
    code: "",
    toolSlug: "invoice_templates",
    name: "",
    description: "",
    pricingModel: "one_time",
    priceNaira: "",
  });

  const [newAdPkgForm, setNewAdPkgForm] = useState({
    code: "",
    placementType: "featured_professional",
    name: "",
    description: "",
    priceNaira: "",
    durationDays: "7",
  });

  const [newLeadPkgForm, setNewLeadPkgForm] = useState({
    code: "",
    name: "",
    description: "",
    packageType: "credit_pack",
    leadsIncluded: "10",
    priceNaira: "",
    validityDays: "30",
  });

  const s = data.summary;

  async function refreshHub() {
    const res = await fetch("/api/admin/finance/hub", { cache: "no-store" });
    if (res.ok) {
      const json = await res.json();
      setData(json);
    }
  }

  async function runHybridAction(payload: Record<string, unknown>, successMsg: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/finance/commissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setBanner({ type: "error", text: json.error || json.message || "Hybrid commission action failed." });
        return false;
      }
      setBanner({ type: "success", text: successMsg });
      await refreshHub();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function runAction(payload: Record<string, unknown>, successMsg: string) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/finance/hub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setBanner({ type: "error", text: json.error || json.message || "Operation failed." });
        return false;
      }
      setBanner({ type: "success", text: successMsg });
      await refreshHub();
      return true;
    } finally {
      setBusy(false);
    }
  }

  const filteredLedger = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return (data.ledgerEntries || []).filter((e) => {
      if (streamFilter !== "all" && e.revenue_stream !== streamFilter) return false;
      if (q) {
        const hay = `${e.entry_code} ${e.transaction_reference} ${e.account_bucket} ${e.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.ledgerEntries, txSearch, streamFilter]);

  const filteredPlans = useMemo(() => {
    return (data.subscriptionPlans || []).filter(
      (p) => subAudienceFilter === "all" || p.audience === subAudienceFilter
    );
  }, [data.subscriptionPlans, subAudienceFilter]);

  const refundableTxs = useMemo(
    () =>
      (data.transactions || []).filter(
        (t) =>
          (t.status === "successful" || t.status === "partially_refunded") &&
          Number(t.amount_kobo) > Number(t.refund_amount_kobo || 0)
      ),
    [data.transactions]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#E8590C]">
            🏦 Unified Financial Architecture
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
            Revenue &amp; Monetisation Hub
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Every figure below is computed directly from the immutable central financial ledger — strictly separating platform revenue, booking GMV, and professional wallet liabilities.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(capabilities.canReadControls || capabilities.canManageRevenueControls) && (
            <button
              type="button"
              onClick={() => setActiveTab("controls")}
              className="px-3.5 py-2 rounded-xl border border-[#E8590C]/40 bg-[#E8590C]/10 text-[#E8590C] text-xs font-bold hover:bg-[#E8590C]/20 transition cursor-pointer"
            >
              ⚡ Revenue Stream Controls ({data.revenueControls?.length || 12})
            </button>
          )}
          {capabilities.canExportReports && (
            <>
              <a
                href="/api/admin/finance/export?format=csv"
                className="px-3.5 py-2 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-xs font-bold transition"
              >
                ⬇ Export CSV
              </a>
              <a
                href="/api/admin/finance/export?format=json"
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                ⬇ JSON
              </a>
            </>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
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

      {/* Horizontal Scrollable Section Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-slate-200 dark:border-[#343B44]">
        {visibleTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
              activeTab === tab.id
                ? "bg-[#E8590C] text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ================================================================= */}
      {/* TAB: CENTRALIZED REVENUE STREAM CONTROLS (REUSES EXISTING CLIENT) */}
      {/* ================================================================= */}
      {activeTab === "controls" && (capabilities.canReadControls || capabilities.canManageRevenueControls) && (
        <RevenueStreamControlsClient
          initialControls={data.revenueControls || []}
          initialHistory={data.revenueControlHistory || []}
          canEdit={capabilities.canManageRevenueControls}
        />
      )}

      {/* ================================================================= */}
      {/* TAB 1: OVERVIEW & REPORTS                                         */}
      {/* ================================================================= */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {/* Primary Accounting KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
              <div className="text-xs font-semibold text-slate-500">Gross Platform Revenue</div>
              <div className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {fmtNaira(s.gross_platform_revenue_kobo)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Excludes Booking GMV &amp; Pro Earnings</div>
            </div>

            <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
              <div className="text-xs font-semibold text-slate-500">Net Platform Revenue</div>
              <div className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
                {fmtNaira(s.net_platform_revenue_kobo)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Less {fmtNaira(s.refunds_and_reversals_kobo)} refunds/reversals
              </div>
            </div>

            <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
              <div className="text-xs font-semibold text-slate-500">Operating Profit</div>
              <div className="text-xl sm:text-2xl font-extrabold text-[#E8590C] mt-1">
                {fmtNaira(s.operating_profit_kobo)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Fees {fmtNaira(s.gateway_fees_kobo)} • Expenses {fmtNaira(s.operating_expenses_kobo)}
              </div>
            </div>

            <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
              <div className="text-xs font-semibold text-slate-500">Cash Collected (Clearing)</div>
              <div className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {fmtNaira(s.cash_collected_kobo)}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">Booking GMV Memo: {fmtNaira(s.booking_gmv_kobo)}</div>
            </div>
          </div>

          {/* Strict Separation: Revenue Streams vs Professional Liabilities */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Platform Revenue by Stream
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {[
                  ["Booking & Direct-Payment Commissions", s.booking_commission_revenue_kobo],
                  ["Business Subscriptions", s.business_subscription_revenue_kobo ?? 0],
                  ["Professional Subscriptions", s.professional_subscription_revenue_kobo ?? 0],
                  ["Employer Subscriptions", s.employer_subscription_revenue_kobo ?? 0],
                  ["Featured & Sponsored Listings", s.featured_listing_revenue_kobo ?? 0],
                  ["Advertising & Display Banners", s.advertising_revenue_kobo],
                  ["Qualified Business Leads", s.lead_generation_revenue_kobo ?? 0],
                  ["Verification Badge Payments", s.verification_revenue_kobo],
                  ["Job Posting & Recruitment", s.job_posting_revenue_kobo],
                  ["Premium Tools & Digital Products", s.premium_tools_revenue_kobo],
                ].map(([label, val]) => (
                  <div key={String(label)} className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">{label}</span>
                    <span className="font-bold text-slate-900 dark:text-white">{fmtNaira(val as number)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Professional Wallet Liabilities &amp; Payouts (Not Revenue)
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {[
                  ["Pending Pro Earnings (Awaiting Completion)", s.pro_pending_liability_kobo],
                  ["Available Pro Wallet Balances (Withdrawable)", s.pro_available_liability_kobo],
                  ["Reserved for Pending Withdrawals", s.pro_withdrawal_reserve_kobo],
                  ["Total Professional Wallet Liability", s.total_pro_wallet_liability_kobo],
                  ["Total Provider Payouts Disbursed", s.total_pro_payouts_disbursed_kobo],
                ].map(([label, val]) => (
                  <div key={String(label)} className="py-2.5 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">{label}</span>
                    <span className="font-bold text-slate-900 dark:text-white">{fmtNaira(val as number)}</span>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                Professional payouts settle recorded liabilities and are never double-counted as operating expenses.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: CENTRAL TRANSACTIONS & IMMUTABLE LEDGER                    */}
      {/* ================================================================= */}
      {activeTab === "transactions" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
            <input
              type="search"
              value={txSearch}
              onChange={(e) => setTxSearch(e.target.value)}
              placeholder="Search entry code, payment reference, bucket, or description..."
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2 text-sm"
            />
            <select
              value={streamFilter}
              onChange={(e) => setStreamFilter(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
            >
              <option value="all">All Streams</option>
              <option value="booking_commission">Booking Commissions</option>
              <option value="verification_payment">Verification Payments</option>
              <option value="professional_subscription">Pro Subscriptions</option>
              <option value="business_subscription">Business Subscriptions</option>
              <option value="employer_subscription">Employer Subscriptions</option>
              <option value="featured_listing">Featured Listings</option>
              <option value="advertising">Advertising</option>
              <option value="lead_generation">Lead Generation</option>
              <option value="job_posting">Job Postings</option>
              <option value="premium_tools">Premium Tools</option>
              <option value="payout">Payouts</option>
              <option value="operating_expense">Operating Expenses</option>
            </select>
          </div>

          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-[#343B44] flex items-center justify-between">
              <h2 className="text-sm font-extrabold">Immutable Financial Ledger ({filteredLedger.length})</h2>
              <span className="text-xs text-slate-400">Shared with Professional Wallet</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[760px]">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Entry / Ref</th>
                    <th className="py-3 px-4">Account Bucket</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Direction</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLedger.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2.5 px-4 whitespace-nowrap text-slate-500">{fmtDate(e.created_at)}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-mono font-bold text-slate-900 dark:text-white">{e.entry_code}</div>
                        <div className="font-mono text-[11px] text-slate-400">{e.transaction_reference}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono">{e.account_bucket}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold">{e.entry_type}</div>
                        <div className="text-[11px] text-slate-400 max-w-xs truncate">{e.description}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                            e.direction === "credit"
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-orange-500/15 text-orange-700 dark:text-orange-300"
                          }`}
                        >
                          {e.direction}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-extrabold">{fmtNaira(e.amount_kobo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: BOOKING COMMISSION MANAGEMENT                              */}
      {/* ================================================================= */}
      {activeTab === "commissions" && (
        <div className="space-y-6">
          {capabilities.canEditFinance && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await runAction(
                  {
                    action: "save_commission_rule",
                    professionalId: commForm.professionalId || null,
                    city: commForm.city || null,
                    ruleLabel: commForm.ruleLabel || null,
                    commissionBps: Math.round(Number(commForm.commissionPct) * 100),
                    flatFeeKobo: Math.round(Number(commForm.flatFeeNaira || 0) * 100),
                  },
                  "Commission rule saved. Completed historical bookings keep their frozen snapshots."
                );
                if (ok) {
                  setCommForm({ professionalId: "", city: "", ruleLabel: "", commissionPct: "10", flatFeeNaira: "0" });
                }
              }}
              className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-4"
            >
              <h2 className="text-sm font-extrabold uppercase tracking-wider">
                Configure Commission Rule (Global, City, or Special Professional Override)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <select
                  value={commForm.professionalId}
                  onChange={(e) => setCommForm({ ...commForm, professionalId: e.target.value })}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                >
                  <option value="">Scope: All Professionals</option>
                  {data.professionals.map((p) => (
                    <option key={p.id} value={p.id}>
                      Pro: {p.business_name} ({p.primary_city})
                    </option>
                  ))}
                </select>
                <input
                  value={commForm.city}
                  onChange={(e) => setCommForm({ ...commForm, city: e.target.value })}
                  placeholder="City (blank = Global)"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={50}
                  required
                  value={commForm.commissionPct}
                  onChange={(e) => setCommForm({ ...commForm, commissionPct: e.target.value })}
                  placeholder="Rate % (e.g. 10)"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  min={0}
                  value={commForm.flatFeeNaira}
                  onChange={(e) => setCommForm({ ...commForm, flatFeeNaira: e.target.value })}
                  placeholder="Flat Fee ₦"
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-xs font-bold disabled:opacity-50"
                >
                  Save Rule
                </button>
              </div>
            </form>
          )}

          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-[#343B44]">
              <h2 className="text-sm font-extrabold">Commission Rules ({data.commissionRules.length})</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[640px]">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 px-4">Scope</th>
                    <th className="py-2.5 px-4">Percentage</th>
                    <th className="py-2.5 px-4">Flat Fee</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Effective From</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.commissionRules.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 font-semibold">
                        {r.professional_id
                          ? `Professional Override (${r.professional_id.slice(0, 8)})`
                          : r.city
                            ? `City: ${r.city}`
                            : "Global Default"}
                        {r.rule_label ? ` — ${r.rule_label}` : ""}
                      </td>
                      <td className="py-2.5 px-4 font-bold">{(Number(r.commission_bps) / 100).toFixed(2)}%</td>
                      <td className="py-2.5 px-4">{fmtNaira(r.flat_fee_kobo)}</td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            r.is_active ? "bg-emerald-500/15 text-emerald-700" : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {r.is_active ? "Active" : "Archived"}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">{fmtDate(r.effective_from)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 space-y-2">
            <h2 className="text-sm font-extrabold">Paid &amp; Commission-Tracked Bookings ({data.paidBookings.length})</h2>
            {data.paidBookings.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No verified paid bookings recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left min-w-[680px]">
                  <thead className="text-slate-500 uppercase border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="py-2 px-3">Booking</th>
                      <th className="py-2 px-3">GMV</th>
                      <th className="py-2 px-3">EasyLife Comm</th>
                      <th className="py-2 px-3">Pro Net</th>
                      <th className="py-2 px-3">Earnings Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.paidBookings.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2 px-3 font-mono font-bold">{b.reference_code}</td>
                        <td className="py-2 px-3">{fmtNaira(b.agreed_amount_kobo)}</td>
                        <td className="py-2 px-3 text-[#E8590C] font-bold">{fmtNaira(b.platform_commission_kobo)}</td>
                        <td className="py-2 px-3 text-emerald-600 font-bold">{fmtNaira(b.professional_net_earnings_kobo)}</td>
                        <td className="py-2 px-3 uppercase font-semibold">{b.earnings_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: HYBRID PAYMENTS, DIRECT OBLIGATIONS & FIFO RECOVERY        */}
      {/* ================================================================= */}
      {activeTab === "hybrid" && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 dark:border-[#343B44] bg-white dark:bg-[#252A30] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Hybrid Payment &amp; Commission Collection Accounting
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Direct booking GMV, unpaid commission obligations, wallet top-ups, and Paystack split pro settlements are strictly separated from EasyLife recognised platform revenue.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 block">Online Booking GMV</span>
                <span className="text-base font-black text-slate-900 dark:text-white">
                  {fmtNaira(s.online_booking_gmv_kobo ?? s.booking_gmv_kobo)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 block">Direct Booking GMV</span>
                <span className="text-base font-black text-slate-900 dark:text-white">
                  {fmtNaira(s.direct_booking_gmv_kobo ?? 0)}
                </span>
                <span className="text-[10px] text-slate-400 block">Not EasyLife revenue</span>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                <span className="text-emerald-700 dark:text-emerald-300 block">Collected Commissions</span>
                <span className="text-base font-black text-emerald-700 dark:text-emerald-300">
                  {fmtNaira(s.booking_commission_revenue_kobo)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                <span className="text-amber-800 dark:text-amber-300 block">Outstanding Obligations</span>
                <span className="text-base font-black text-amber-800 dark:text-amber-300">
                  {fmtNaira(s.outstanding_commission_obligations_kobo ?? data.hybridCommissions?.totals.total_commission_outstanding_kobo ?? 0)}
                </span>
                <span className="text-[10px] text-amber-700/80 dark:text-amber-300/80 block">Excluded from revenue</span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 block">Wallet Top-Ups / Splits</span>
                <span className="text-sm font-black text-slate-900 dark:text-white block">
                  {fmtNaira(s.wallet_top_ups_kobo ?? 0)} / {fmtNaira(s.pro_split_settled_kobo ?? 0)}
                </span>
                <span className="text-[10px] text-slate-400 block">Top-ups / Paystack split pros</span>
              </div>
            </div>
          </div>

          {/* Commission Obligations Table */}
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-[#343B44] flex items-center justify-between">
              <h3 className="text-sm font-extrabold">
                Direct-Payment Commission Obligations ({data.hybridCommissions?.obligations.length || 0})
              </h3>
              <span className="text-xs text-slate-500">
                Unpaid: {data.hybridCommissions?.totals.unpaid_obligations_count || 0}
              </span>
            </div>
            {!data.hybridCommissions?.obligations.length ? (
              <p className="text-xs text-slate-500 p-6 text-center">
                No direct-payment commission obligations recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left min-w-[760px]">
                  <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 uppercase">
                    <tr>
                      <th className="py-2.5 px-4">Code / Booking</th>
                      <th className="py-2.5 px-4">Professional</th>
                      <th className="py-2.5 px-4">Method</th>
                      <th className="py-2.5 px-4">Gross</th>
                      <th className="py-2.5 px-4">Due / Paid / Bal</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.hybridCommissions.obligations.map((ob: any) => (
                      <tr key={ob.id}>
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-bold">{ob.obligation_code}</div>
                          <div className="text-[11px] text-slate-400">
                            {ob.booking?.reference_code || ob.booking_id.slice(0, 8)}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-semibold">
                          {ob.professional?.business_name || ob.professional_id.slice(0, 8)}
                        </td>
                        <td className="py-2.5 px-4 capitalize">
                          {String(ob.direct_payment_method || "cash").replace(/_/g, " ")}
                        </td>
                        <td className="py-2.5 px-4 font-bold">{fmtNaira(ob.booking_gross_kobo)}</td>
                        <td className="py-2.5 px-4">
                          <div>Due: <strong>{fmtNaira(ob.commission_due_kobo)}</strong></div>
                          <div className="text-[11px] text-emerald-600">Paid: {fmtNaira(ob.commission_paid_kobo)}</div>
                          {ob.commission_outstanding_kobo > 0 && (
                            <div className="text-[11px] text-amber-600 font-bold">
                              Bal: {fmtNaira(ob.commission_outstanding_kobo)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 uppercase font-bold">
                          {String(ob.status).replace(/_/g, " ")}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex flex-wrap gap-1.5">
                            {(ob.status === "outstanding" || ob.status === "partially_collected") &&
                              capabilities.canEditFinance && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    runHybridAction(
                                      { action: "trigger_fifo_recovery", professionalId: ob.professional_id },
                                      `Executed FIFO wallet commission recovery for ${ob.professional?.business_name || "professional"}.`
                                    )
                                  }
                                  className="px-2 py-1 rounded-lg bg-[#E8590C] text-white text-[11px] font-bold"
                                >
                                  Recover Now
                                </button>
                              )}
                            {ob.status !== "waived" && ob.status !== "reversed" && capabilities.canApproveRefunds && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  const reason = window.prompt(
                                    `Enter audit reason to waive unpaid commission for ${ob.obligation_code}:`
                                  );
                                  if (!reason || reason.trim().length < 5) return;
                                  runHybridAction(
                                    { action: "waive_obligation", obligationId: ob.id, reason: reason.trim() },
                                    `Commission obligation ${ob.obligation_code} waived.`
                                  );
                                }}
                                className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold"
                              >
                                Waive
                              </button>
                            )}
                            {ob.status !== "reversed" && capabilities.canApproveRefunds && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  const reason = window.prompt(
                                    `Enter audit reason to reverse commission obligation ${ob.obligation_code}:`
                                  );
                                  if (!reason || reason.trim().length < 5) return;
                                  runHybridAction(
                                    { action: "reverse_obligation", obligationId: ob.id, reason: reason.trim() },
                                    `Commission obligation ${ob.obligation_code} reversed.`
                                  );
                                }}
                                className="px-2 py-1 rounded-lg border border-red-300 text-red-600 text-[11px] font-bold"
                              >
                                Reverse
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Direct-Payment Bookings Awaiting Confirmation / Arbitration */}
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-[#343B44]">
              <h3 className="text-sm font-extrabold">
                Direct-Payment Bookings ({data.hybridCommissions?.directBookings.length || 0}) &amp; Online Bookings ({data.hybridCommissions?.onlineBookings.length || 0})
              </h3>
            </div>
            {!data.hybridCommissions?.directBookings.length ? (
              <p className="text-xs text-slate-500 p-6 text-center">
                No direct-payment bookings recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left min-w-[680px]">
                  <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 uppercase">
                    <tr>
                      <th className="py-2.5 px-4">Booking</th>
                      <th className="py-2.5 px-4">Method</th>
                      <th className="py-2.5 px-4">Amount</th>
                      <th className="py-2.5 px-4">Dual Confirmation</th>
                      <th className="py-2.5 px-4">Commission Status</th>
                      <th className="py-2.5 px-4">Arbitration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.hybridCommissions.directBookings.map((b: any) => (
                      <tr key={b.id}>
                        <td className="py-2.5 px-4">
                          <div className="font-mono font-bold">{b.reference_code}</div>
                          <div className="text-[11px] text-slate-400 truncate max-w-[200px]">{b.title}</div>
                        </td>
                        <td className="py-2.5 px-4 capitalize">
                          {String(b.direct_payment_method || "cash").replace(/_/g, " ")}
                        </td>
                        <td className="py-2.5 px-4 font-bold">
                          {fmtNaira(b.direct_payment_amount_kobo || b.agreed_amount_kobo)}
                        </td>
                        <td className="py-2.5 px-4">
                          <div>Customer: {b.customer_payment_confirmed_at ? "✓ Confirmed" : "Pending"}</div>
                          <div>Pro: {b.pro_payment_confirmed_at ? "✓ Confirmed" : "Pending"}</div>
                        </td>
                        <td className="py-2.5 px-4 uppercase font-bold">
                          {String(b.commission_collection_status || "none").replace(/_/g, " ")}
                        </td>
                        <td className="py-2.5 px-4">
                          {b.payment_status !== "paid" && capabilities.canApproveRefunds && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runHybridAction(
                                  { action: "arbitrate_direct_payment", bookingId: b.id },
                                  `Arbitrated and settled direct-payment commission for ${b.reference_code}.`
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-[#1F2328] text-white text-[11px] font-bold"
                            >
                              Admin Settle
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: SUBSCRIPTIONS (PRO / BUSINESS / EMPLOYER)                  */}
      {/* ================================================================= */}
      {activeTab === "subscriptions" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              {["all", "professional", "business", "employer"].map((aud) => (
                <button
                  key={aud}
                  type="button"
                  onClick={() => setSubAudienceFilter(aud)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize ${
                    subAudienceFilter === aud
                      ? "bg-[#E8590C] text-white"
                      : "bg-white dark:bg-[#252A30] border border-slate-200 dark:border-slate-700"
                  }`}
                >
                  {aud === "all" ? "All Audiences" : aud}
                </button>
              ))}
            </div>
            <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
              Total Subscription Revenue: <span className="text-emerald-600">{fmtNaira(s.subscription_revenue_kobo)}</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredPlans.map((plan) => (
              <div
                key={plan.id}
                className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#E8590C]/15 text-[#E8590C]">
                      {plan.audience} • {plan.tier_slug}
                    </span>
                    <span className={`text-[11px] font-bold ${plan.is_active ? "text-emerald-600" : "text-slate-400"}`}>
                      {plan.is_active ? "Active" : "Inactive"}
                    </span>
                  </div>
                  <div className="font-extrabold text-base text-slate-900 dark:text-white">{plan.name}</div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{plan.description}</p>
                  <div className="text-xs font-bold pt-1">
                    Monthly: {fmtNaira(plan.monthly_price_kobo)} • Annual: {fmtNaira(plan.annual_price_kobo)}
                  </div>
                </div>
                {capabilities.canEditSubscriptions && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        { action: "update_subscription_plan", planId: plan.id, isActive: !plan.is_active },
                        `Plan ${plan.name} ${plan.is_active ? "deactivated" : "activated"}.`
                      )
                    }
                    className="w-full py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {plan.is_active ? "Deactivate Plan" : "Activate Plan"}
                  </button>
                )}
              </div>
            ))}
          </div>

          {capabilities.canEditSubscriptions && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await runAction(
                  { action: "create_subscription_plan", ...newPlanForm },
                  `Created subscription plan ${newPlanForm.name}.`
                );
                if (ok) {
                  setNewPlanForm({ code: "", audience: "professional", tierSlug: "starter", name: "", description: "", monthlyPriceNaira: "", annualPriceNaira: "" });
                }
              }}
              className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-3"
            >
              <h3 className="text-xs font-extrabold uppercase tracking-wider">Create Configurable Subscription Plan</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input required placeholder="Code (e.g. PRO-GOLD)" value={newPlanForm.code} onChange={(e) => setNewPlanForm({ ...newPlanForm, code: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <select value={newPlanForm.audience} onChange={(e) => setNewPlanForm({ ...newPlanForm, audience: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs">
                  <option value="professional">Professional</option>
                  <option value="business">Business</option>
                  <option value="employer">Employer</option>
                </select>
                <input required placeholder="Plan Name" value={newPlanForm.name} onChange={(e) => setNewPlanForm({ ...newPlanForm, name: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required placeholder="Description" value={newPlanForm.description} onChange={(e) => setNewPlanForm({ ...newPlanForm, description: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required type="number" min={0} placeholder="Monthly ₦" value={newPlanForm.monthlyPriceNaira} onChange={(e) => setNewPlanForm({ ...newPlanForm, monthlyPriceNaira: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required type="number" min={0} placeholder="Annual ₦" value={newPlanForm.annualPriceNaira} onChange={(e) => setNewPlanForm({ ...newPlanForm, annualPriceNaira: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
              </div>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#E8590C] text-white text-xs font-bold">
                Add Subscription Plan
              </button>
            </form>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 5: VERIFICATION REVENUE (REUSES EXISTING PAID VERIFICATION)   */}
      {/* ================================================================= */}
      {activeTab === "verification" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-slate-500">Recognised Verification Revenue (Central Ledger)</div>
              <div className="text-2xl font-extrabold text-emerald-600 mt-1">{fmtNaira(s.verification_revenue_kobo)}</div>
              <p className="text-xs text-slate-500 mt-1">
                Payment verification is strictly separated from badge approval — successful payment never auto-activates a badge.
              </p>
            </div>
            <Link
              href="/admin/paid-verifications"
              className="px-4 py-2.5 rounded-xl bg-[#E8590C] text-white text-xs font-bold shrink-0"
            >
              Open Badge Approval Queue →
            </Link>
          </div>

          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-[#343B44]">
              <h2 className="text-sm font-extrabold">Verification Payments ({data.verificationPayments.length})</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[600px]">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 px-4">Reference</th>
                    <th className="py-2.5 px-4">Category</th>
                    <th className="py-2.5 px-4">Amount</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Paid At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.verificationPayments.map((vp) => (
                    <tr key={vp.id}>
                      <td className="py-2.5 px-4 font-mono font-bold">{vp.reference}</td>
                      <td className="py-2.5 px-4 capitalize">{vp.category}</td>
                      <td className="py-2.5 px-4 font-bold">{fmtNaira(vp.paid_amount_kobo ?? vp.expected_amount_kobo)}</td>
                      <td className="py-2.5 px-4 uppercase font-bold">{vp.status}</td>
                      <td className="py-2.5 px-4 text-slate-500">{fmtDate(vp.paid_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 6: ADVERTISING & PROMOTIONAL REVENUE                          */}
      {/* ================================================================= */}
      {activeTab === "advertising" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.advertisingPackages.map((pkg) => (
              <div key={pkg.id} className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="font-extrabold text-sm">{pkg.name}</div>
                  <div className="text-xs text-slate-500">{pkg.description}</div>
                  <div className="text-xs font-bold text-[#E8590C] mt-1">
                    {fmtNaira(pkg.price_kobo)} • {pkg.duration_days} days • Sponsored Label Enabled
                  </div>
                </div>
                {capabilities.canEditAds && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        { action: "update_ad_package", packageId: pkg.id, isActive: !pkg.is_active },
                        `Ad package ${pkg.name} updated.`
                      )
                    }
                    className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold shrink-0"
                  >
                    {pkg.is_active ? "Disable" : "Enable"}
                  </button>
                )}
              </div>
            ))}
          </div>

          {capabilities.canEditAds && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await runAction(
                  { action: "create_ad_package", ...newAdPkgForm },
                  `Advertising package ${newAdPkgForm.name} created.`
                );
                if (ok) {
                  setNewAdPkgForm({ code: "", placementType: "featured_professional", name: "", description: "", priceNaira: "", durationDays: "7" });
                }
              }}
              className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-3"
            >
              <h3 className="text-xs font-extrabold uppercase tracking-wider">Create Advertising Package</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input required placeholder="Code (e.g. AD-SVC-14D)" value={newAdPkgForm.code} onChange={(e) => setNewAdPkgForm({ ...newAdPkgForm, code: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <select value={newAdPkgForm.placementType} onChange={(e) => setNewAdPkgForm({ ...newAdPkgForm, placementType: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs">
                  <option value="featured_professional">Featured Professional</option>
                  <option value="featured_business">Featured Business</option>
                  <option value="featured_service">Featured Service</option>
                  <option value="homepage_promo">Homepage Promo</option>
                  <option value="sponsored_business_hub">Sponsored Business Hub</option>
                  <option value="featured_job">Featured Job</option>
                </select>
                <input required placeholder="Package Name" value={newAdPkgForm.name} onChange={(e) => setNewAdPkgForm({ ...newAdPkgForm, name: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required placeholder="Description" value={newAdPkgForm.description} onChange={(e) => setNewAdPkgForm({ ...newAdPkgForm, description: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required type="number" min={100} placeholder="Price ₦" value={newAdPkgForm.priceNaira} onChange={(e) => setNewAdPkgForm({ ...newAdPkgForm, priceNaira: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required type="number" min={1} max={365} placeholder="Days" value={newAdPkgForm.durationDays} onChange={(e) => setNewAdPkgForm({ ...newAdPkgForm, durationDays: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
              </div>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#E8590C] text-white text-xs font-bold">
                Add Ad Package
              </button>
            </form>
          )}

          {/* Sponsored & Featured Campaigns Moderation Queue */}
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-[#343B44] flex items-center justify-between">
              <h2 className="text-sm font-extrabold">
                Sponsored &amp; Featured Campaigns ({data.advertisingCampaigns.length})
              </h2>
              <span className="text-xs text-slate-400">Real Impressions &amp; Clicks • Admin Moderation</span>
            </div>
            {data.advertisingCampaigns.length === 0 ? (
              <p className="text-xs text-slate-500 p-6 text-center">
                No sponsored or featured campaigns submitted yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left min-w-[760px]">
                  <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 uppercase">
                    <tr>
                      <th className="py-2.5 px-4">Campaign / Ref</th>
                      <th className="py-2.5 px-4">Placement / City</th>
                      <th className="py-2.5 px-4">Amount</th>
                      <th className="py-2.5 px-4">Impressions / Clicks</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Moderation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.advertisingCampaigns.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 px-4">
                          <div className="font-bold">{c.title}</div>
                          <div className="text-[11px] font-mono text-slate-400">{c.reference_code}</div>
                        </td>
                        <td className="py-2.5 px-4 capitalize">
                          <div>{String(c.placement_type || "").replace(/_/g, " ")}</div>
                          <div className="text-[11px] text-slate-400">{c.city || "All Cities"}</div>
                        </td>
                        <td className="py-2.5 px-4 font-bold text-[#E8590C]">{fmtNaira(c.amount_kobo)}</td>
                        <td className="py-2.5 px-4">
                          <strong>{Number(c.impressions_count || 0)}</strong> impr •{" "}
                          <strong>{Number(c.clicks_count || 0)}</strong> clicks
                        </td>
                        <td className="py-2.5 px-4 uppercase font-bold">{String(c.status || "").replace(/_/g, " ")}</td>
                        <td className="py-2.5 px-4">
                          {capabilities.canEditAds && (
                            <div className="flex flex-wrap gap-1.5">
                              {c.status !== "active" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    runAction(
                                      { action: "moderate_ad_campaign", campaignId: c.id, status: "active" },
                                      `Campaign ${c.reference_code} approved and activated.`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                                >
                                  Approve
                                </button>
                              )}
                              {c.status === "active" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    runAction(
                                      { action: "moderate_ad_campaign", campaignId: c.id, status: "paused" },
                                      `Campaign ${c.reference_code} paused.`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-bold"
                                >
                                  Pause
                                </button>
                              )}
                              {c.status !== "rejected" && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    const reason = window.prompt("Optional reason for rejecting campaign:") || "";
                                    runAction(
                                      {
                                        action: "moderate_ad_campaign",
                                        campaignId: c.id,
                                        status: "rejected",
                                        reason: reason.trim() || undefined,
                                      },
                                      `Campaign ${c.reference_code} rejected.`
                                    );
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-red-300 text-red-600 text-[11px] font-bold"
                                >
                                  Reject
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB: QUALIFIED BUSINESS LEADS & PACKAGES                          */}
      {/* ================================================================= */}
      {activeTab === "leads" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(data.leadPackages || []).map((pkg) => (
              <div
                key={pkg.id}
                className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="font-extrabold text-sm">{pkg.name}</div>
                  <div className="text-xs text-slate-500">{pkg.description}</div>
                  <div className="text-xs font-bold text-[#E8590C] mt-1">
                    {fmtNaira(pkg.price_kobo)} • {pkg.leads_included} lead(s) • {pkg.validity_days}d
                  </div>
                </div>
                {capabilities.canEditFinance && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        { action: "update_lead_package", packageId: pkg.id, isActive: !pkg.is_active },
                        `Lead package ${pkg.name} updated.`
                      )
                    }
                    className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold shrink-0"
                  >
                    {pkg.is_active ? "Disable" : "Enable"}
                  </button>
                )}
              </div>
            ))}
          </div>

          {capabilities.canEditFinance && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await runAction(
                  { action: "create_lead_package", ...newLeadPkgForm },
                  `Lead package ${newLeadPkgForm.name} created.`
                );
                if (ok) {
                  setNewLeadPkgForm({
                    code: "",
                    name: "",
                    description: "",
                    packageType: "credit_pack",
                    leadsIncluded: "10",
                    priceNaira: "",
                    validityDays: "30",
                  });
                }
              }}
              className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-3"
            >
              <h3 className="text-xs font-extrabold uppercase tracking-wider">Create Lead Package</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input required placeholder="Code (e.g. LEAD-PACK-25)" value={newLeadPkgForm.code} onChange={(e) => setNewLeadPkgForm({ ...newLeadPkgForm, code: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required placeholder="Package Name" value={newLeadPkgForm.name} onChange={(e) => setNewLeadPkgForm({ ...newLeadPkgForm, name: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <select value={newLeadPkgForm.packageType} onChange={(e) => setNewLeadPkgForm({ ...newLeadPkgForm, packageType: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs">
                  <option value="credit_pack">Credit Pack</option>
                  <option value="monthly_bundle">Monthly Bundle</option>
                  <option value="pay_per_lead">Pay Per Lead</option>
                </select>
                <input required placeholder="Description" value={newLeadPkgForm.description} onChange={(e) => setNewLeadPkgForm({ ...newLeadPkgForm, description: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required type="number" min={1} placeholder="Leads Included" value={newLeadPkgForm.leadsIncluded} onChange={(e) => setNewLeadPkgForm({ ...newLeadPkgForm, leadsIncluded: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required type="number" min={100} placeholder="Price ₦" value={newLeadPkgForm.priceNaira} onChange={(e) => setNewLeadPkgForm({ ...newLeadPkgForm, priceNaira: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
              </div>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#E8590C] text-white text-xs font-bold">
                Add Lead Package
              </button>
            </form>
          )}

          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-[#343B44] flex items-center justify-between">
              <h2 className="text-sm font-extrabold">
                Qualified Business Leads ({(data.businessLeads || []).length})
              </h2>
              <span className="text-xs text-slate-400">
                Purchases: {(data.leadPurchases || []).length}
              </span>
            </div>
            {!(data.businessLeads || []).length ? (
              <p className="text-xs text-slate-500 p-6 text-center">
                No qualified business leads submitted yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left min-w-[700px]">
                  <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 uppercase">
                    <tr>
                      <th className="py-2.5 px-4">Reference</th>
                      <th className="py-2.5 px-4">Customer / Service</th>
                      <th className="py-2.5 px-4">City / Budget</th>
                      <th className="py-2.5 px-4">Score</th>
                      <th className="py-2.5 px-4">Access / Status</th>
                      <th className="py-2.5 px-4">Submitted</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(data.businessLeads || []).map((l) => (
                      <tr key={l.id}>
                        <td className="py-2.5 px-4 font-mono font-bold">{l.reference_code}</td>
                        <td className="py-2.5 px-4">
                          <div className="font-bold">{l.service_needed}</div>
                          <div className="text-[11px] text-slate-400">{l.customer_name}</div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div>{l.city}</div>
                          <div className="text-[11px] text-slate-400">
                            {l.budget_kobo ? fmtNaira(l.budget_kobo) : "Not specified"}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-bold">{l.qualification_score}/100</td>
                        <td className="py-2.5 px-4 uppercase font-semibold">
                          {l.is_unlocked ? "Unlocked" : "Locked"} • {l.delivery_status}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500">{fmtDate(l.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 7: JOB POSTING & RECRUITMENT REVENUE                          */}
      {/* ================================================================= */}
      {activeTab === "jobs" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.jobPackages.map((pkg) => (
              <div key={pkg.id} className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="font-extrabold text-sm">{pkg.name}</div>
                  <div className="text-xs text-slate-500">{pkg.description}</div>
                  <div className="text-xs font-bold text-[#E8590C] mt-1">
                    {fmtNaira(pkg.price_kobo)} • {pkg.duration_days}d • {pkg.max_posts} post(s)
                  </div>
                </div>
                {capabilities.canEditJobs && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        { action: "update_job_package", packageId: pkg.id, isActive: !pkg.is_active },
                        `Job package ${pkg.name} updated.`
                      )
                    }
                    className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold shrink-0"
                  >
                    {pkg.is_active ? "Disable" : "Enable"}
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-[#343B44]">
              <h2 className="text-sm font-extrabold">Job Vacancies &amp; Paid Promotion Status ({data.jobVacancies.length})</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[640px]">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 px-4">Job</th>
                    <th className="py-2.5 px-4">Tier</th>
                    <th className="py-2.5 px-4">Payment</th>
                    <th className="py-2.5 px-4">Featured</th>
                    <th className="py-2.5 px-4">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.jobVacancies.map((j) => (
                    <tr key={j.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-bold">{j.title}</div>
                        <div className="text-[11px] text-slate-400">{j.reference_code} • {j.city}</div>
                      </td>
                      <td className="py-2.5 px-4 uppercase font-semibold">{j.posting_tier}</td>
                      <td className="py-2.5 px-4 uppercase">{j.payment_status}</td>
                      <td className="py-2.5 px-4">{j.is_featured_job ? "⭐ Featured" : "Standard"}</td>
                      <td className="py-2.5 px-4">
                        {capabilities.canEditJobs && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAction(
                                { action: "toggle_job_featured", vacancyId: j.id, isFeatured: !j.is_featured_job },
                                `Job ${j.reference_code} featured status updated.`
                              )
                            }
                            className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold"
                          >
                            {j.is_featured_job ? "Unfeature" : "Feature"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 8: PREMIUM TOOLS & DIGITAL PRODUCTS                           */}
      {/* ================================================================= */}
      {activeTab === "tools" && (
        <div className="space-y-5">
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-900 dark:text-emerald-200">
            All existing Free Tools at <Link href="/tools" className="underline font-bold">/tools</Link> remain 100% free and functional. Only explicitly configured premium packages below require payment.
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.toolProducts.map((prod) => (
              <div key={prod.id} className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="font-extrabold text-sm">{prod.name}</div>
                  <div className="text-xs text-slate-500">{prod.description}</div>
                  <div className="text-xs font-bold text-[#E8590C] mt-1">
                    {fmtNaira(prod.price_kobo)} • {prod.pricing_model}
                  </div>
                </div>
                {capabilities.canEditFinance && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        { action: "update_tool_product", productId: prod.id, isActive: !prod.is_active },
                        `Tool package ${prod.name} updated.`
                      )
                    }
                    className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold shrink-0"
                  >
                    {prod.is_active ? "Disable" : "Enable"}
                  </button>
                )}
              </div>
            ))}
          </div>

          {capabilities.canEditFinance && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await runAction(
                  { action: "create_tool_product", ...newToolForm },
                  `Premium tool package ${newToolForm.name} created.`
                );
                if (ok) {
                  setNewToolForm({ code: "", toolSlug: "invoice_templates", name: "", description: "", pricingModel: "one_time", priceNaira: "" });
                }
              }}
              className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-3"
            >
              <h3 className="text-xs font-extrabold uppercase tracking-wider">Add Premium Tool Package</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input required placeholder="Code (e.g. TOOL-PACK-2)" value={newToolForm.code} onChange={(e) => setNewToolForm({ ...newToolForm, code: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required placeholder="Product Name" value={newToolForm.name} onChange={(e) => setNewToolForm({ ...newToolForm, name: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required type="number" min={100} placeholder="Price ₦" value={newToolForm.priceNaira} onChange={(e) => setNewToolForm({ ...newToolForm, priceNaira: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input required placeholder="Description" value={newToolForm.description} onChange={(e) => setNewToolForm({ ...newToolForm, description: e.target.value })} className="sm:col-span-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
              </div>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#E8590C] text-white text-xs font-bold">
                Add Tool Package
              </button>
            </form>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 9: REFUNDS & REVERSALS                                      */}
      {/* ================================================================= */}
      {activeTab === "refunds" && (
        <div className="space-y-5">
          {capabilities.canApproveRefunds && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await runAction(
                  { action: "process_refund", ...refundForm },
                  "Refund ledger adjustment processed (commission reversed and liabilities updated)."
                );
                if (ok) setRefundForm({ paymentTransactionId: "", amountNaira: "", reason: "" });
              }}
              className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-3"
            >
              <h2 className="text-sm font-extrabold uppercase tracking-wider">Record Authorised Refund &amp; Ledger Reversal</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  required
                  value={refundForm.paymentTransactionId}
                  onChange={(e) => setRefundForm({ ...refundForm, paymentTransactionId: e.target.value })}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                >
                  <option value="">Select verified payment transaction...</option>
                  {refundableTxs.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.reference} — {fmtNaira(Number(t.amount_kobo) - Number(t.refund_amount_kobo || 0))} remaining
                    </option>
                  ))}
                </select>
                <input
                  required
                  type="number"
                  min={1}
                  placeholder="Refund Amount ₦"
                  value={refundForm.amountNaira}
                  onChange={(e) => setRefundForm({ ...refundForm, amountNaira: e.target.value })}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <input
                  required
                  placeholder="Reason for refund"
                  value={refundForm.reason}
                  onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </div>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#E8590C] text-white text-xs font-bold">
                Process Refund Adjustment
              </button>
            </form>
          )}

          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
            <h2 className="text-sm font-extrabold mb-3">Recorded Refunds ({data.refunds.length})</h2>
            {data.refunds.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No refunds recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {data.refunds.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-mono font-bold">{r.reference}</div>
                      <div className="text-slate-500">{r.reason}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-extrabold text-red-600">{fmtNaira(r.amount_kobo)}</div>
                      <div className="text-[11px] uppercase text-slate-400">{r.status}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 10: OPERATING EXPENSES                                        */}
      {/* ================================================================= */}
      {activeTab === "expenses" && (
        <div className="space-y-5">
          {capabilities.canCreateExpenses && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await runAction(
                  { action: "create_expense", ...expForm },
                  "Operating expense recorded."
                );
                if (ok) {
                  setExpForm({ title: "", category: "operations", vendorName: "", amountNaira: "", expenseDate: new Date().toISOString().slice(0, 10), notes: "", autoApprove: true });
                }
              }}
              className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-3"
            >
              <h2 className="text-sm font-extrabold uppercase tracking-wider">Record Operating Expense</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input required placeholder="Expense Title" value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs">
                  <option value="infrastructure">Infrastructure</option>
                  <option value="marketing">Marketing</option>
                  <option value="operations">Operations</option>
                  <option value="staff">Staff</option>
                  <option value="legal_compliance">Legal &amp; Compliance</option>
                  <option value="support">Support</option>
                  <option value="office">Office</option>
                  <option value="other">Other</option>
                </select>
                <input required type="number" min={1} placeholder="Amount ₦" value={expForm.amountNaira} onChange={(e) => setExpForm({ ...expForm, amountNaira: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input placeholder="Vendor Name (optional)" value={expForm.vendorName} onChange={(e) => setExpForm({ ...expForm, vendorName: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input type="date" value={expForm.expenseDate} onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
                <input placeholder="Notes (optional)" value={expForm.notes} onChange={(e) => setExpForm({ ...expForm, notes: e.target.value })} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs" />
              </div>
              <div className="flex items-center justify-between gap-3">
                {capabilities.canApproveExpenses && (
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={expForm.autoApprove}
                      onChange={(e) => setExpForm({ ...expForm, autoApprove: e.target.checked })}
                      className="accent-[#E8590C]"
                    />
                    Approve &amp; post to central financial ledger immediately
                  </label>
                )}
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#E8590C] text-white text-xs font-bold">
                  Save Expense
                </button>
              </div>
            </form>
          )}

          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-[#343B44] flex items-center justify-between">
              <h2 className="text-sm font-extrabold">Operating Expenses ({data.expenses.length})</h2>
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                Posted Total: {fmtNaira(s.operating_expenses_kobo)}
              </span>
            </div>
            {data.expenses.length === 0 ? (
              <p className="text-xs text-slate-500 p-6 text-center">No operating expenses recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.expenses.map((ex) => (
                  <div key={ex.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-bold text-sm text-slate-900 dark:text-white">{ex.title}</div>
                      <div className="text-slate-500">
                        {ex.reference_code} • {ex.category} {ex.vendor_name ? `• ${ex.vendor_name}` : ""} • {ex.expense_date}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-extrabold text-sm">{fmtNaira(ex.amount_kobo)}</span>
                      <span className="uppercase px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 font-bold">
                        {ex.status}
                      </span>
                      {capabilities.canApproveExpenses && ex.status === "draft" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            runAction(
                              { action: "approve_expense", expenseId: ex.id },
                              `Expense ${ex.reference_code} approved and posted to central ledger.`
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-bold"
                        >
                          Approve &amp; Post
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
