"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import type {
  PaidVerificationStatus,
  VerificationApplicationRecord,
  VerificationCategory,
  VerificationPaymentRecord,
  VerificationPricingConfig,
  VerificationStatusHistoryRecord,
} from "@easylife/shared-types";
import {
  RevenueStreamPausedBanner,
  useRevenueStreamStatuses,
} from "@/components/finance/revenue-stream-status-banner";

export interface VerificationSummaryPayload {
  eligible: boolean;
  primaryRole: string;
  category: VerificationCategory | null;
  pricing: VerificationPricingConfig | null;
  effectiveStatus: PaidVerificationStatus;
  isBadgeActive: boolean;
  activeApplication: VerificationApplicationRecord | null;
  latestApplication: VerificationApplicationRecord | null;
  applications: VerificationApplicationRecord[];
  payments: VerificationPaymentRecord[];
  history: VerificationStatusHistoryRecord[];
}

interface GetVerifiedPanelProps {
  initialSummary?: VerificationSummaryPayload | null;
  portalLabel?: string;
}

const STATUS_META: Record<
  PaidVerificationStatus,
  { label: string; pillClass: string; summary: string }
> = {
  not_applied: {
    label: "Not Applied",
    pillClass:
      "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700",
    summary:
      "Your account is not yet enrolled in EasyLife's annual Paid Verification programme.",
  },
  awaiting_payment: {
    label: "Awaiting Payment",
    pillClass:
      "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
    summary:
      "Your verification application has been created and is waiting for Paystack payment confirmation.",
  },
  payment_failed: {
    label: "Payment Failed",
    pillClass:
      "bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800",
    summary:
      "Your last verification payment did not complete. You can safely retry payment below.",
  },
  under_review: {
    label: "Under Review",
    pillClass:
      "bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
    summary:
      "Payment confirmed! An EasyLife administrator is now reviewing your application. Payment alone does not activate your verification badge.",
  },
  additional_info_required: {
    label: "Additional Information Required",
    pillClass:
      "bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800",
    summary:
      "An EasyLife administrator asked for a brief written clarification before completing your review. No documents are required.",
  },
  approved: {
    label: "Approved / Verified",
    pillClass:
      "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
    summary:
      "Your account has been approved by an EasyLife administrator for EasyLife's Paid Verification programme.",
  },
  rejected: {
    label: "Rejected",
    pillClass:
      "bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800",
    summary:
      "Your verification application was not approved. Review the administrator's reason below before applying again.",
  },
  expired: {
    label: "Expired",
    pillClass:
      "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    summary:
      "Your 12-month verification period has ended. Renew below to submit for administrator renewal approval.",
  },
  suspended: {
    label: "Suspended",
    pillClass:
      "bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800",
    summary:
      "Your verification is temporarily suspended by an administrator. Review the reason below.",
  },
  revoked: {
    label: "Revoked",
    pillClass:
      "bg-red-100 text-red-900 border-red-300 dark:bg-red-950/70 dark:text-red-200 dark:border-red-800",
    summary:
      "Your verification status was revoked by platform administration.",
  },
};

const BENEFITS_BY_CATEGORY: Record<VerificationCategory, string[]> = {
  professional: [
    "Shows customers your account completed EasyLife's paid verification review.",
    "Helps your professional profile stand out when customers compare quotes.",
    "Valid for 12 months from administrator approval with easy renewal.",
    "Simple process — no mandatory identity cards, certificates, or photo uploads.",
  ],
  business: [
    "Highlights your Business Hub listing as an EasyLife Verified Business.",
    "Builds stronger customer confidence when browsing local businesses and deals.",
    "Valid for 12 months from administrator approval with straightforward renewal.",
    "No mandatory document or certificate uploads required.",
  ],
  employer: [
    "Identifies your hiring account as an EasyLife Verified Employer.",
    "Gives job seekers greater confidence when applying to your vacancies.",
    "Valid for 12 months from administrator approval with straightforward renewal.",
    "No mandatory document uploads required — admin review is quick and transparent.",
  ],
};

function formatNaira(kobo: number): string {
  return `₦${Math.round(Number(kobo || 0) / 100).toLocaleString("en-NG")}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-NG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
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

export function GetVerifiedPanel({
  initialSummary = null,
  portalLabel,
}: GetVerifiedPanelProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { isStreamEnabled } = useRevenueStreamStatuses();
  const isVerificationStreamEnabled = isStreamEnabled("verification_payment");

  const [summary, setSummary] = useState<VerificationSummaryPayload | null>(initialSummary);
  const [loading, setLoading] = useState(!initialSummary);
  const [submitting, setSubmitting] = useState(false);
  const [verifyingRef, setVerifyingRef] = useState(false);
  const [applicationNotes, setApplicationNotes] = useState("");
  const [clarificationText, setClarificationText] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  const loadSummary = useCallback(async () => {
    try {
      const res = await fetch("/api/verification/status", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        if (json?.ok) {
          setSummary(json);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialSummary) {
      loadSummary();
    }
  }, [initialSummary, loadSummary]);

  // Automatically verify Paystack payment when returning with ?verification_ref=...
  useEffect(() => {
    const refParam = searchParams.get("verification_ref") || searchParams.get("reference");
    if (!refParam || !refParam.toUpperCase().startsWith("EL-VER-")) return;

    let cancelled = false;
    setVerifyingRef(true);
    setFeedback({
      type: "info",
      message: `Confirming Paystack payment (${refParam}) with EasyLife servers...`,
    });

    fetch(`/api/verification/payments/verify?reference=${encodeURIComponent(refParam)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && data?.ok) {
          setFeedback({
            type: "success",
            message:
              data.message ||
              "Payment verified! Your application is now Under Review by EasyLife administrators.",
          });
        } else {
          setFeedback({
            type: "error",
            message:
              data?.message ||
              data?.error ||
              "Could not confirm payment yet. Click 'Check Payment Status' to re-check.",
          });
        }
        await loadSummary();
        // Remove query param cleanly so reload doesn't re-trigger
        router.replace(`${pathname}#get-verified`, { scroll: false });
      })
      .catch(() => {
        if (!cancelled) {
          setFeedback({
            type: "error",
            message: "Network error while verifying payment. Please use 'Check Payment Status'.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setVerifyingRef(false);
      });

    return () => {
      cancelled = true;
    };
  }, [searchParams, loadSummary, router, pathname]);

  const handleStartPayment = async (isRenewal: boolean) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/verification/payments/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isRenewal,
          applicationNotes: applicationNotes.trim() || undefined,
          callbackUrl: `${window.location.origin}${pathname}`,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.authorizationUrl) {
        setFeedback({
          type: "error",
          message:
            data?.message ||
            data?.error ||
            "Could not initialize Paystack checkout. Please try again.",
        });
        await loadSummary();
        return;
      }

      setFeedback({
        type: "info",
        message: `Redirecting you to Paystack secure checkout (${data.paymentReference})...`,
      });
      window.location.href = data.authorizationUrl;
    } catch {
      setFeedback({
        type: "error",
        message: "Unable to connect to payment server. Please check your internet connection.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReconcilePending = async () => {
    setVerifyingRef(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/verification/payments/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => null);
      await loadSummary();
      if (res.ok && data?.ok) {
        setFeedback({
          type: data.updated > 0 ? "success" : "info",
          message:
            data.updated > 0
              ? "Payment status updated from Paystack."
              : "Checked with Paystack — no completed pending payments found yet.",
        });
      } else {
        setFeedback({
          type: "error",
          message: data?.error || "Could not reconcile payment status right now.",
        });
      }
    } finally {
      setVerifyingRef(false);
    }
  };

  const handleSubmitClarification = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetApp = summary?.latestApplication;
    if (!targetApp) return;

    if (clarificationText.trim().length < 5) {
      setFeedback({
        type: "error",
        message: "Please write a clear response (at least 5 characters).",
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/verification/additional-info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: targetApp.id,
          response: clarificationText.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setClarificationText("");
        setFeedback({
          type: "success",
          message:
            "Your written clarification has been submitted. Your application is back Under Review.",
        });
        await loadSummary();
      } else {
        setFeedback({
          type: "error",
          message: data?.message || data?.error || "Could not submit your response.",
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <section
        id="get-verified"
        className="rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] p-6 shadow-xs animate-pulse"
      >
        <div className="h-5 w-44 bg-slate-200 dark:bg-slate-700 rounded mb-3" />
        <div className="h-4 w-3/4 bg-slate-100 dark:bg-slate-800 rounded" />
      </section>
    );
  }

  if (!summary || !summary.eligible || !summary.category || !summary.pricing) {
    return null;
  }

  const { category, pricing, effectiveStatus, activeApplication, latestApplication, payments, history } =
    summary;
  const statusInfo = STATUS_META[effectiveStatus] || STATUS_META.not_applied;
  const benefits = BENEFITS_BY_CATEGORY[category];
  const latestPayment = payments[0] || null;
  const activePendingRenewal =
    activeApplication &&
    summary.applications.find(
      (a) =>
        a.is_renewal &&
        a.id !== activeApplication.id &&
        (a.status === "awaiting_payment" ||
          a.status === "under_review" ||
          a.status === "additional_info_required")
    );
  const hasPendingPayment = payments.some(
    (p) => p.status === "initialized" || p.status === "pending"
  );
  const canStartNewApplication =
    pricing.is_enabled &&
    (effectiveStatus === "not_applied" ||
      effectiveStatus === "payment_failed" ||
      effectiveStatus === "rejected");
  const canContinueUnpaid =
    pricing.is_enabled && effectiveStatus === "awaiting_payment";
  const canRenew =
    pricing.is_enabled &&
    (effectiveStatus === "approved" || effectiveStatus === "expired") &&
    !summary.applications.some(
      (a) =>
        a.is_renewal &&
        (a.status === "under_review" || a.status === "additional_info_required")
    );

  return (
    <section
      id="get-verified"
      className="rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] shadow-xs overflow-hidden"
    >
      {/* Top Header Strip */}
      <div className="bg-[#1F2328] text-white px-5 sm:px-6 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[#E8590C] text-white">
              Get Verified
            </span>
            <span className="text-xs font-semibold text-slate-300">
              {portalLabel || pricing.display_name}
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
            {pricing.display_name} Programme
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
            Stand out across EasyLife with an administrator-approved verification badge. Simple online payment via Paystack — no document uploads required.
          </p>
        </div>

        <div className="flex flex-col items-start sm:items-end justify-between gap-1 shrink-0 bg-white/5 border border-white/10 rounded-xl px-4 py-3 w-full sm:w-auto">
          <span className="text-[11px] uppercase tracking-wider text-slate-300 font-semibold">
            Annual Verification Fee
          </span>
          <span className="text-2xl font-black text-white">
            {formatNaira(pricing.price_kobo)}
          </span>
          <span className="text-xs text-[#FDBA74] font-semibold">
            Valid for {pricing.validity_months} months from approval
          </span>
        </div>
      </div>

      {/* Main Content Body */}
      <div className="p-5 sm:p-6 space-y-6">
        {/* Feedback Alert */}
        {feedback && (
          <div
            role="status"
            className={`p-4 rounded-xl border text-xs sm:text-sm font-medium ${
              feedback.type === "success"
                ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
                : feedback.type === "error"
                ? "bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"
                : "bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200"
            }`}
          >
            {feedback.message}
          </div>
        )}

        {/* Current Status & Dates Overview */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#4A525C] dark:text-[#C3C8CF]">
                Verification Status
              </span>
              <span
                className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border ${statusInfo.pillClass}`}
              >
                {statusInfo.label}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#1F2328] dark:text-[#FAF7F3] leading-relaxed">
              {statusInfo.summary}
            </p>

            {latestApplication && (
              <div className="pt-2 border-t border-[#E6E0D8] dark:border-[#2E343B] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="block text-[11px] text-[#64748B]">Application Ref</span>
                  <span className="font-mono font-bold text-[#1F2328] dark:text-white break-all">
                    {latestApplication.reference_code}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#64748B]">Category</span>
                  <span className="font-semibold text-[#1F2328] dark:text-white capitalize">
                    {pricing.display_name}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#64748B]">Activated Date</span>
                  <span className="font-semibold text-[#1F2328] dark:text-white">
                    {formatDate(activeApplication?.activated_at || latestApplication.activated_at)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#64748B]">Expiry Date</span>
                  <span className="font-semibold text-[#1F2328] dark:text-white">
                    {formatDate(activeApplication?.expires_at || latestApplication.expires_at)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Programme Benefits Card */}
          <div className="rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#E8590C]">
              Why Get Verified
            </h3>
            <ul className="space-y-2 text-xs text-[#4A525C] dark:text-[#C3C8CF]">
              {benefits.map((b, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold mt-0.5">✓</span>
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Early Renewal Active Status Notice (keeps current active badge visible while renewal is under review) */}
        {activeApplication && activePendingRenewal && (
          <div className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 p-4 text-xs sm:text-sm text-sky-900 dark:text-sky-200 space-y-1">
            <p className="font-bold">
              Active Verification Remains Valid Until {formatDate(activeApplication.expires_at)}
            </p>
            <p>
              Your early renewal application (
              <span className="font-mono font-semibold">{activePendingRenewal.reference_code}</span>) is currently{" "}
              <strong className="uppercase">{activePendingRenewal.status.replace(/_/g, " ")}</strong>. Upon administrator approval, your new validity period will extend automatically from {formatDate(activeApplication.expires_at)}.
            </p>
          </div>
        )}

        {/* Administrator Decision Reasons (Rejection / Suspension / Revocation) */}
        {latestApplication?.rejection_reason && effectiveStatus === "rejected" && (
          <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-4 text-xs sm:text-sm text-red-900 dark:text-red-200 space-y-1">
            <p className="font-bold">Administrator Decision Note (Not Approved)</p>
            <p>{latestApplication.rejection_reason}</p>
          </div>
        )}

        {latestApplication?.suspension_reason && effectiveStatus === "suspended" && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-4 text-xs sm:text-sm text-amber-900 dark:text-amber-200 space-y-1">
            <p className="font-bold">Suspension Reason</p>
            <p>{latestApplication.suspension_reason}</p>
          </div>
        )}

        {latestApplication?.revocation_reason && effectiveStatus === "revoked" && (
          <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/60 p-4 text-xs sm:text-sm text-red-900 dark:text-red-200 space-y-1">
            <p className="font-bold">Revocation Reason</p>
            <p>{latestApplication.revocation_reason}</p>
          </div>
        )}

        {/* Additional Information Request & Written Clarification Form (NO document uploads!) */}
        {effectiveStatus === "additional_info_required" && latestApplication && (
          <form
            onSubmit={handleSubmitClarification}
            className="rounded-xl border-2 border-orange-300 dark:border-orange-700 bg-orange-50/70 dark:bg-orange-950/30 p-5 space-y-4"
          >
            <div className="space-y-1">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#E8590C]">
                Action Required — Written Clarification Requested
              </span>
              <p className="text-sm font-bold text-[#1F2328] dark:text-white">
                Administrator Message:
              </p>
              <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] rounded-lg p-3 border border-orange-200 dark:border-orange-800">
                {latestApplication.additional_info_request}
              </p>
            </div>

            <div>
              <label
                htmlFor="verification-clarification-input"
                className="block text-xs font-bold text-[#1F2328] dark:text-white mb-1.5"
              >
                Your Written Response (No documents required) *
              </label>
              <textarea
                id="verification-clarification-input"
                rows={3}
                required
                minLength={5}
                maxLength={3000}
                value={clarificationText}
                onChange={(e) => setClarificationText(e.target.value)}
                placeholder="Write your clarification for the EasyLife review team..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] px-3.5 py-2.5 text-sm text-[#1F2328] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs sm:text-sm font-bold transition disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "Submitting Response..." : "Submit Written Clarification"}
            </button>
          </form>
        )}

        {/* Centralized Revenue Stream Control Paused Banner */}
        <RevenueStreamPausedBanner streamKey="verification_payment" />

        {/* Disabled Notice */}
        {!pricing.is_enabled && effectiveStatus !== "approved" && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            {pricing.description ||
              `New ${pricing.display_name} verification applications are temporarily paused by platform administrators. Please check back soon.`}
          </div>
        )}

        {/* Primary Application / Payment / Renewal Actions */}
        {(canStartNewApplication || canContinueUnpaid || canRenew) && (
          <div className="rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#1F2328] dark:text-white">
                  {canRenew
                    ? effectiveStatus === "approved"
                      ? `Renew Early — Extend ${pricing.display_name}`
                      : `Renew ${pricing.display_name}`
                    : canContinueUnpaid
                    ? "Complete Your Verification Payment"
                    : `Apply for ${pricing.display_name}`}
                </h3>
                <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
                  Fee: <strong>{formatNaira(pricing.price_kobo)}</strong> ({pricing.currency_code}) • Validity:{" "}
                  <strong>{pricing.validity_months} months</strong> from administrator approval • Paid securely via Paystack.
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="verification-optional-note"
                className="block text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF] mb-1"
              >
                Optional Note for Review Team (no documents required)
              </label>
              <input
                id="verification-optional-note"
                type="text"
                maxLength={500}
                value={applicationNotes}
                onChange={(e) => setApplicationNotes(e.target.value)}
                placeholder="Optional: briefly describe your services, business, or hiring focus"
                className="w-full h-10 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs sm:text-sm text-[#1F2328] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={submitting || verifyingRef || !isVerificationStreamEnabled}
                onClick={() => handleStartPayment(canRenew)}
                className="px-5 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs sm:text-sm font-bold transition shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {submitting
                  ? "Connecting to Paystack..."
                  : canRenew
                  ? `Renew & Pay ${formatNaira(pricing.price_kobo)} via Paystack`
                  : effectiveStatus === "payment_failed"
                  ? `Retry Payment (${formatNaira(pricing.price_kobo)}) via Paystack`
                  : canContinueUnpaid
                  ? `Pay ${formatNaira(pricing.price_kobo)} via Paystack`
                  : `Get Verified — Pay ${formatNaira(pricing.price_kobo)} via Paystack`}
              </button>

              {hasPendingPayment && (
                <button
                  type="button"
                  disabled={verifyingRef}
                  onClick={handleReconcilePending}
                  className="px-4 py-2.5 rounded-xl border border-[#1F2328] dark:border-slate-600 bg-white dark:bg-[#1F2328] text-[#1F2328] dark:text-white text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition disabled:opacity-50 cursor-pointer"
                >
                  {verifyingRef ? "Checking Paystack..." : "Check / Verify Payment Status"}
                </button>
              )}
            </div>

            <p className="text-[11px] text-[#64748B] dark:text-slate-400">
              Important: Completing Paystack payment moves your application to <strong>Under Review</strong>. An EasyLife administrator must review and approve your application before verification becomes active.
            </p>
          </div>
        )}

        {/* Standalone Verify Button if Under Review / Pending Payment */}
        {!canStartNewApplication && !canContinueUnpaid && !canRenew && hasPendingPayment && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={verifyingRef}
              onClick={handleReconcilePending}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1F2328] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              {verifyingRef ? "Checking Paystack..." : "Refresh / Check Payment Status"}
            </button>
          </div>
        )}

        {/* Payment References & History + Status Timeline */}
        {(payments.length > 0 || history.length > 0) && (
          <div className="border-t border-[#E6E0D8] dark:border-[#2E343B] pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-[#1F2328] dark:text-white">
                Payment References &amp; Application History ({payments.length} payment
                {payments.length === 1 ? "" : "s"})
              </div>
              <button
                type="button"
                onClick={() => setShowHistory((prev) => !prev)}
                className="text-xs font-semibold text-[#E8590C] hover:underline cursor-pointer"
              >
                {showHistory ? "Hide Details" : "View Payment & Status History"}
              </button>
            </div>

            {latestPayment && !showHistory && (
              <div className="text-xs text-[#4A525C] dark:text-[#C3C8CF] flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  Latest Payment Ref:{" "}
                  <strong className="font-mono text-[#1F2328] dark:text-white">
                    {latestPayment.reference}
                  </strong>
                </span>
                <span>
                  Amount: <strong>{formatNaira(latestPayment.expected_amount_kobo)}</strong>
                </span>
                <span>
                  Status:{" "}
                  <strong className="uppercase">{latestPayment.status.replace(/_/g, " ")}</strong>
                </span>
              </div>
            )}

            {showHistory && (
              <div className="space-y-4">
                {payments.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-[#E6E0D8] dark:border-[#2E343B]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FAF7F3] dark:bg-[#15181C] text-[#4A525C] dark:text-slate-300 font-bold uppercase text-[10px]">
                        <tr>
                          <th className="px-3 py-2.5">Reference</th>
                          <th className="px-3 py-2.5">Amount</th>
                          <th className="px-3 py-2.5">Payment Status</th>
                          <th className="px-3 py-2.5">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E6E0D8] dark:divide-[#2E343B]">
                        {payments.map((p) => (
                          <tr key={p.id}>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-[#1F2328] dark:text-white">
                              {p.reference}
                            </td>
                            <td className="px-3 py-2.5 font-semibold text-[#1F2328] dark:text-white">
                              {formatNaira(p.paid_amount_kobo ?? p.expected_amount_kobo)}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  p.status === "success"
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                    : p.status === "failed" ||
                                      p.status === "abandoned" ||
                                      p.status === "mismatch_rejected"
                                    ? "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300"
                                    : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                }`}
                              >
                                {p.status.replace(/_/g, " ")}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-[#4A525C] dark:text-slate-400">
                              {formatDateTime(p.paid_at || p.created_at)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {history.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                      Status Timeline
                    </h4>
                    <div className="divide-y divide-[#E6E0D8] dark:divide-[#2E343B] rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3]/50 dark:bg-[#15181C]/60">
                      {history.slice(0, 12).map((h) => (
                        <div
                          key={h.id}
                          className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs"
                        >
                          <div>
                            <span className="font-bold text-[#1F2328] dark:text-white capitalize">
                              {h.to_status.replace(/_/g, " ")}
                            </span>
                            {h.reason && (
                              <span className="text-[#4A525C] dark:text-slate-300 ml-2">
                                — {h.reason}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-[#64748B] shrink-0">
                            {formatDateTime(h.created_at)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
