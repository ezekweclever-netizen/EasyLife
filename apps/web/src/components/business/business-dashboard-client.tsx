"use client";

import React, { Suspense, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { BusinessPromotionRow } from "@easylife/shared-types";
import type { CustomerBookingItem } from "@/lib/supabase/customer";
import type { EmployerJobsPortalData } from "@/app/actions/jobs";
import {
  updateBusinessProfileAction,
  createBusinessPromotionAction,
  toggleBusinessPromotionAction,
  deleteBusinessPromotionAction,
} from "@/app/actions/business";
import {
  optimizeImageForUpload,
  uploadSingleAttachment,
} from "@/lib/media/compress-image";
import { SelectableWithOther } from "@/components/ui/selectable-with-other";
import { EmployerJobsClient } from "@/components/business/employer-jobs-client";
import { GetVerifiedPanel } from "@/components/verification/get-verified-panel";
import { VerifiedBadge } from "@/components/verification/verified-badge";
import { RevenueStreamPausedBanner } from "@/components/finance/revenue-stream-status-banner";
import {
  BusinessMonetizationPanel,
  type BusinessMonetizationBundleProps,
} from "@/components/business/business-monetization-panel";
import { logoutAction } from "@/app/actions/profile";

export type BusinessTabKey =
  | "home"
  | "profile"
  | "services"
  | "bookings"
  | "jobs"
  | "payments"
  | "verification"
  | "settings";

const BUSINESS_CATEGORIES = [
  "Restaurants & Food",
  "Bakeries & Confectionery",
  "Supermarkets & Groceries",
  "Pharmacies & Health Stores",
  "Local Shops & Retail",
  "Business & Corporate Services",
  "Repairs & Technical Services",
  "Solar & Electrical Contractors",
  "Automotive & Engineering",
  "Hospitality & Hotels",
  "Oil and Gas Production",
  "General Services",
];

interface BusinessProfileData {
  id: string;
  name: string;
  slug: string;
  business_category: string;
  description: string;
  services_offered: string[];
  contact_email: string;
  contact_phone: string;
  website: string;
  address: string;
  city: string;
  state: string;
  logo_url: string | null;
  photos: string[];
  is_directory_listed: boolean;
  verification_status: string;
}

interface BusinessDashboardClientProps {
  initialTab: BusinessTabKey;
  userEmail: string;
  business: BusinessProfileData;
  initialPromotions: BusinessPromotionRow[];
  initialJobsData: EmployerJobsPortalData;
  bookings: CustomerBookingItem[];
  verificationSummary: any;
  monetizationBundle: BusinessMonetizationBundleProps;
}

function formatNaira(kobo: number | null | undefined): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format((kobo || 0) / 100);
}

export function BusinessDashboardClient({
  initialTab,
  userEmail,
  business,
  initialPromotions,
  initialJobsData,
  bookings,
  verificationSummary,
  monetizationBundle,
}: BusinessDashboardClientProps) {
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<BusinessTabKey>(initialTab);

  // Sync tab with URL query (?tab=...) including drawer/bottom-nav clicks & browser Back/Forward
  useEffect(() => {
    const tabParam = (searchParams?.get("tab") || "").toLowerCase() as BusinessTabKey;
    const valid: BusinessTabKey[] = [
      "home",
      "profile",
      "services",
      "bookings",
      "jobs",
      "payments",
      "verification",
      "settings",
    ];
    if (tabParam && valid.includes(tabParam)) {
      setActiveTab(tabParam);
    } else if (!tabParam) {
      setActiveTab("home");
    }
  }, [searchParams]);

  const switchTab = (next: BusinessTabKey) => {
    setActiveTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      window.history.pushState({}, "", url.toString());
      window.dispatchEvent(new Event("easylife:business-tab-sync"));
    }
  };

  // Profile & Listings state
  const [name, setName] = useState(business.name);
  const [businessCategory, setBusinessCategory] = useState(business.business_category);
  const [description, setDescription] = useState(business.description);
  const [servicesOffered, setServicesOffered] = useState<string[]>(business.services_offered);
  const [newServiceInput, setNewServiceInput] = useState("");
  const [contactEmail, setContactEmail] = useState(business.contact_email);
  const [contactPhone, setContactPhone] = useState(business.contact_phone);
  const [website, setWebsite] = useState(business.website);
  const [address, setAddress] = useState(business.address);
  const [city, setCity] = useState(business.city);
  const [stateName, setStateName] = useState(business.state);
  const [logoUrl, setLogoUrl] = useState<string | null>(business.logo_url);
  const [photos, setPhotos] = useState<string[]>(business.photos);
  const [isDirectoryListed, setIsDirectoryListed] = useState(business.is_directory_listed);

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [profilePending, startProfileTransition] = useTransition();
  const [profileFeedback, setProfileFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );

  // Promotions state
  const [promotions, setPromotions] = useState<BusinessPromotionRow[]>(initialPromotions);
  const [promoTitle, setPromoTitle] = useState("");
  const [promoDescription, setPromoDescription] = useState("");
  const [promoDiscountPct, setPromoDiscountPct] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [promoEndDate, setPromoEndDate] = useState("");
  const [promoConditions, setPromoConditions] = useState("");
  const [promoPending, startPromoTransition] = useTransition();
  const [promoFeedback, setPromoFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const activePromosCount = promotions.filter((p) => p.is_active).length;
  const activeBookings = bookings.filter((b) => !["completed", "cancelled"].includes(b.status));
  const isPaidVerified = Boolean(verificationSummary?.isBadgeActive);
  const verificationPayments = Array.isArray(verificationSummary?.payments)
    ? verificationSummary.payments
    : [];
  const bookingPayments = bookings.filter((b) => (b.agreed_amount_kobo || 0) > 0);

  const handleAddService = () => {
    const cleaned = newServiceInput.trim();
    if (!cleaned) return;
    if (!servicesOffered.some((s) => s.toLowerCase() === cleaned.toLowerCase())) {
      setServicesOffered((prev) => [...prev, cleaned].slice(0, 20));
    }
    setNewServiceInput("");
  };

  const handleRemoveService = (idx: number) => {
    setServicesOffered((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setMediaError(null);
    setUploadingLogo(true);
    try {
      const optimized = await optimizeImageForUpload(file);
      const uploaded = await uploadSingleAttachment({
        bucketId: "portfolio-media",
        file: optimized,
      });
      if (!uploaded.public_url) throw new Error("Could not resolve public logo URL.");
      setLogoUrl(uploaded.public_url);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : "Failed to upload business logo.");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handlePhotosUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    const remaining = Math.max(0, 8 - photos.length);
    if (remaining === 0) {
      setMediaError("You can upload up to 8 business photos.");
      return;
    }
    setMediaError(null);
    setUploadingPhotos(true);
    try {
      const uploadedUrls: string[] = [];
      for (const rawFile of files.slice(0, remaining)) {
        const optimized = await optimizeImageForUpload(rawFile);
        const uploaded = await uploadSingleAttachment({
          bucketId: "portfolio-media",
          file: optimized,
        });
        if (uploaded.public_url) uploadedUrls.push(uploaded.public_url);
      }
      setPhotos((prev) => [...prev, ...uploadedUrls].slice(0, 8));
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : "Failed to upload photos.");
    } finally {
      setUploadingPhotos(false);
    }
  };

  const saveBusinessRecord = (overrides?: Partial<{ isDirectoryListed: boolean }>) => {
    setProfileFeedback(null);
    const listedVal =
      overrides?.isDirectoryListed !== undefined
        ? overrides.isDirectoryListed
        : isDirectoryListed;
    const formData = new FormData();
    formData.set("businessId", business.id);
    formData.set("name", name);
    formData.set("businessCategory", businessCategory);
    formData.set("description", description);
    formData.set("servicesOffered", JSON.stringify(servicesOffered));
    formData.set("contactEmail", contactEmail);
    formData.set("contactPhone", contactPhone);
    formData.set("website", website);
    formData.set("address", address);
    formData.set("city", city);
    formData.set("state", stateName);
    formData.set("logoUrl", logoUrl || "");
    formData.set("photosJson", JSON.stringify(photos));
    formData.set("isDirectoryListed", listedVal ? "true" : "false");

    startProfileTransition(async () => {
      const res = await updateBusinessProfileAction(formData);
      setProfileFeedback(res);
    });
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    saveBusinessRecord();
  };

  const handleCreatePromotion = (e: React.FormEvent) => {
    e.preventDefault();
    setPromoFeedback(null);
    const formData = new FormData();
    formData.set("businessId", business.id);
    formData.set("title", promoTitle);
    formData.set("description", promoDescription);
    formData.set("discountPercentage", promoDiscountPct);
    formData.set("discountCode", promoCode);
    formData.set("endDate", promoEndDate);
    formData.set("conditions", promoConditions);

    startPromoTransition(async () => {
      const res = await createBusinessPromotionAction(formData);
      setPromoFeedback(res);
      if (res.ok && res.data) {
        setPromotions((prev) => [res.data as unknown as BusinessPromotionRow, ...prev]);
        setPromoTitle("");
        setPromoDescription("");
        setPromoDiscountPct("");
        setPromoCode("");
        setPromoEndDate("");
        setPromoConditions("");
      }
    });
  };

  const handleTogglePromotion = (promo: BusinessPromotionRow) => {
    startPromoTransition(async () => {
      const res = await toggleBusinessPromotionAction(promo.id, !promo.is_active);
      setPromoFeedback(res);
      if (res.ok) {
        setPromotions((prev) =>
          prev.map((p) => (p.id === promo.id ? { ...p, is_active: !promo.is_active } : p))
        );
      }
    });
  };

  const handleDeletePromotion = (promoId: string) => {
    startPromoTransition(async () => {
      const res = await deleteBusinessPromotionAction(promoId);
      setPromoFeedback(res);
      if (res.ok) {
        setPromotions((prev) => prev.filter((p) => p.id !== promoId));
      }
    });
  };

  return (
    <div className="space-y-5">
      {/* Compact Business/Employer Identity Header */}
      <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoUrl}
                alt={`${name} logo`}
                className="w-14 h-14 rounded-2xl object-cover border border-[#E6E0D8] dark:border-[#2E343B] shrink-0 bg-white"
              />
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 border border-[#E8590C]/30 text-[#E8590C] font-black text-xl flex items-center justify-center shrink-0">
                {name.slice(0, 1).toUpperCase() || "B"}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="text-lg sm:text-2xl font-extrabold text-[#1F2328] dark:text-white truncate">
                  {name}
                </h1>
                {isPaidVerified && (
                  <VerifiedBadge category="business" active showLabel size="sm" />
                )}
              </div>
              <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] truncate mt-0.5">
                {businessCategory} • {city}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/jobs/post"
              className="min-h-[42px] inline-flex items-center justify-center px-4 py-2 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold transition shadow-xs"
            >
              + Post Job
            </Link>
            <Link
              href="/post-a-need"
              className="min-h-[42px] inline-flex items-center justify-center px-4 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-xs font-bold text-[#1F2328] dark:text-white hover:border-[#E8590C] transition"
            >
              Book a Pro
            </Link>
          </div>
        </div>

        {/* Scrollable Quick Section Pills (Tablet/Desktop + Mobile quick switcher) */}
        <div
          role="tablist"
          aria-label="Business/Employer dashboard sections"
          className="mt-4 pt-3.5 border-t border-[#E6E0D8]/70 dark:border-[#2E343B] flex items-center gap-1.5 overflow-x-auto pb-0.5"
        >
          {(
            [
              { id: "home", label: "Home" },
              { id: "profile", label: "Profile" },
              { id: "services", label: "Services & Deals" },
              { id: "jobs", label: `Jobs (${initialJobsData.summary.openVacancies})` },
              { id: "bookings", label: `Bookings (${bookings.length})` },
              { id: "payments", label: "Payments" },
              { id: "verification", label: "Verification" },
              { id: "settings", label: "Settings" },
            ] as Array<{ id: BusinessTabKey; label: string }>
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(t.id)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                  active
                    ? "bg-[#E8590C] text-white shadow-2xs"
                    : "bg-[#FAF7F3] dark:bg-[#15181C] text-[#4A525C] dark:text-[#C3C8CF] hover:text-[#1F2328] dark:hover:text-white"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* ============================================================
          TAB 1: DASHBOARD HOME (LIGHTWEIGHT OVERVIEW)
         ============================================================ */}
      {activeTab === "home" && (
        <div className="space-y-5">
          {/* 2x2 Essential Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() => switchTab("jobs")}
              className="text-left bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 hover:border-[#E8590C]/60 transition cursor-pointer"
            >
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Open Jobs</p>
              <p className="text-2xl sm:text-3xl font-black text-[#1F2328] dark:text-white">
                {initialJobsData.summary.openVacancies}
              </p>
              <p className="text-[11px] font-semibold text-[#E8590C]">
                {initialJobsData.summary.totalApplications} applicant
                {initialJobsData.summary.totalApplications === 1 ? "" : "s"} →
              </p>
            </button>

            <button
              type="button"
              onClick={() => switchTab("bookings")}
              className="text-left bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 hover:border-[#E8590C]/60 transition cursor-pointer"
            >
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Active Bookings
              </p>
              <p className="text-2xl sm:text-3xl font-black text-[#1F2328] dark:text-white">
                {activeBookings.length}
              </p>
              <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                {bookings.length} total requests →
              </p>
            </button>

            <button
              type="button"
              onClick={() => switchTab("services")}
              className="text-left bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 hover:border-[#E8590C]/60 transition cursor-pointer"
            >
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Services &amp; Deals
              </p>
              <p className="text-2xl sm:text-3xl font-black text-[#1F2328] dark:text-white">
                {servicesOffered.length}
              </p>
              <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                {activePromosCount} active deal{activePromosCount === 1 ? "" : "s"} →
              </p>
            </button>

            <button
              type="button"
              onClick={() => switchTab("verification")}
              className="text-left bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-1 hover:border-[#E8590C]/60 transition cursor-pointer"
            >
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Verification
              </p>
              <p className="text-lg sm:text-xl font-black text-[#1F2328] dark:text-white pt-1">
                {isPaidVerified ? "Verified ✓" : "Not Verified"}
              </p>
              <p className="text-[11px] font-semibold text-[#1D9BF0]">
                {isPaidVerified ? "Badge Active →" : "Get Verified →"}
              </p>
            </button>
          </div>

          {/* Real Performance & Growth Snapshot */}
          <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Growth, Leads &amp; Real Performance
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Current plan: <strong className="text-[#1F2328] dark:text-white">{monetizationBundle.entitlements.planName}</strong> •{" "}
                  {monetizationBundle.activeLeadCredits} lead credit{monetizationBundle.activeLeadCredits === 1 ? "" : "s"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => switchTab("payments")}
                className="text-xs font-bold text-[#E8590C] hover:underline cursor-pointer"
              >
                Manage Plans, Ads &amp; Leads →
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D]">
                <p className="text-[11px] text-slate-500">Profile Views (30d)</p>
                <p className="text-lg font-black text-[#1F2328] dark:text-white">
                  {monetizationBundle.analytics.profile_views_30d}
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D]">
                <p className="text-[11px] text-slate-500">Contact Clicks (30d)</p>
                <p className="text-lg font-black text-[#1F2328] dark:text-white">
                  {monetizationBundle.analytics.contact_clicks_30d}
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D]">
                <p className="text-[11px] text-slate-500">Customer Leads</p>
                <p className="text-lg font-black text-[#E8590C]">
                  {monetizationBundle.analytics.leads_total}
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D]">
                <p className="text-[11px] text-slate-500">Ad Impressions</p>
                <p className="text-lg font-black text-[#1F2328] dark:text-white">
                  {monetizationBundle.analytics.ad_impressions_total}
                </p>
              </div>
            </div>
          </section>

          {/* Quick Actions Grid */}
          <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 space-y-3.5">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Quick Actions
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <Link
                href="/jobs/post"
                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] transition"
              >
                <div>
                  <p className="text-sm font-bold text-[#1F2328] dark:text-white">Post a Job Vacancy</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Hire skilled talent fast</p>
                </div>
                <span className="text-[#E8590C] font-bold">→</span>
              </Link>

              <Link
                href="/post-a-need"
                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] transition"
              >
                <div>
                  <p className="text-sm font-bold text-[#1F2328] dark:text-white">Book a Service Pro</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Repairs, office or facility work</p>
                </div>
                <span className="text-[#E8590C] font-bold">→</span>
              </Link>

              <Link
                href={`/business-hub/${business.slug}`}
                className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] transition"
              >
                <div>
                  <p className="text-sm font-bold text-[#1F2328] dark:text-white">View Public Listing</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">See how customers find you</p>
                </div>
                <span className="text-[#E8590C] font-bold">→</span>
              </Link>
            </div>
          </section>

          {/* Recent Activity Preview (Latest Vacancy + Latest Booking) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-[#1F2328] dark:text-white">
                  Jobs &amp; Recruitment
                </h2>
                <button
                  type="button"
                  onClick={() => switchTab("jobs")}
                  className="text-xs font-bold text-[#E8590C] hover:underline cursor-pointer"
                >
                  Manage all →
                </button>
              </div>
              {initialJobsData.vacancies.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  No job postings yet. Post your first opening to start receiving applications.
                </p>
              ) : (
                <div className="space-y-2">
                  {initialJobsData.vacancies.slice(0, 3).map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#FAF7F3] dark:bg-[#16191D]"
                    >
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-[#1F2328] dark:text-white truncate">
                          {v.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {v.city} • {v.applications.length} applicant{v.applications.length === 1 ? "" : "s"}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 shrink-0">
                        {v.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-[#1F2328] dark:text-white">
                  Recent Service Bookings
                </h2>
                <button
                  type="button"
                  onClick={() => switchTab("bookings")}
                  className="text-xs font-bold text-[#E8590C] hover:underline cursor-pointer"
                >
                  View all →
                </button>
              </div>
              {bookings.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  No service bookings yet. Need a technician for your office or shop? Book a verified pro.
                </p>
              ) : (
                <div className="space-y-2">
                  {bookings.slice(0, 3).map((b) => (
                    <Link
                      key={b.id}
                      href={`/bookings/${b.id}`}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#FAF7F3] dark:bg-[#16191D] hover:border-[#E8590C] border border-transparent transition"
                    >
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-[#1F2328] dark:text-white truncate">
                          {b.title}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {b.reference_code} • {b.city}
                        </p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 shrink-0">
                        {b.status.replace(/_/g, " ")}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ============================================================
          TAB 2: BUSINESS PROFILE
         ============================================================ */}
      {activeTab === "profile" && (
        <form
          onSubmit={handleSaveProfile}
          className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-7 space-y-5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-[#1F2328] dark:text-white">
                Business Profile
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Keep your contact info, logo, and public directory listing up to date.
              </p>
            </div>
            <Link
              href={`/business-hub/${business.slug}`}
              className="text-xs font-bold text-[#E8590C] hover:underline"
            >
              Preview Public Page →
            </Link>
          </div>

          {profileFeedback && (
            <div
              role={profileFeedback.ok ? "status" : "alert"}
              className={`p-3.5 rounded-xl text-xs font-semibold border ${
                profileFeedback.ok
                  ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                  : "bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"
              }`}
            >
              {profileFeedback.message}
            </div>
          )}

          {mediaError && (
            <div
              role="alert"
              className="p-3 rounded-xl text-xs font-semibold bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"
            >
              {mediaError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Business Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="businessCategory"
                className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5"
              >
                Business Category
              </label>
              <SelectableWithOther
                id="businessCategory"
                name="businessCategory"
                options={BUSINESS_CATEGORIES}
                value={businessCategory}
                onChange={setBusinessCategory}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Contact Email *
              </label>
              <input
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Phone Number
              </label>
              <input
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="e.g. 0803 123 4567"
                className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                City
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                Website (Optional)
              </label>
              <input
                type="url"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://yourbusiness.com"
                className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
              Business Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Street address, area, city"
              className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
              About Your Business
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly describe what your company offers..."
              className="w-full p-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
            />
          </div>

          {/* Logo & Gallery Upload */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E6E0D8] dark:border-[#2E343B]">
            <div className="space-y-2">
              <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Business Logo
              </span>
              <label className="inline-flex items-center justify-center min-h-[42px] px-4 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] text-xs font-bold cursor-pointer hover:border-[#E8590C]">
                {uploadingLogo ? "Uploading..." : logoUrl ? "Change Logo" : "Upload Logo"}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                Business Photos ({photos.length}/8)
              </span>
              <label className="inline-flex items-center justify-center min-h-[42px] px-4 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] text-xs font-bold cursor-pointer hover:border-[#E8590C]">
                {uploadingPhotos ? "Uploading..." : "Add Photos"}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handlePhotosUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {photos.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {photos.map((url, idx) => (
                <div
                  key={url}
                  className="relative aspect-square rounded-xl overflow-hidden border border-[#E6E0D8] dark:border-[#2E343B]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={`Photo ${idx + 1}`} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove photo"
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white text-xs font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}

          <button
            type="submit"
            disabled={profilePending}
            className="w-full sm:w-auto min-h-[46px] px-6 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-sm font-bold transition cursor-pointer disabled:opacity-50"
          >
            {profilePending ? "Saving..." : "Save Business Profile"}
          </button>
        </form>
      )}

      {/* ============================================================
          TAB 3: SERVICES & LISTINGS (SERVICES OFFERED + PROMOTIONS)
         ============================================================ */}
      {activeTab === "services" && (
        <div className="space-y-5">
          {/* Services Offered Card */}
          <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-[#1F2328] dark:text-white">
                Services &amp; Products Offered
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Add key services or products displayed on your Business Hub listing.
              </p>
            </div>

            {profileFeedback && (
              <div
                role={profileFeedback.ok ? "status" : "alert"}
                className={`p-3 rounded-xl text-xs font-semibold border ${
                  profileFeedback.ok
                    ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 text-emerald-800 dark:text-emerald-200"
                    : "bg-red-50 dark:bg-red-950/50 border-red-200 text-red-800 dark:text-red-200"
                }`}
              >
                {profileFeedback.message}
              </div>
            )}

            <div className="flex gap-2">
              <input
                type="text"
                value={newServiceInput}
                onChange={(e) => setNewServiceInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddService();
                  }
                }}
                placeholder="e.g. Solar Installation, Catering, IT Support"
                className="flex-1 h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
              <button
                type="button"
                onClick={handleAddService}
                className="min-h-[44px] px-4 rounded-xl bg-[#1F2328] dark:bg-white text-white dark:text-[#1F2328] text-xs font-bold cursor-pointer shrink-0"
              >
                Add
              </button>
            </div>

            {servicesOffered.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {servicesOffered.map((srv, idx) => (
                  <span
                    key={`${srv}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#9A3412] dark:text-[#FDBA74]"
                  >
                    <span>{srv}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveService(idx)}
                      aria-label={`Remove ${srv}`}
                      className="font-bold hover:text-red-600 cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={profilePending}
              onClick={() => saveBusinessRecord()}
              className="min-h-[44px] px-5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              {profilePending ? "Saving..." : "Save Services List"}
            </button>
          </section>

          {/* Promotions & Offers Card */}
          <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-[#1F2328] dark:text-white">
                Promotions &amp; Featured Offers ({promotions.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Publish seasonal deals directly to EasyLife Business Hub.
              </p>
            </div>

            {promoFeedback && (
              <div
                role={promoFeedback.ok ? "status" : "alert"}
                className={`p-3 rounded-xl text-xs font-semibold border ${
                  promoFeedback.ok
                    ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 text-emerald-800 dark:text-emerald-200"
                    : "bg-red-50 dark:bg-red-950/50 border-red-200 text-red-800 dark:text-red-200"
                }`}
              >
                {promoFeedback.message}
              </div>
            )}

            <form onSubmit={handleCreatePromotion} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={promoTitle}
                  onChange={(e) => setPromoTitle(e.target.value)}
                  placeholder="Offer title (e.g. 15% Off AC Servicing)"
                  className="h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={promoDiscountPct}
                  onChange={(e) => setPromoDiscountPct(e.target.value)}
                  placeholder="Discount % (optional)"
                  className="h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  placeholder="Promo code (optional)"
                  className="h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
                <input
                  type="date"
                  value={promoEndDate}
                  onChange={(e) => setPromoEndDate(e.target.value)}
                  className="h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
              </div>
              <textarea
                rows={2}
                required
                value={promoDescription}
                onChange={(e) => setPromoDescription(e.target.value)}
                placeholder="Describe this offer briefly..."
                className="w-full p-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
              <button
                type="submit"
                disabled={promoPending}
                className="min-h-[44px] px-5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {promoPending ? "Publishing..." : "Publish Offer"}
              </button>
            </form>

            {promotions.length > 0 && (
              <div className="space-y-2.5 pt-2">
                {promotions.map((promo) => (
                  <div
                    key={promo.id}
                    className="p-3.5 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1F2328] dark:text-white truncate">
                        {promo.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        {promo.description}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTogglePromotion(promo)}
                        className="min-h-[36px] px-3 rounded-lg border border-[#E6E0D8] dark:border-[#2E343B] text-xs font-bold cursor-pointer"
                      >
                        {promo.is_active ? "Pause" : "Activate"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePromotion(promo.id)}
                        className="min-h-[36px] px-3 rounded-lg border border-red-200 text-red-600 text-xs font-bold cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ============================================================
          TAB 4: BOOKINGS & SERVICE REQUESTS
         ============================================================ */}
      {activeTab === "bookings" && (
        <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#1F2328] dark:text-white">
                Bookings &amp; Service Requests
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Track repair and facility service requests made for your business.
              </p>
            </div>
            <Link
              href="/post-a-need"
              className="min-h-[42px] inline-flex items-center px-4 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold"
            >
              + New Service Request
            </Link>
          </div>

          {bookings.length === 0 ? (
            <div className="p-8 text-center rounded-2xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] space-y-2">
              <p className="text-sm font-bold text-[#1F2328] dark:text-white">
                No service bookings yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Need electrical, AC, generator, or cleaning work for your business premises?
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {bookings.map((b) => (
                <div
                  key={b.id}
                  className="p-4 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-slate-500">{b.reference_code}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                        {b.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-[#1F2328] dark:text-white truncate">
                      {b.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {b.city} {b.preferred_date ? `• ${b.preferred_date}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      href={`/bookings/${b.id}`}
                      className="min-h-[40px] inline-flex items-center px-3.5 rounded-xl bg-[#1F2328] dark:bg-white text-white dark:text-[#1F2328] text-xs font-bold"
                    >
                      View Booking
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ============================================================
          TAB 5: JOBS & RECRUITMENT (REUSES EmployerJobsClient)
         ============================================================ */}
      {activeTab === "jobs" && (
        <div className="space-y-4">
          <RevenueStreamPausedBanner streamKey="job_posting" compact />
          <EmployerJobsClient initialData={initialJobsData} businessName={name} />
        </div>
      )}

      {/* ============================================================
          TAB 6: SUBSCRIPTIONS, PROMOTIONS, LEADS & PAYMENTS
         ============================================================ */}
      {activeTab === "payments" && (
        <div className="space-y-4">
          <Suspense fallback={null}>
            <BusinessMonetizationPanel
              businessId={business.id}
              businessName={name}
              businessCity={city}
              bundle={monetizationBundle}
            />
          </Suspense>

          <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold text-[#1F2328] dark:text-white">
                  Verification &amp; Booking Payment History
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Your annual verification badge payments and booking payment records.
                </p>
              </div>
              <button
                type="button"
                onClick={() => switchTab("verification")}
                className="min-h-[40px] px-4 rounded-xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] text-xs font-bold cursor-pointer"
              >
                Manage Verification →
              </button>
            </div>

            {verificationPayments.length === 0 && bookingPayments.length === 0 ? (
              <div className="p-6 text-center rounded-2xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] text-xs text-slate-500 dark:text-slate-400">
                No payment transactions recorded yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {verificationPayments.map((vp: any) => (
                  <div
                    key={vp.id}
                    className="p-3.5 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-[#1F2328] dark:text-white truncate">
                        Verified Business/Employer Annual Badge
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                        {vp.reference}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-extrabold text-[#E8590C]">
                        {formatNaira(vp.paid_amount_kobo || vp.expected_amount_kobo)}
                      </p>
                      <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                        {vp.status}
                      </span>
                    </div>
                  </div>
                ))}

                {bookingPayments.map((bp) => (
                  <Link
                    key={bp.id}
                    href={`/bookings/${bp.id}`}
                    className="p-3.5 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] flex items-center justify-between gap-3 hover:border-[#E8590C] transition"
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-[#1F2328] dark:text-white truncate">
                        Booking: {bp.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                        {bp.reference_code}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-extrabold text-[#1F2328] dark:text-white">
                        {formatNaira(bp.agreed_amount_kobo)}
                      </p>
                      <span className="text-[10px] font-bold uppercase text-slate-500">
                        {bp.status.replace(/_/g, " ")}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ============================================================
          TAB 7: VERIFICATION (REUSES GetVerifiedPanel)
         ============================================================ */}
      {activeTab === "verification" && (
        <Suspense fallback={null}>
          <GetVerifiedPanel
            initialSummary={verificationSummary}
            portalLabel="Business/Employer Verification"
          />
        </Suspense>
      )}

      {/* ============================================================
          TAB 8: SETTINGS
         ============================================================ */}
      {activeTab === "settings" && (
        <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-lg font-extrabold text-[#1F2328] dark:text-white">
              Account &amp; Listing Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Signed in as {userEmail || contactEmail} • Role: Business/Employer
            </p>
          </div>

          {profileFeedback && (
            <div
              role={profileFeedback.ok ? "status" : "alert"}
              className={`p-3 rounded-xl text-xs font-semibold border ${
                profileFeedback.ok
                  ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 text-emerald-800 dark:text-emerald-200"
                  : "bg-red-50 dark:bg-red-950/50 border-red-200 text-red-800 dark:text-red-200"
              }`}
            >
              {profileFeedback.message}
            </div>
          )}

          <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B]">
            <div>
              <p className="text-sm font-bold text-[#1F2328] dark:text-white">
                Public Directory Visibility
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Show your business in the public EasyLife Business Hub directory.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isDirectoryListed}
              disabled={profilePending}
              onClick={() => {
                const next = !isDirectoryListed;
                setIsDirectoryListed(next);
                saveBusinessRecord({ isDirectoryListed: next });
              }}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                isDirectoryListed ? "bg-emerald-600" : "bg-slate-300 dark:bg-slate-600"
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                  isDirectoryListed ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <Link
              href="/forgot-password"
              className="min-h-[46px] flex items-center justify-between px-4 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm font-semibold hover:border-[#E8590C] transition"
            >
              <span>Reset / Change Password</span>
              <span className="text-[#E8590C]">→</span>
            </Link>
            <Link
              href="/contact"
              className="min-h-[46px] flex items-center justify-between px-4 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm font-semibold hover:border-[#E8590C] transition"
            >
              <span>Help &amp; Support</span>
              <span className="text-[#E8590C]">→</span>
            </Link>
          </div>

          <form action={logoutAction} className="pt-2 border-t border-[#E6E0D8] dark:border-[#2E343B]">
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-sm font-bold cursor-pointer"
            >
              Log Out
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
