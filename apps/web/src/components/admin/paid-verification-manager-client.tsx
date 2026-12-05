"use client";

import React, { useCallback, useEffect, useState } from "react";
import type {
  AdminVerificationDecision,
  PaidVerificationStatus,
  VerificationApplicationRecord,
  VerificationCategory,
  VerificationPaymentRecord,
  VerificationPricingConfig,
  VerificationStatusHistoryRecord,
} from "@easylife/shared-types";

interface EnrichedApplication extends VerificationApplicationRecord {
  applicant?: {
    id: string;
    email: string;
    full_name: string | null;
    primary_role: string;
    city?: string | null;
  } | null;
  latest_payment: VerificationPaymentRecord | null;
  payments: VerificationPaymentRecord[];
  history: VerificationStatusHistoryRecord[];
}

interface AdminSummary {
  totalApplications: number;
  awaitingReview: number;
  additionalInfoRequired: number;
  approvedActive: number;
  renewalsCount: number;
  totalRevenueKobo: number;
  totalRevenueNaira: number;
  revenueByCategoryNaira: {
    professional: number;
    business: number;
    employer: number;
  };
}

const ALL_STATUSES: Array<{ value: string; label: string }> = [
  { value: "all", label: "All Statuses" },
  { value: "under_review", label: "Under Review (Paid)" },
  { value: "additional_info_required", label: "Additional Info Required" },
  { value: "approved", label: "Approved / Verified" },
  { value: "awaiting_payment", label: "Awaiting Payment" },
  { value: "payment_failed", label: "Payment Failed" },
  { value: "rejected", label: "Rejected" },
  { value: "expired", label: "Expired" },
  { value: "suspended", label: "Suspended" },
  { value: "revoked", label: "Revoked" },
];

const PAYMENT_STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All Payments" },
  { value: "success", label: "Success (Verified)" },
  { value: "pending", label: "Pending" },
  { value: "initialized", label: "Initialized" },
  { value: "failed", label: "Failed" },
  { value: "abandoned", label: "Abandoned" },
  { value: "mismatch_rejected", label: "Mismatch Rejected" },
];

function formatNaira(kobo: number): string {
  return `₦${Math.round(Number(kobo || 0) / 100).toLocaleString("en-NG")}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-NG", { year: "numeric", month: "short", day: "numeric" });
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-NG", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusPillStyle(status: PaidVerificationStatus): string {
  switch (status) {
    case "approved":
      return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800";
    case "under_review":
      return "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800";
    case "additional_info_required":
      return "bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300 border-orange-200 dark:border-orange-800";
    case "awaiting_payment":
      return "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800";
    case "rejected":
    case "payment_failed":
    case "revoked":
      return "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300 border-red-200 dark:border-red-800";
    case "suspended":
      return "bg-amber-200 text-amber-950 dark:bg-amber-950/80 dark:text-amber-200 border-amber-300 dark:border-amber-700";
    default:
      return "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700";
  }
}

export function PaidVerificationManagerClient() {
  const [activeTab, setActiveTab] = useState<"queue" | "all" | "pricing">("queue");
  const [applications, setApplications] = useState<EnrichedApplication[]>([]);
  const [pricingConfigs, setPricingConfigs] = useState<VerificationPricingConfig[]>([]);
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);
  const [expiringSweep, setExpiringSweep] = useState(false);

  // Filters
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [renewalsOnly, setRenewalsOnly] = useState(false);

  // Selected application review state
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [decisionReason, setDecisionReason] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  // Editable pricing draft state
  const [pricingDrafts, setPricingDrafts] = useState<
    Record<
      VerificationCategory,
      { priceNaira: string; validityMonths: string; isEnabled: boolean; description: string }
    >
  >({
    professional: { priceNaira: "3000", validityMonths: "12", isEnabled: true, description: "" },
    business: { priceNaira: "7500", validityMonths: "12", isEnabled: true, description: "" },
    employer: { priceNaira: "10000", validityMonths: "12", isEnabled: true, description: "" },
  });
  const [savingCategory, setSavingCategory] = useState<VerificationCategory | null>(null);

  const fetchApplications = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (categoryFilter !== "all") qs.set("category", categoryFilter);
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (paymentStatusFilter !== "all") qs.set("paymentStatus", paymentStatusFilter);
      if (search.trim()) qs.set("search", search.trim());
      if (dateFrom) qs.set("dateFrom", dateFrom);
      if (dateTo) qs.set("dateTo", dateTo);

      const res = await fetch(`/api/admin/verification/applications?${qs.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok) {
          setApplications(data.applications || []);
          setSummary(data.summary || null);
          if (Array.isArray(data.pricingConfigs)) {
            setPricingConfigs(data.pricingConfigs);
            const nextDrafts: any = {};
            for (const cfg of data.pricingConfigs as VerificationPricingConfig[]) {
              nextDrafts[cfg.category] = {
                priceNaira: String(Math.round(Number(cfg.price_kobo) / 100)),
                validityMonths: String(cfg.validity_months),
                isEnabled: Boolean(cfg.is_enabled),
                description: cfg.description || "",
              };
            }
            setPricingDrafts((prev) => ({ ...prev, ...nextDrafts }));
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, statusFilter, paymentStatusFilter, search, dateFrom, dateTo]);

  useEffect(() => {
    fetchApplications();
  }, [fetchApplications]);

  const visibleApplications = applications.filter((app) => {
    if (renewalsOnly && !app.is_renewal) return false;
    if (activeTab === "queue") {
      return app.status === "under_review" || app.status === "additional_info_required";
    }
    return true;
  });

  const selectedApp =
    applications.find((a) => a.id === selectedAppId) || visibleApplications[0] || null;

  useEffect(() => {
    if (selectedApp) {
      setAdminNotes(selectedApp.admin_notes || "");
    }
  }, [selectedApp?.id]);

  const handleDecision = async (decision: AdminVerificationDecision) => {
    if (!selectedApp) return;

    const needsReason =
      decision === "reject" ||
      decision === "request_info" ||
      decision === "suspend" ||
      decision === "reinstate" ||
      decision === "revoke";

    if (needsReason && decisionReason.trim().length < 3) {
      setFeedback({
        type: "error",
        text: `Please enter a clear reason or message before clicking "${decision.replace(/_/g, " ")}".`,
      });
      return;
    }

    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/verification/applications/${encodeURIComponent(selectedApp.id)}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            reason: decisionReason.trim() || undefined,
            adminNotes: adminNotes.trim() || undefined,
          }),
        }
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setDecisionReason("");
        setFeedback({
          type: "success",
          text: `Application ${selectedApp.reference_code} updated to "${String(data.status || decision).replace(/_/g, " ")}". Action logged in audit trail.`,
        });
        await fetchApplications();
      } else {
        setFeedback({
          type: "error",
          text: data?.message || data?.error || "Could not complete decision.",
        });
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleReconcileAll = async () => {
    setReconciling(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/verification/payments/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ limit: 30 }),
      });
      const data = await res.json().catch(() => null);
      await fetchApplications();
      if (res.ok && data?.ok) {
        setFeedback({
          type: "success",
          text: `Paystack reconciliation checked ${data.checked} pending payment(s); ${data.updated} updated.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: data?.error || "Reconciliation failed.",
        });
      }
    } finally {
      setReconciling(false);
    }
  };

  const handleRunExpirySweep = async () => {
    setExpiringSweep(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/cron/verification-expiry", {
        method: "POST",
      });
      const data = await res.json().catch(() => null);
      await fetchApplications();
      if (res.ok && data?.ok) {
        setFeedback({
          type: "success",
          text: `Expiry sweep complete: ${data.expiredCount} verification(s) marked expired and ${data.upcomingRemindersSent} upcoming-expiry reminder(s) dispatched.`,
        });
      } else {
        setFeedback({
          type: "error",
          text: data?.error || "Could not run expiry sweep.",
        });
      }
    } finally {
      setExpiringSweep(false);
    }
  };

  const handleSavePricing = async (category: VerificationCategory) => {
    const draft = pricingDrafts[category];
    if (!draft) return;

    const priceNaira = Number(draft.priceNaira);
    const validityMonths = parseInt(draft.validityMonths, 10);

    if (!Number.isFinite(priceNaira) || priceNaira < 100) {
      setFeedback({ type: "error", text: "Fee must be at least ₦100." });
      return;
    }
    if (!Number.isFinite(validityMonths) || validityMonths < 1 || validityMonths > 60) {
      setFeedback({ type: "error", text: "Validity period must be between 1 and 60 months." });
      return;
    }

    setSavingCategory(category);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/verification/pricing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          priceNaira,
          validityMonths,
          isEnabled: draft.isEnabled,
          description: draft.description,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setFeedback({
          type: "success",
          text: `Saved ${category} verification pricing (₦${priceNaira.toLocaleString("en-NG")} / ${validityMonths} months / ${draft.isEnabled ? "Enabled" : "Disabled"}).`,
        });
        await fetchApplications();
      } else {
        setFeedback({
          type: "error",
          text: data?.message || data?.error || "Failed to update pricing configuration.",
        });
      }
    } finally {
      setSavingCategory(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI & Revenue Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Awaiting Review
          </span>
          <p className="text-2xl font-black text-blue-600 dark:text-blue-400 mt-1">
            {summary?.awaitingReview ?? 0}
          </p>
          <span className="text-[11px] text-slate-400">Newly paid applications</span>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Active Verified
          </span>
          <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
            {summary?.approvedActive ?? 0}
          </p>
          <span className="text-[11px] text-slate-400">Admin-approved badges</span>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Total Applications
          </span>
          <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            {summary?.totalApplications ?? 0}
          </p>
          <span className="text-[11px] text-slate-400">
            {summary?.renewalsCount ?? 0} renewal(s)
          </span>
        </div>

        <div className="col-span-2 rounded-2xl border border-[#E8590C]/30 bg-[#FCEBDD]/50 dark:bg-[#1F2328] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#E8590C]">
              Verified Verification Revenue
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleReconcileAll}
                disabled={reconciling}
                className="text-[11px] font-bold text-[#E8590C] hover:underline disabled:opacity-50 cursor-pointer"
              >
                {reconciling ? "Reconciling..." : "↻ Reconcile Pending"}
              </button>
              <button
                type="button"
                onClick={handleRunExpirySweep}
                disabled={expiringSweep}
                className="text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-[#E8590C] hover:underline disabled:opacity-50 cursor-pointer"
              >
                {expiringSweep ? "Processing Expiries..." : "⏱ Run Expiry Sweep"}
              </button>
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
            ₦{(summary?.totalRevenueNaira ?? 0).toLocaleString("en-NG")}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400 mt-1">
            <span>Pro: ₦{(summary?.revenueByCategoryNaira.professional ?? 0).toLocaleString("en-NG")}</span>
            <span>Business: ₦{(summary?.revenueByCategoryNaira.business ?? 0).toLocaleString("en-NG")}</span>
            <span>Employer: ₦{(summary?.revenueByCategoryNaira.employer ?? 0).toLocaleString("en-NG")}</span>
          </div>
        </div>
      </div>

      {/* Feedback Alert */}
      {feedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${
            feedback.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
              : "bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-[#2E343B] pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("queue")}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
            activeTab === "queue"
              ? "bg-[#E8590C] text-white"
              : "bg-white dark:bg-[#1F2328] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#2E343B]"
          }`}
        >
          Paid Review Queue ({(summary?.awaitingReview ?? 0) + (summary?.additionalInfoRequired ?? 0)})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("all")}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
            activeTab === "all"
              ? "bg-[#E8590C] text-white"
              : "bg-white dark:bg-[#1F2328] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#2E343B]"
          }`}
        >
          All Applications &amp; Renewals ({applications.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("pricing")}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
            activeTab === "pricing"
              ? "bg-[#E8590C] text-white"
              : "bg-white dark:bg-[#1F2328] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#2E343B]"
          }`}
        >
          Pricing &amp; Validity Settings
        </button>
      </div>

      {/* TAB 3: PRICING & VALIDITY CONFIGURATION */}
      {activeTab === "pricing" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {(["professional", "business", "employer"] as VerificationCategory[]).map((cat) => {
            const cfg = pricingConfigs.find((c) => c.category === cat);
            const draft = pricingDrafts[cat];
            const isSaving = savingCategory === cat;

            return (
              <div
                key={cat}
                className="rounded-2xl border border-slate-200 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] p-5 space-y-4 shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#E8590C]">
                      {cat}
                    </span>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {cfg?.display_name || `Verified ${cat}`}
                    </h3>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.isEnabled}
                      onChange={(e) =>
                        setPricingDrafts((prev) => ({
                          ...prev,
                          [cat]: { ...prev[cat], isEnabled: e.target.checked },
                        }))
                      }
                      className="h-4 w-4 rounded accent-[#E8590C]"
                    />
                    <span className={draft.isEnabled ? "text-emerald-600" : "text-slate-400"}>
                      {draft.isEnabled ? "Enabled" : "Disabled"}
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Fee (₦ NGN)
                    </label>
                    <input
                      type="number"
                      min={100}
                      step={100}
                      value={draft.priceNaira}
                      onChange={(e) =>
                        setPricingDrafts((prev) => ({
                          ...prev,
                          [cat]: { ...prev[cat], priceNaira: e.target.value },
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#15181C] text-sm font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Validity (Months)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={draft.validityMonths}
                      onChange={(e) =>
                        setPricingDrafts((prev) => ({
                          ...prev,
                          [cat]: { ...prev[cat], validityMonths: e.target.value },
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#15181C] text-sm font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Programme Description
                  </label>
                  <textarea
                    rows={2}
                    value={draft.description}
                    onChange={(e) =>
                      setPricingDrafts((prev) => ({
                        ...prev,
                        [cat]: { ...prev[cat], description: e.target.value },
                      }))
                    }
                    className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#15181C] text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSavePricing(cat)}
                  className="w-full py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  {isSaving ? "Saving Configuration..." : `Save ${cat} Pricing`}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          {/* Search & Filters Bar */}
          <div className="rounded-2xl border border-slate-200 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 overflow-hidden">
            <div className="sm:col-span-2 lg:col-span-4 min-w-0">
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Search Applications
              </label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, email, ref code, or Paystack ref..."
                className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#15181C] text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div className="lg:col-span-2 min-w-0">
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Category
              </label>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#15181C] text-xs text-slate-900 dark:text-white"
              >
                <option value="all">All Categories</option>
                <option value="professional">Professional</option>
                <option value="business">Business</option>
                <option value="employer">Employer</option>
              </select>
            </div>

            <div className="lg:col-span-3 min-w-0">
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Application Status
              </label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#15181C] text-xs text-slate-900 dark:text-white"
              >
                {ALL_STATUSES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3 min-w-0">
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Payment Status
              </label>
              <select
                value={paymentStatusFilter}
                onChange={(e) => setPaymentStatusFilter(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#15181C] text-xs text-slate-900 dark:text-white"
              >
                {PAYMENT_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-6 min-w-0">
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                Date Range
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  aria-label="Filter from date"
                  className="w-full min-w-0 h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#15181C] text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  aria-label="Filter to date"
                  className="w-full min-w-0 h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#15181C] text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-end justify-between gap-2 pt-2 lg:pt-0 lg:pb-1.5 border-t lg:border-t-0 border-slate-100 dark:border-slate-800">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={renewalsOnly}
                  onChange={(e) => setRenewalsOnly(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#E8590C]"
                />
                <span>Show Renewal Applications Only</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setCategoryFilter("all");
                  setStatusFilter("all");
                  setPaymentStatusFilter("all");
                  setDateFrom("");
                  setDateTo("");
                  setRenewalsOnly(false);
                }}
                className="text-xs font-semibold text-[#E8590C] hover:underline cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          </div>

          {/* Master-Detail Split Layout */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Applications List */}
            <div className="xl:col-span-5 space-y-2.5">
              {loading ? (
                <div className="p-8 text-center rounded-2xl border border-slate-200 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs text-slate-500">
                  Loading verification applications...
                </div>
              ) : visibleApplications.length === 0 ? (
                <div className="p-8 text-center rounded-2xl border border-dashed border-slate-300 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] space-y-1">
                  <p className="text-sm font-bold text-slate-800 dark:text-white">
                    No verification applications match your current view
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeTab === "queue"
                      ? "Newly paid applications awaiting administrator review will appear here."
                      : "Adjust your filters or check back when users submit applications."}
                  </p>
                </div>
              ) : (
                visibleApplications.map((app) => {
                  const isSelected = selectedApp?.id === app.id;
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => {
                        setSelectedAppId(app.id);
                        setDecisionReason("");
                        setFeedback(null);
                      }}
                      className={`w-full text-left rounded-2xl border p-4 transition cursor-pointer ${
                        isSelected
                          ? "border-[#E8590C] bg-[#FCEBDD]/40 dark:bg-[#E8590C]/10 ring-1 ring-[#E8590C]"
                          : "border-slate-200 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] hover:border-slate-300 dark:hover:border-slate-600"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                              {app.applicant?.full_name || app.applicant?.email || "Account"}
                            </span>
                            {app.is_renewal && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 text-[10px] font-bold uppercase">
                                Renewal
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {app.applicant?.email}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border shrink-0 ${statusPillStyle(app.status)}`}
                        >
                          {app.status.replace(/_/g, " ")}
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <span className="font-mono font-semibold">{app.reference_code}</span>
                        <span className="capitalize font-semibold text-[#E8590C]">
                          {app.category} • {formatNaira(app.fee_kobo)}
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          Payment:{" "}
                          <strong className="uppercase text-slate-600 dark:text-slate-300">
                            {app.latest_payment?.status?.replace(/_/g, " ") || "None"}
                          </strong>
                        </span>
                        <span>{formatDate(app.created_at)}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Selected Application Inspector & Decision Controls */}
            <div className="xl:col-span-7">
              {!selectedApp ? (
                <div className="rounded-2xl border border-slate-200 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] p-10 text-center text-xs text-slate-500">
                  Select a verification application from the list to inspect payment records, history, and review actions.
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] p-5 sm:p-6 space-y-6 shadow-xs">
                  {/* Header */}
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#E8590C]">
                          {selectedApp.reference_code}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-700 dark:text-slate-300">
                          {selectedApp.category}
                        </span>
                        {selectedApp.is_renewal && (
                          <span className="px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/60 text-[10px] font-bold uppercase text-purple-800 dark:text-purple-300">
                            Renewal Application
                          </span>
                        )}
                      </div>
                      <h2 className="text-lg font-extrabold text-slate-900 dark:text-white mt-1">
                        {selectedApp.applicant?.full_name || "Unnamed User"}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {selectedApp.applicant?.email} • Primary Role:{" "}
                        <strong className="capitalize">{selectedApp.applicant?.primary_role}</strong>
                        {selectedApp.applicant?.city ? ` • ${selectedApp.applicant.city}` : ""}
                      </p>
                    </div>

                    <div className="flex flex-col items-start sm:items-end gap-1">
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-bold uppercase border ${statusPillStyle(selectedApp.status)}`}
                      >
                        {selectedApp.status.replace(/_/g, " ")}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        Badge Active: {selectedApp.is_badge_active ? "YES" : "NO"}
                      </span>
                    </div>
                  </div>

                  {/* Key Dates & Applicant Notes */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-[#15181C] rounded-xl p-3.5 border border-slate-200 dark:border-[#2E343B]">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Fee</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {formatNaira(selectedApp.fee_kobo)} ({selectedApp.currency_code})
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Validity</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {selectedApp.validity_months} months
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Activated</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {formatDate(selectedApp.activated_at)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Expires</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {formatDate(selectedApp.expires_at)}
                      </span>
                    </div>
                  </div>

                  {selectedApp.application_notes && (
                    <div className="text-xs space-y-1">
                      <span className="font-bold uppercase text-[11px] text-slate-500">
                        Applicant Note
                      </span>
                      <p className="p-3 rounded-xl bg-slate-50 dark:bg-[#15181C] border border-slate-200 dark:border-[#2E343B] text-slate-700 dark:text-slate-200">
                        {selectedApp.application_notes}
                      </p>
                    </div>
                  )}

                  {/* Written Additional-Info Q&A */}
                  {(selectedApp.additional_info_request || selectedApp.additional_info_response) && (
                    <div className="rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50/50 dark:bg-orange-950/30 p-4 space-y-2 text-xs">
                      <span className="font-bold uppercase text-[11px] text-[#E8590C] block">
                        Written Clarification Thread
                      </span>
                      {selectedApp.additional_info_request && (
                        <div>
                          <span className="font-semibold text-slate-600 dark:text-slate-300">
                            Admin Request ({formatDateTime(selectedApp.additional_info_requested_at)}):
                          </span>
                          <p className="text-slate-900 dark:text-white mt-0.5">
                            {selectedApp.additional_info_request}
                          </p>
                        </div>
                      )}
                      {selectedApp.additional_info_response && (
                        <div className="pt-2 border-t border-orange-200 dark:border-orange-800">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            Applicant Response ({formatDateTime(selectedApp.additional_info_responded_at)}):
                          </span>
                          <p className="text-slate-900 dark:text-white mt-0.5">
                            {selectedApp.additional_info_response}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Payment Records */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Paystack Payment Records ({selectedApp.payments.length})
                    </h3>
                    {selectedApp.payments.length === 0 ? (
                      <p className="text-xs text-slate-400">No payment attempts recorded yet.</p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#2E343B]">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-[#15181C] text-[10px] uppercase font-bold text-slate-500">
                            <tr>
                              <th className="px-3 py-2">Reference</th>
                              <th className="px-3 py-2">Expected / Paid</th>
                              <th className="px-3 py-2">Status</th>
                              <th className="px-3 py-2">Paid At</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {selectedApp.payments.map((p) => (
                              <tr key={p.id}>
                                <td className="px-3 py-2 font-mono text-[11px] text-slate-900 dark:text-white">
                                  {p.reference}
                                  {p.mismatch_reason && (
                                    <span className="block text-[10px] text-red-600 font-sans">
                                      {p.mismatch_reason}
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2 font-semibold">
                                  {formatNaira(p.expected_amount_kobo)} /{" "}
                                  {p.paid_amount_kobo != null ? formatNaira(p.paid_amount_kobo) : "—"}
                                </td>
                                <td className="px-3 py-2 uppercase font-bold text-[10px]">
                                  {p.status.replace(/_/g, " ")}
                                </td>
                                <td className="px-3 py-2 text-slate-500">
                                  {formatDateTime(p.paid_at || p.created_at)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Administrator Decision Controls */}
                  <div className="rounded-xl border border-slate-200 dark:border-[#2E343B] bg-slate-50 dark:bg-[#15181C] p-4 space-y-4">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      Administrator Review &amp; Governance Actions
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Decision Reason / Clarification Prompt
                        </label>
                        <textarea
                          rows={2}
                          value={decisionReason}
                          onChange={(e) => setDecisionReason(e.target.value)}
                          placeholder="Required for reject, request info, suspend, reinstate, or revoke..."
                          className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Internal Review Notes (Admin Only)
                        </label>
                        <textarea
                          rows={2}
                          value={adminNotes}
                          onChange={(e) => setAdminNotes(e.target.value)}
                          placeholder="Private internal notes logged for admin audit..."
                          className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2.5">
                      {(selectedApp.status === "under_review" ||
                        selectedApp.status === "additional_info_required") && (
                        <>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleDecision("approve")}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                          >
                            ✓ Approve &amp; Activate Verification
                          </button>

                          {selectedApp.status === "under_review" && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleDecision("request_info")}
                              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                            >
                              Request Written Info
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleDecision("reject")}
                            className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                          >
                            ✕ Reject Application
                          </button>
                        </>
                      )}

                      {selectedApp.status === "approved" && (
                        <>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleDecision("suspend")}
                            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                          >
                            Suspend Verification
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleDecision("revoke")}
                            className="px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                          >
                            Revoke Permanently
                          </button>
                        </>
                      )}

                      {selectedApp.status === "suspended" && (
                        <>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleDecision("reinstate")}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                          >
                            Reinstate Verification
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleDecision("revoke")}
                            className="px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                          >
                            Revoke Permanently
                          </button>
                        </>
                      )}

                      {(selectedApp.status === "awaiting_payment" ||
                        selectedApp.status === "payment_failed") && (
                        <p className="text-xs text-slate-500 italic">
                          Approval is disabled until a verified Paystack payment moves this application to Under Review.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Immutable Application History */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Verification Audit History ({selectedApp.history.length})
                    </h3>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-[#2E343B]">
                      {selectedApp.history.map((h) => (
                        <div
                          key={h.id}
                          className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs"
                        >
                          <div>
                            <span className="font-bold text-slate-900 dark:text-white capitalize">
                              {h.from_status ? `${h.from_status.replace(/_/g, " ")} → ` : ""}
                              {h.to_status.replace(/_/g, " ")}
                            </span>
                            {h.reason && (
                              <span className="text-slate-600 dark:text-slate-300 ml-2">
                                ({h.reason})
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400 shrink-0">
                            {h.actor_role || "system"} • {formatDateTime(h.created_at)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
