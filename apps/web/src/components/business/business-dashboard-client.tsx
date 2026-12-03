"use client";

import React, { useState, useTransition } from "react";
import Link from "next/link";
import type { BusinessPromotionRow } from "@easylife/shared-types";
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
  business: BusinessProfileData;
  initialPromotions: BusinessPromotionRow[];
  activeJobsCount: number;
  totalApplicantsCount: number;
}

export function BusinessDashboardClient({
  business,
  initialPromotions,
  activeJobsCount,
  totalApplicantsCount,
}: BusinessDashboardClientProps) {
  const [activeTab, setActiveTab] = useState<"profile" | "promotions">("profile");

  // Profile form state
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
  const [profileFeedback, setProfileFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Promotions state
  const [promotions, setPromotions] = useState<BusinessPromotionRow[]>(initialPromotions);
  const [promoTitle, setPromoTitle] = useState("");
  const [promoDescription, setPromoDescription] = useState("");
  const [promoDiscountPct, setPromoDiscountPct] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [promoEndDate, setPromoEndDate] = useState("");
  const [promoConditions, setPromoConditions] = useState("");
  const [promoPending, startPromoTransition] = useTransition();
  const [promoFeedback, setPromoFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const activePromosCount = promotions.filter((p) => p.is_active).length;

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
      if (!uploaded.public_url) {
        throw new Error("Could not resolve public logo URL.");
      }
      setLogoUrl(uploaded.public_url);
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : "Failed to upload business logo."
      );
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
      const selected = files.slice(0, remaining);
      const uploadedUrls: string[] = [];
      for (const rawFile of selected) {
        const optimized = await optimizeImageForUpload(rawFile);
        const uploaded = await uploadSingleAttachment({
          bucketId: "portfolio-media",
          file: optimized,
        });
        if (uploaded.public_url) {
          uploadedUrls.push(uploaded.public_url);
        }
      }
      setPhotos((prev) => [...prev, ...uploadedUrls].slice(0, 8));
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : "Failed to upload one or more photos."
      );
    } finally {
      setUploadingPhotos(false);
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);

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
    formData.set("isDirectoryListed", isDirectoryListed ? "true" : "false");

    startProfileTransition(async () => {
      const res = await updateBusinessProfileAction(formData);
      setProfileFeedback(res);
    });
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
    <div className="space-y-8">
      {/* Header Banner */}
      <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 sm:p-8 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={`${name} logo`}
                className="w-16 h-16 rounded-2xl object-cover border border-[#E6E0D8] dark:border-[#2E343B] shrink-0 bg-white"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 border border-[#E8590C]/30 text-[#E8590C] font-black text-2xl flex items-center justify-center shrink-0">
                {name.slice(0, 1).toUpperCase() || "B"}
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C]">
                  {businessCategory}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    isDirectoryListed
                      ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {isDirectoryListed ? "✓ Listed in Directory" : "Hidden from Directory"}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1F2328] dark:text-white mt-1.5">
                {name}
              </h1>
              <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
                {city}, {stateName} • Manage your public profile, promotions, and job openings.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href={`/business-hub/${business.slug}`}
              className="px-4 py-2.5 rounded-xl text-xs font-bold border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-[#1F2328] dark:text-white hover:border-[#E8590C] transition"
            >
              View Public Profile &rarr;
            </Link>
            <Link
              href="/jobs/post"
              className="px-4 py-2.5 rounded-xl text-xs font-bold border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-[#1F2328] dark:text-white hover:border-[#E8590C] transition"
            >
              + Post a Job Opening
            </Link>
            <Link
              href="/post-a-need"
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-[#E8590C] hover:bg-[#C84A06] text-white shadow-xs transition"
            >
              Book a Repair Pro
            </Link>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6 pt-6 border-t border-[#E6E0D8] dark:border-[#2E343B]">
          <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B]">
            <p className="text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF]">
              Products &amp; Services Listed
            </p>
            <p className="text-2xl font-black text-[#1F2328] dark:text-white mt-1">
              {servicesOffered.length}
            </p>
            <p className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
              {photos.length} business {photos.length === 1 ? "photo" : "photos"} uploaded
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B]">
            <p className="text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF]">
              Active Promotions &amp; Deals
            </p>
            <p className="text-2xl font-black text-[#E8590C] mt-1">
              {activePromosCount}
            </p>
            <p className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
              {promotions.length} total published offers
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF]">
                Job Openings &amp; Applicants
              </p>
              <p className="text-2xl font-black text-[#1F2328] dark:text-white mt-1">
                {activeJobsCount}
              </p>
              <p className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
                {totalApplicantsCount} applicant{totalApplicantsCount === 1 ? "" : "s"} received
              </p>
            </div>
            <Link
              href="/business/jobs"
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] text-[#E8590C] transition"
            >
              Manage &rarr;
            </Link>
          </div>
        </div>
      </div>

      {/* Section Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("profile")}
          className={`px-5 py-2.5 rounded-xl text-sm font-bold transition cursor-pointer ${
            activeTab === "profile"
              ? "bg-[#1F2328] dark:bg-[#E8590C] text-white shadow-xs"
              : "bg-white dark:bg-[#1F2328] text-[#4A525C] dark:text-[#C3C8CF] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C]"
          }`}
        >
          1. Business Profile, Products &amp; Photos
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("promotions")}
          className={`px-5 py-2.5 rounded-xl text-sm font-bold transition cursor-pointer ${
            activeTab === "promotions"
              ? "bg-[#1F2328] dark:bg-[#E8590C] text-white shadow-xs"
              : "bg-white dark:bg-[#1F2328] text-[#4A525C] dark:text-[#C3C8CF] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C]"
          }`}
        >
          2. Promotions, Discounts &amp; Seasonal Deals ({activePromosCount})
        </button>
      </div>

      {/* TAB 1: BUSINESS PROFILE EDITOR */}
      {activeTab === "profile" && (
        <form
          onSubmit={handleSaveProfile}
          className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 sm:p-8 shadow-xs space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#E6E0D8] dark:border-[#2E343B]">
            <div>
              <h2 className="text-lg font-bold text-[#1F2328] dark:text-white">
                Business Directory Profile
              </h2>
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF]">
                Keep your business details, products, photos, and contact info up to date so local customers can find you easily.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1F2328] dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={isDirectoryListed}
                onChange={(e) => setIsDirectoryListed(e.target.checked)}
                className="w-4 h-4 rounded accent-[#E8590C]"
              />
              <span>Show in Public Directory</span>
            </label>
          </div>

          {profileFeedback && (
            <div
              className={`p-4 rounded-xl text-xs font-semibold ${
                profileFeedback.ok
                  ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                  : "bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800"
              }`}
            >
              {profileFeedback.message}
            </div>
          )}

          {mediaError && (
            <div className="p-3.5 rounded-xl text-xs font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              {mediaError}
            </div>
          )}

          {/* Core Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Business Name *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="h-11 w-full px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/30 focus:border-[#E8590C]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Business Category *
              </label>
              <SelectableWithOther
                options={BUSINESS_CATEGORIES}
                value={businessCategory}
                onChange={setBusinessCategory}
                otherLabel="Other (Enter your category)"
                customPlaceholder="Enter your business category..."
                required
                className="h-11 w-full px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/30 focus:border-[#E8590C]"
              />
            </div>
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              Business Description
            </label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain what your business offers, who you serve, and why customers should choose you..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/30 focus:border-[#E8590C]"
            />
          </div>

          {/* Products & Services Offered */}
          <div className="space-y-2.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              Products &amp; Services Offered
            </label>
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
                placeholder="Type a product or service and click Add (e.g. Solar Installations)"
                className="h-10 flex-1 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/30 focus:border-[#E8590C]"
              />
              <button
                type="button"
                onClick={handleAddService}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[#1F2328] dark:bg-[#E8590C] text-white hover:opacity-90 transition cursor-pointer"
              >
                + Add
              </button>
            </div>
            {servicesOffered.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {servicesOffered.map((srv, idx) => (
                  <span
                    key={`${srv}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] border border-[#E8590C]/30"
                  >
                    <span>{srv}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveService(idx)}
                      className="hover:text-red-600 font-bold cursor-pointer"
                      aria-label={`Remove ${srv}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Logo & Business Photos */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#E6E0D8] dark:border-[#2E343B]">
            {/* Logo Upload */}
            <div className="space-y-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Business Logo
                </h3>
                <p className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF]">
                  Upload a square logo (JPEG, PNG, or WebP, up to 5MB).
                </p>
              </div>
              <div className="flex items-center gap-4">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt="Business logo preview"
                    className="w-16 h-16 rounded-2xl object-cover border border-[#E6E0D8] dark:border-[#2E343B] bg-white"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-[#FAF7F3] dark:bg-[#15181C] border border-dashed border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-center text-xs text-slate-400">
                    No Logo
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] cursor-pointer transition">
                    {uploadingLogo ? "Uploading..." : logoUrl ? "Change Logo" : "Upload Logo"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleLogoUpload}
                      disabled={uploadingLogo}
                      className="hidden"
                    />
                  </label>
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoUrl(null)}
                      className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Business Photos Upload */}
            <div className="space-y-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Business Photographs ({photos.length} / 8)
                </h3>
                <p className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF]">
                  Show your storefront, workspace, products, or completed work.
                </p>
              </div>
              <div>
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] cursor-pointer transition">
                  <span>{uploadingPhotos ? "Uploading Photos..." : "+ Upload Business Photos"}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={handlePhotosUpload}
                    disabled={uploadingPhotos || photos.length >= 8}
                    className="hidden"
                  />
                </label>
              </div>
              {photos.length > 0 && (
                <div className="grid grid-cols-4 gap-2 pt-1">
                  {photos.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="relative group aspect-square rounded-xl overflow-hidden border border-[#E6E0D8] dark:border-[#2E343B]">
                      <img
                        src={url}
                        alt={`Business photo ${idx + 1}`}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white text-xs flex items-center justify-center opacity-90 hover:bg-red-600 cursor-pointer"
                        title="Remove photo"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Contact & Location */}
          <div className="pt-4 border-t border-[#E6E0D8] dark:border-[#2E343B] space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Contact &amp; Location Details
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Business Email *
                </label>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  required
                  className="h-11 w-full px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+234 803 000 0000"
                  className="h-11 w-full px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Website (Optional)
                </label>
                <input
                  type="text"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://yourbusiness.ng"
                  className="h-11 w-full px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Street Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Plot 12 Stadium Road, GRA"
                  className="h-11 w-full px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  City *
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  required
                  className="h-11 w-full px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  State *
                </label>
                <input
                  type="text"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  required
                  className="h-11 w-full px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="submit"
              disabled={profilePending || uploadingLogo || uploadingPhotos}
              className="px-6 py-3 rounded-xl text-sm font-bold bg-[#E8590C] hover:bg-[#C84A06] text-white shadow-sm transition disabled:opacity-50 cursor-pointer"
            >
              {profilePending ? "Saving Changes..." : "Save Business Profile"}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: PROMOTIONS, DISCOUNTS & SEASONAL DEALS */}
      {activeTab === "promotions" && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Publish New Deal Form */}
          <form
            onSubmit={handleCreatePromotion}
            className="lg:col-span-2 bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 shadow-xs space-y-4 h-fit"
          >
            <div>
              <h2 className="text-base font-bold text-[#1F2328] dark:text-white">
                Publish a Promotion or Deal
              </h2>
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
                Promote discounts and seasonal offers directly on the EasyLife Business Hub.
              </p>
            </div>

            {promoFeedback && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold ${
                  promoFeedback.ok
                    ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                    : "bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800"
                }`}
              >
                {promoFeedback.message}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Deal Title *
              </label>
              <input
                type="text"
                value={promoTitle}
                onChange={(e) => setPromoTitle(e.target.value)}
                required
                placeholder="e.g. 15% Off End-of-Month Solar Bundle"
                className="h-10 w-full px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Discount % (Optional)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={promoDiscountPct}
                  onChange={(e) => setPromoDiscountPct(e.target.value)}
                  placeholder="15"
                  className="h-10 w-full px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Promo Code (Optional)
                </label>
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="SAVE15"
                  className="h-10 w-full px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Valid Until (Optional)
              </label>
              <input
                type="date"
                value={promoEndDate}
                onChange={(e) => setPromoEndDate(e.target.value)}
                className="h-10 w-full px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Offer Description *
              </label>
              <textarea
                rows={3}
                value={promoDescription}
                onChange={(e) => setPromoDescription(e.target.value)}
                required
                placeholder="Explain what customers get with this promotion..."
                className="w-full px-3 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Terms &amp; Conditions (Optional)
              </label>
              <input
                type="text"
                value={promoConditions}
                onChange={(e) => setPromoConditions(e.target.value)}
                placeholder="e.g. Valid for orders above ₦50,000"
                className="h-10 w-full px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={promoPending}
              className="w-full py-3 rounded-xl text-sm font-bold bg-[#E8590C] hover:bg-[#C84A06] text-white shadow-xs transition disabled:opacity-50 cursor-pointer"
            >
              {promoPending ? "Publishing..." : "Publish Promotion"}
            </button>
          </form>

          {/* Existing Promotions List */}
          <div className="lg:col-span-3 space-y-4">
            <h2 className="text-base font-bold text-[#1F2328] dark:text-white">
              Your Published Promotions ({promotions.length})
            </h2>

            {promotions.length === 0 ? (
              <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-10 text-center space-y-2">
                <p className="text-sm font-bold text-[#1F2328] dark:text-white">
                  No promotions published yet
                </p>
                <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] max-w-sm mx-auto">
                  Use the form on the left to share a discount or seasonal deal with EasyLife visitors in {city}.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {promotions.map((promo) => (
                  <div
                    key={promo.id}
                    className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 shadow-xs space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              promo.is_active
                                ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                            }`}
                          >
                            {promo.is_active ? "Active" : "Paused"}
                          </span>
                          {promo.discount_percentage && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400">
                              {promo.discount_percentage}% OFF
                            </span>
                          )}
                          {promo.discount_code && (
                            <span className="px-2 py-0.5 rounded font-mono text-[11px] font-bold bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B]">
                              {promo.discount_code}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold text-[#1F2328] dark:text-white">
                          {promo.title}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={promoPending}
                          onClick={() => handleTogglePromotion(promo)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] transition cursor-pointer"
                        >
                          {promo.is_active ? "Pause" : "Activate"}
                        </button>
                        <button
                          type="button"
                          disabled={promoPending}
                          onClick={() => handleDeletePromotion(promo.id)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold text-red-600 border border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] leading-relaxed">
                      {promo.description}
                    </p>

                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                      {promo.end_date && (
                        <span>
                          Expires: {new Date(promo.end_date).toLocaleDateString()}
                        </span>
                      )}
                      {promo.conditions && <span>Terms: {promo.conditions}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Need a Repair Pro Callout */}
      <div className="rounded-3xl bg-[#1F2328] border border-[#2E343B] p-6 sm:p-8 text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
        <div className="space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#E8590C]">
            Business Repairs &amp; Trade Services
          </span>
          <h3 className="text-lg font-bold text-white">
            Need a verified technician for your office, shop, or workshop?
          </h3>
          <p className="text-xs sm:text-sm text-[#C3C8CF] max-w-2xl">
            Request quotes from vetted electricians, plumbers, AC technicians, generator mechanics, and cleaners anytime—with safe escrow payment protection.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 shrink-0">
          <Link
            href="/post-a-need"
            className="px-5 py-2.5 rounded-xl text-xs font-bold bg-[#E8590C] hover:bg-[#C84A06] text-white transition"
          >
            Post a Repair Request &rarr;
          </Link>
          <Link
            href="/services"
            className="px-5 py-2.5 rounded-xl text-xs font-bold border border-white/25 text-white hover:bg-white/10 transition"
          >
            Browse Services
          </Link>
        </div>
      </div>
    </div>
  );
}
