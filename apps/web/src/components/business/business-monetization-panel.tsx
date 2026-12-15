"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  RevenueStreamPausedBanner,
  useRevenueStreamStatuses,
} from "@/components/finance/revenue-stream-status-banner";
import {
  buildContactSupportPath,
  buildWhatsAppSupportUrl,
} from "@/lib/support/support-config";
import type {
  BusinessAnalyticsSummary,
  BusinessEntitlements,
  BusinessLeadView,
} from "@/lib/finance/business-monetization-service";

export interface BusinessMonetizationBundleProps {
  entitlements: BusinessEntitlements;
  subscriptionPlans: any[];
  subscriptions: any[];
  featuredPackages: any[];
  advertisingPackages: any[];
  campaigns: any[];
  leadPackages: any[];
  leadPurchases: any[];
  activeLeadCredits: number;
  leads: BusinessLeadView[];
  analytics: BusinessAnalyticsSummary;
}

interface BusinessMonetizationPanelProps {
  businessId: string;
  businessName: string;
  businessCity: string;
  bundle: BusinessMonetizationBundleProps;
}

type SubTabKey = "subscriptions" | "promotions" | "leads" | "analytics";

function formatNaira(kobo: number | null | undefined): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format((kobo || 0) / 100);
}

export function BusinessMonetizationPanel({
  businessId,
  businessName,
  businessCity,
  bundle,
}: BusinessMonetizationPanelProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { streams, isStreamEnabled } = useRevenueStreamStatuses();

  const [subTab, setSubTab] = useState<SubTabKey>("subscriptions");
  const [billingCycle, setBillingCycle] = useState<"monthly" | "quarterly" | "annual">("monthly");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Campaign creation form state
  const [selectedAdPkgId, setSelectedAdPkgId] = useState<string>(
    bundle.featuredPackages[0]?.id || bundle.advertisingPackages[0]?.id || ""
  );
  const [campaignTitle, setCampaignTitle] = useState<string>(`${businessName} — Featured Spotlight`);
  const [campaignSummary, setCampaignSummary] = useState<string>("");

  // Auto-verify Paystack checkout return (?reference=... or ?trxref=...)
  const verifiedRef = useRef<string | null>(null);
  useEffect(() => {
    const ref = searchParams?.get("reference") || searchParams?.get("trxref");
    const isVerRef = searchParams?.get("verification_ref");
    if (!ref || isVerRef || verifiedRef.current === ref) return;
    verifiedRef.current = ref;

    let cancelled = false;
    (async () => {
      setBusyKey("verify_checkout");
      try {
        const res = await fetch("/api/business/leads/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "verify_checkout", reference: ref }),
        });
        const data = await res.json();
        if (!cancelled) {
          if (res.ok && data.ok) {
            setFeedback({
              ok: true,
              message: data.message || `Payment ${ref} verified and activated on your account.`,
            });
            router.refresh();
          } else {
            setFeedback({
              ok: false,
              message: data.error || data.message || `Could not confirm payment ${ref} yet.`,
            });
          }
        }
      } catch {
        if (!cancelled) {
          setFeedback({ ok: false, message: "Network error while confirming payment reference." });
        }
      } finally {
        if (!cancelled) setBusyKey(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [searchParams, router]);

  const bizSubEnabled = isStreamEnabled("business_subscription");
  const featuredEnabled = isStreamEnabled("featured_listing");
  const adsEnabled = isStreamEnabled("advertising");
  const leadsEnabled = isStreamEnabled("lead_generation");

  const startCheckout = async (key: string, payload: Record<string, unknown>) => {
    setBusyKey(key);
    setFeedback(null);
    try {
      const res = await fetch("/api/monetisation/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, message: data.error || data.message || "Checkout could not be started." });
        return;
      }
      if (data.authorizationUrl) {
        window.location.href = data.authorizationUrl;
        return;
      }
      setFeedback({
        ok: true,
        message: data.message || `Transaction ${data.reference || ""} initiated.`,
      });
      router.refresh();
    } catch {
      setFeedback({ ok: false, message: "Network error starting Paystack checkout." });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCancelSubscription = async (subscriptionId: string) => {
    setBusyKey(`cancel-${subscriptionId}`);
    setFeedback(null);
    try {
      const res = await fetch("/api/business/subscriptions/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", subscriptionId }),
      });
      const data = await res.json();
      setFeedback({
        ok: res.ok && data.ok,
        message: data.message || data.error || "Subscription updated.",
      });
      if (res.ok && data.ok) router.refresh();
    } catch {
      setFeedback({ ok: false, message: "Network error cancelling subscription." });
    } finally {
      setBusyKey(null);
    }
  };

  const handleUnlockWithCredit = async (leadId: string) => {
    setBusyKey(`unlock-${leadId}`);
    setFeedback(null);
    try {
      const res = await fetch("/api/business/leads/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unlock_with_credit", businessId, leadId }),
      });
      const data = await res.json();
      setFeedback({
        ok: res.ok && data.ok,
        message: data.message || data.error || "Lead updated.",
      });
      if (res.ok && data.ok) router.refresh();
    } catch {
      setFeedback({ ok: false, message: "Network error unlocking lead." });
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateLeadStatus = async (
    leadId: string,
    status: "viewed" | "contacted" | "converted" | "archived"
  ) => {
    setBusyKey(`status-${leadId}`);
    try {
      const res = await fetch("/api/business/leads/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_status", businessId, leadId, status }),
      });
      const data = await res.json();
      setFeedback({
        ok: res.ok && data.ok,
        message: data.message || data.error || "Lead status updated.",
      });
      if (res.ok && data.ok) router.refresh();
    } finally {
      setBusyKey(null);
    }
  };

  const allPromoPackages = [...bundle.featuredPackages, ...bundle.advertisingPackages];
  const selectedAdPkg = allPromoPackages.find((p) => p.id === selectedAdPkgId) || allPromoPackages[0];
  const selectedPkgStream =
    selectedAdPkg?.revenue_stream === "featured_listing" ? "featured_listing" : "advertising";
  const selectedPkgAllowed =
    selectedPkgStream === "featured_listing" ? featuredEnabled : adsEnabled;

  const activeSubscription = bundle.subscriptions.find((s) =>
    ["active", "trialing", "grace_period"].includes(String(s.status))
  );

  const singleLeadPkg =
    bundle.leadPackages.find((p) => p.package_type === "pay_per_lead") || bundle.leadPackages[0];

  const ctr =
    bundle.analytics.ad_impressions_total > 0
      ? ((bundle.analytics.ad_clicks_total / bundle.analytics.ad_impressions_total) * 100).toFixed(1)
      : "0.0";

  return (
    <div className="space-y-4">
      {/* Sub-Navigation Pills */}
      <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#E8590C]">
              Business Growth &amp; Monetisation
            </p>
            <h2 className="text-lg font-extrabold text-[#1F2328] dark:text-white">
              Plan: {bundle.entitlements.planName}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Up to {bundle.entitlements.maxActivePromos} active promos • {bundle.activeLeadCredits}{" "}
              lead credit{bundle.activeLeadCredits === 1 ? "" : "s"} available • Analytics:{" "}
              <span className="capitalize font-semibold">{bundle.entitlements.analyticsTier}</span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: "subscriptions", label: "Plans & Billing" },
                { id: "promotions", label: `Featured & Ads (${bundle.campaigns.length})` },
                { id: "leads", label: `Leads (${bundle.leads.length})` },
                { id: "analytics", label: "Real Analytics" },
              ] as Array<{ id: SubTabKey; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition ${
                  subTab === t.id
                    ? "bg-[#E8590C] text-white shadow-2xs"
                    : "bg-[#FAF7F3] dark:bg-[#16191D] text-slate-600 dark:text-slate-300 hover:text-[#1F2328] dark:hover:text-white"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.ok ? "status" : "alert"}
            className={`p-3 rounded-xl text-xs font-semibold border ${
              feedback.ok
                ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200"
                : "bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200"
            }`}
          >
            {feedback.message}
          </div>
        )}
      </div>

      {/* ============================================================
          SUB-TAB 1: BUSINESS SUBSCRIPTION PLANS
         ============================================================ */}
      {subTab === "subscriptions" && (
        <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 space-y-5">
          <RevenueStreamPausedBanner streamKey="business_subscription" compact />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-[#1F2328] dark:text-white">
                Business Subscription Tiers
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Upgrade for more active promos, priority placement, and full analytics. Note: Paid plans never bypass EasyLife Verification screening.
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-[#FAF7F3] dark:bg-[#16191D] p-1 border border-[#E6E0D8] dark:border-[#2E343B] self-start">
              {(["monthly", "quarterly", "annual"] as const).map((cycle) => (
                <button
                  key={cycle}
                  type="button"
                  onClick={() => setBillingCycle(cycle)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer transition ${
                    billingCycle === cycle
                      ? "bg-[#1F2328] dark:bg-[#E8590C] text-white"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {cycle}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {bundle.subscriptionPlans.map((plan) => {
              const priceKobo =
                billingCycle === "annual"
                  ? Number(plan.annual_price_kobo || 0)
                  : billingCycle === "quarterly"
                    ? Number(
                        plan.quarterly_price_kobo ||
                          Math.round(Number(plan.monthly_price_kobo || 0) * 3 * 0.9)
                      )
                    : Number(plan.monthly_price_kobo || 0);
              const isCurrent = bundle.entitlements.planCode === plan.code;
              const isFree = priceKobo <= 0;
              const benefits = Array.isArray(plan.benefits) ? plan.benefits : [];

              return (
                <div
                  key={plan.id}
                  className={`rounded-2xl border p-4 flex flex-col justify-between space-y-4 ${
                    isCurrent
                      ? "border-[#E8590C] bg-[#FCEBDD]/30 dark:bg-[#E8590C]/10"
                      : "border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D]"
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider text-[#E8590C]">
                        {plan.tier_slug}
                      </span>
                      {isCurrent && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                          Current Plan
                        </span>
                      )}
                    </div>
                    <h4 className="text-sm font-extrabold text-[#1F2328] dark:text-white">
                      {plan.name}
                    </h4>
                    <p className="text-xl font-black text-[#1F2328] dark:text-white">
                      {isFree ? "Free" : formatNaira(priceKobo)}
                      {!isFree && (
                        <span className="text-[11px] font-semibold text-slate-500">
                          {" "}
                          / {billingCycle === "annual" ? "yr" : billingCycle === "quarterly" ? "qtr" : "mo"}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {plan.description}
                    </p>
                    <ul className="space-y-1 pt-1">
                      {benefits.slice(0, 5).map((b: string, i: number) => (
                        <li
                          key={i}
                          className="text-[11px] text-slate-700 dark:text-slate-300 flex items-start gap-1.5"
                        >
                          <span className="text-emerald-600 font-bold">✓</span>
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {isFree ? (
                    <div className="text-[11px] font-semibold text-slate-500 text-center py-2">
                      {isCurrent ? "Active default tier" : "Included automatically"}
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!bizSubEnabled || busyKey !== null}
                      onClick={() =>
                        startCheckout(`sub-${plan.id}`, {
                          module: "subscription",
                          planId: plan.id,
                          businessId,
                          billingCycle,
                        })
                      }
                      className="w-full min-h-[40px] rounded-xl bg-[#E8590C] hover:bg-[#C84A06] disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer"
                    >
                      {!bizSubEnabled
                        ? "Temporarily Paused"
                        : busyKey === `sub-${plan.id}`
                          ? "Redirecting..."
                          : isCurrent
                            ? "Renew Plan"
                            : `Upgrade to ${plan.name}`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {activeSubscription && (
            <div className="p-4 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <p className="font-bold text-[#1F2328] dark:text-white">
                  Active Subscription ({activeSubscription.reference_code})
                </p>
                <p className="text-slate-500 dark:text-slate-400">
                  Status: <strong className="uppercase">{activeSubscription.status}</strong> • Billing:{" "}
                  <strong className="capitalize">{activeSubscription.billing_cycle}</strong>
                  {activeSubscription.ends_at
                    ? ` • Valid until ${new Date(activeSubscription.ends_at).toLocaleDateString()}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => handleCancelSubscription(activeSubscription.id)}
                className="min-h-[38px] px-4 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
              >
                {busyKey === `cancel-${activeSubscription.id}` ? "Cancelling..." : "Cancel Renewal"}
              </button>
            </div>
          )}
        </section>
      )}

      {/* ============================================================
          SUB-TAB 2: FEATURED LISTINGS & SPONSORED ADVERTISING
         ============================================================ */}
      {subTab === "promotions" && (
        <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 space-y-5">
          <RevenueStreamPausedBanner streamKey="featured_listing" compact />
          <RevenueStreamPausedBanner streamKey="advertising" compact />

          <div>
            <h3 className="text-base font-extrabold text-[#1F2328] dark:text-white">
              Featured Listings &amp; Sponsored Placements
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Boost your listing in EasyLife Business Hub. All paid placements undergo EasyLife moderation approval and display a transparent <strong>Sponsored</strong> label.
            </p>
          </div>

          {allPromoPackages.length > 0 && (
            <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B] space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    Select Promotion Package
                  </label>
                  <select
                    value={selectedAdPkg?.id || ""}
                    onChange={(e) => setSelectedAdPkgId(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-xs font-semibold"
                  >
                    {allPromoPackages.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.name} — {formatNaira(pkg.price_kobo)} ({pkg.duration_days}d •{" "}
                        {pkg.revenue_stream === "featured_listing" ? "Featured" : "Advertising"})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    Campaign Headline
                  </label>
                  <input
                    type="text"
                    value={campaignTitle}
                    onChange={(e) => setCampaignTitle(e.target.value)}
                    maxLength={100}
                    placeholder="e.g. Fast Same-Day Generator Servicing in Port Harcourt"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  Short Promotional Copy (Optional)
                </label>
                <input
                  type="text"
                  value={campaignSummary}
                  onChange={(e) => setCampaignSummary(e.target.value)}
                  maxLength={180}
                  placeholder="Highlight your strongest service, city coverage, or turnaround time..."
                  className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-xs"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {selectedAdPkg?.description}
                </p>
                <button
                  type="button"
                  disabled={!selectedAdPkg || !selectedPkgAllowed || busyKey !== null}
                  onClick={() =>
                    selectedAdPkg &&
                    startCheckout(`ad-${selectedAdPkg.id}`, {
                      module:
                        selectedAdPkg.revenue_stream === "featured_listing"
                          ? "featured_listing"
                          : "advertising",
                      packageId: selectedAdPkg.id,
                      businessId,
                      city: businessCity,
                      title: campaignTitle.trim() || `${businessName} Spotlight`,
                      creativeSummary: campaignSummary.trim() || undefined,
                    })
                  }
                  className="min-h-[42px] px-5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap cursor-pointer shrink-0"
                >
                  {!selectedPkgAllowed
                    ? `${streams[selectedPkgStream]?.displayName || "Stream"} Paused`
                    : busyKey === `ad-${selectedAdPkg?.id}`
                      ? "Starting Checkout..."
                      : `Pay ${formatNaira(selectedAdPkg?.price_kobo)} & Submit`}
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Your Campaigns ({bundle.campaigns.length})
            </h4>
            {bundle.campaigns.length === 0 ? (
              <div className="p-6 text-center rounded-2xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] text-xs text-slate-500">
                No sponsored or featured campaigns launched yet.
              </div>
            ) : (
              bundle.campaigns.map((c) => (
                <div
                  key={c.id}
                  className="p-4 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-black uppercase">
                        Sponsored
                      </span>
                      <span className="text-xs font-extrabold text-[#1F2328] dark:text-white truncate">
                        {c.title}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Ref: <span className="font-mono">{c.reference_code}</span> •{" "}
                      {String(c.placement_type || "").replace(/_/g, " ")} •{" "}
                      <strong>{Number(c.impressions_count || 0)}</strong> impressions •{" "}
                      <strong>{Number(c.clicks_count || 0)}</strong> clicks
                    </p>
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <p className="text-xs font-extrabold text-[#E8590C]">
                      {formatNaira(c.amount_kobo)}
                    </p>
                    <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                      {String(c.status || "").replace(/_/g, " ")}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* ============================================================
          SUB-TAB 3: QUALIFIED BUSINESS LEADS & CREDIT PACKS
         ============================================================ */}
      {subTab === "leads" && (
        <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 space-y-5">
          <RevenueStreamPausedBanner streamKey="lead_generation" compact />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-[#1F2328] dark:text-white">
                Qualified Customer Leads
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real enquiries submitted on your Business Hub listing. Unlock full contact details with lead credits or pay-per-lead.
              </p>
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#9A3412] dark:text-[#FDBA74] text-xs font-extrabold self-start">
              {bundle.activeLeadCredits} Active Lead Credit{bundle.activeLeadCredits === 1 ? "" : "s"}
            </div>
          </div>

          {/* Lead Credit Packages */}
          {bundle.leadPackages.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {bundle.leadPackages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="p-4 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] flex flex-col justify-between space-y-3"
                >
                  <div className="space-y-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#E8590C]">
                      {pkg.leads_included} Lead{pkg.leads_included === 1 ? "" : "s"} • {pkg.validity_days}d
                    </span>
                    <h4 className="text-sm font-extrabold text-[#1F2328] dark:text-white">
                      {pkg.name}
                    </h4>
                    <p className="text-lg font-black text-[#1F2328] dark:text-white">
                      {formatNaira(pkg.price_kobo)}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      {pkg.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!leadsEnabled || busyKey !== null}
                    onClick={() =>
                      startCheckout(`leadpkg-${pkg.id}`, {
                        module: "lead_package",
                        packageId: pkg.id,
                        businessId,
                      })
                    }
                    className="w-full min-h-[38px] rounded-xl bg-[#1F2328] dark:bg-[#E8590C] hover:opacity-90 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {!leadsEnabled
                      ? "Leads Stream Paused"
                      : busyKey === `leadpkg-${pkg.id}`
                        ? "Redirecting..."
                        : `Buy ${pkg.name}`}
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Incoming Leads Inbox */}
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Customer Enquiries ({bundle.leads.length})
            </h4>
            {bundle.leads.length === 0 ? (
              <div className="p-6 text-center rounded-2xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] text-xs text-slate-500">
                No customer enquiries yet. Enquiries submitted on your public Business Hub page appear here immediately.
              </div>
            ) : (
              bundle.leads.map((lead) => (
                <div
                  key={lead.id}
                  className="p-4 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-bold text-[#E8590C]">
                          {lead.reference_code}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                          Quality {lead.qualification_score}/100
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                          {lead.is_unlocked ? "Unlocked" : "Locked Contact"}
                        </span>
                      </div>
                      <h5 className="text-sm font-extrabold text-[#1F2328] dark:text-white">
                        {lead.service_needed}
                      </h5>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {lead.message}
                      </p>
                    </div>
                    <div className="text-left sm:text-right text-[11px] text-slate-500 shrink-0">
                      <p className="font-semibold text-slate-700 dark:text-slate-300">
                        📍 {lead.city}
                      </p>
                      {lead.budget_kobo ? (
                        <p className="font-bold text-[#E8590C]">
                          Budget: {formatNaira(lead.budget_kobo)}
                        </p>
                      ) : null}
                      <p>{new Date(lead.created_at).toLocaleDateString()}</p>
                    </div>
                  </div>

                  {/* Contact Details (masked if locked, revealed if unlocked) */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-[#E6E0D8] dark:border-[#2E343B]">
                    <div className="text-xs space-y-0.5">
                      <p className="font-bold text-[#1F2328] dark:text-white">
                        {lead.customer_name}
                      </p>
                      <p className="text-slate-600 dark:text-slate-400">
                        {lead.customer_phone ? `📞 ${lead.customer_phone}` : ""}
                        {lead.customer_phone && lead.customer_email ? " • " : ""}
                        {lead.customer_email ? `✉️ ${lead.customer_email}` : ""}
                      </p>
                    </div>

                    {!lead.is_unlocked ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {bundle.activeLeadCredits > 0 && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => handleUnlockWithCredit(lead.id)}
                            className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                          >
                            {busyKey === `unlock-${lead.id}`
                              ? "Unlocking..."
                              : "Unlock with 1 Credit"}
                          </button>
                        )}
                        {singleLeadPkg && (
                          <button
                            type="button"
                            disabled={!leadsEnabled || busyKey !== null}
                            onClick={() =>
                              startCheckout(`ppl-${lead.id}`, {
                                module: "pay_per_lead",
                                packageId: singleLeadPkg.id,
                                businessId,
                                leadId: lead.id,
                              })
                            }
                            className="min-h-[36px] px-3.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                          >
                            {!leadsEnabled
                              ? "Paused"
                              : busyKey === `ppl-${lead.id}`
                                ? "Redirecting..."
                                : `Unlock (${formatNaira(singleLeadPkg.price_kobo)})`}
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Lead pipeline status"
                          value={lead.delivery_status}
                          disabled={busyKey === `status-${lead.id}`}
                          onChange={(e) =>
                            handleUpdateLeadStatus(
                              lead.id,
                              e.target.value as "viewed" | "contacted" | "converted" | "archived"
                            )
                          }
                          className="h-9 px-2.5 rounded-lg border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-xs font-semibold"
                        >
                          <option value="delivered">Delivered</option>
                          <option value="viewed">Viewed</option>
                          <option value="contacted">Contacted</option>
                          <option value="converted">Converted (Won)</option>
                          <option value="archived">Archived</option>
                        </select>
                        <a
                          href={buildWhatsAppSupportUrl({
                            accountType: "business_employer",
                            topic: "business_account_issue",
                            customMessage: `Hello EasyLife Support, I need assistance with business lead ${lead.reference_code} for ${businessName}.`,
                          })}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] font-bold text-[#E8590C] hover:underline"
                        >
                          WhatsApp Support
                        </a>
                        <Link
                          href={buildContactSupportPath({
                            accountType: "business_employer",
                            category: "business_account_issue",
                            transactionReference: lead.reference_code,
                          })}
                          className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:underline"
                        >
                          Contact Form
                        </Link>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* ============================================================
          SUB-TAB 4: REAL EVENT-BACKED BUSINESS ANALYTICS
         ============================================================ */}
      {subTab === "analytics" && (
        <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 space-y-4">
          <div>
            <h3 className="text-base font-extrabold text-[#1F2328] dark:text-white">
              Real Event-Backed Performance Analytics
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every figure below is computed directly from verified EasyLife platform events — never estimated or fabricated.
            </p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B]">
              <p className="text-[11px] font-semibold text-slate-500">Profile Views (30d)</p>
              <p className="text-2xl font-black text-[#1F2328] dark:text-white mt-1">
                {bundle.analytics.profile_views_30d}
              </p>
              <p className="text-[11px] text-slate-500">
                {bundle.analytics.profile_views_total} all-time
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B]">
              <p className="text-[11px] font-semibold text-slate-500">Contact Actions (30d)</p>
              <p className="text-2xl font-black text-[#1F2328] dark:text-white mt-1">
                {bundle.analytics.contact_clicks_30d}
              </p>
              <p className="text-[11px] text-slate-500">
                {bundle.analytics.phone_clicks_30d} calls • {bundle.analytics.website_clicks_30d} web
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B]">
              <p className="text-[11px] font-semibold text-slate-500">Qualified Leads</p>
              <p className="text-2xl font-black text-[#E8590C] mt-1">
                {bundle.analytics.leads_total}
              </p>
              <p className="text-[11px] text-slate-500">
                {bundle.analytics.leads_unlocked} unlocked • {bundle.analytics.leads_converted} won
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B]">
              <p className="text-[11px] font-semibold text-slate-500">Sponsored Reach</p>
              <p className="text-2xl font-black text-[#1F2328] dark:text-white mt-1">
                {bundle.analytics.ad_impressions_total}
              </p>
              <p className="text-[11px] text-slate-500">
                {bundle.analytics.ad_clicks_total} clicks ({ctr}% CTR)
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
