"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createBookingAction,
  getMatchingProfessionalsAction,
} from "@/app/actions/booking";
import {
  optimizeImageForUpload,
  uploadSingleAttachment,
  type PreparedAttachment,
  type UploadedAttachmentPayload,
} from "@/lib/media/compress-image";
import { SelectableWithOther, OTHER_OPTION_VALUE } from "@/components/ui/selectable-with-other";
import type {
  ServiceCategoryItem,
  PublicProfessionalItem,
} from "@/lib/supabase/customer";
import type { CatalogueServiceItem } from "@easylife/shared-types";

export interface PostANeedWizardProps {
  categories: ServiceCategoryItem[];
  subcategories?: ServiceCategoryItem[];
  initialCategory?: string;
  initialSubcategory?: string;
  initialService?: CatalogueServiceItem | null;
  initialPro?: PublicProfessionalItem | null;
  initialCity?: string;
  initialAddress?: string;
  initialTitle?: string;
  initialDescription?: string;
  initialUrgency?: "normal" | "high" | "emergency";
  user: {
    id: string;
    email?: string;
    fullName?: string;
  } | null;
  preloadedPros?: PublicProfessionalItem[];
}

const PILOT_CITIES = ["Port Harcourt", "Lagos", "Abuja"] as const;

const TIME_SLOTS = [
  { id: "Morning (8:00 AM – 12:00 PM)", label: "Morning" },
  { id: "Afternoon (12:00 PM – 4:00 PM)", label: "Afternoon" },
  { id: "Evening (4:00 PM – 7:00 PM)", label: "Evening" },
  { id: "Flexible", label: "Flexible" },
] as const;

export function PostANeedWizard({
  categories,
  subcategories = [],
  initialCategory,
  initialSubcategory,
  initialService,
  initialPro,
  initialCity = "Port Harcourt",
  initialAddress = "",
  initialTitle = "",
  initialDescription = "",
  initialUrgency = "normal",
  user,
  preloadedPros = [],
}: PostANeedWizardProps) {
  const router = useRouter();

  // Essential fields (auto-populated from profile, selected service, or pro)
  const [categoryId, setCategoryId] = useState(
    initialCategory || categories[0]?.id || ""
  );
  const [customCategory, setCustomCategory] = useState("");
  const [subcategoryId, setSubcategoryId] = useState(initialSubcategory || "");
  const [title, setTitle] = useState(initialTitle || initialService?.name || "");
  const [description, setDescription] = useState(initialDescription);
  const [city, setCity] = useState(initialCity || "Port Harcourt");
  const [serviceAddress, setServiceAddress] = useState(initialAddress || "");
  const [preferredDate, setPreferredDate] = useState(() => {
    return new Date().toISOString().split("T")[0];
  });
  const [preferredTimeSlot, setPreferredTimeSlot] = useState<string>(
    TIME_SLOTS[0].id
  );
  const [urgency, setUrgency] = useState<"normal" | "high" | "emergency">(
    initialUrgency || "normal"
  );

  // Optional section toggle & fields
  const [showOptional, setShowOptional] = useState(false);
  const [targetBudgetNaira, setTargetBudgetNaira] = useState("");
  const [additionalInstructions, setAdditionalInstructions] = useState("");
  const [contactPreference, setContactPreference] = useState("in_app");

  // Direct Pro Selection
  const [selectedPro, setSelectedPro] = useState<PublicProfessionalItem | null>(
    initialPro || null
  );
  const [matchingPros, setMatchingPros] =
    useState<PublicProfessionalItem[]>(preloadedPros);
  const [loadingPros, setLoadingPros] = useState(false);

  // Photo / Attachment state
  const [attachments, setAttachments] = useState<PreparedAttachment[]>([]);
  const [isOptimizingFiles, setIsOptimizingFiles] = useState(false);
  const [submissionStage, setSubmissionStage] = useState("");
  const submittingRef = useRef(false);

  // Submission & Auth Gate state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [showAuthGate, setShowAuthGate] = useState(false);
  const [createdBooking, setCreatedBooking] = useState<{
    id: string;
    referenceCode: string;
  } | null>(null);

  const availableSubcategories = useMemo(() => {
    if (!categoryId || categoryId === OTHER_OPTION_VALUE) return [];
    return subcategories
      .filter((s) => s.parent_id === categoryId)
      .sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name));
  }, [subcategories, categoryId]);

  const selectedCategoryObj = useMemo(
    () => categories.find((c) => c.id === categoryId) || null,
    [categories, categoryId]
  );

  const selectedSubcategoryObj = useMemo(
    () => subcategories.find((s) => s.id === subcategoryId) || null,
    [subcategories, subcategoryId]
  );

  const returnHref = useMemo(() => {
    const sp = new URLSearchParams();
    if (categoryId && categoryId !== OTHER_OPTION_VALUE) sp.set("category", categoryId);
    if (subcategoryId) sp.set("subcategory", subcategoryId);
    if (selectedPro?.professional_id) sp.set("pro", selectedPro.professional_id);
    if (city) sp.set("city", city);
    const qs = sp.toString();
    return qs ? `/post-a-need?${qs}` : "/post-a-need";
  }, [categoryId, subcategoryId, selectedPro, city]);

  // Refresh matching pros when category or city changes (only if not pre-locked to a pro)
  useEffect(() => {
    if (initialPro) return;
    let active = true;
    async function loadPros() {
      setLoadingPros(true);
      try {
        const pros = await getMatchingProfessionalsAction({
          city,
          categoryId: categoryId && categoryId !== OTHER_OPTION_VALUE ? categoryId : undefined,
          subcategoryId: subcategoryId || undefined,
          limit: 4,
        });
        if (active) setMatchingPros(pros);
      } catch {
        // Non-blocking
      } finally {
        if (active) setLoadingPros(false);
      }
    }
    loadPros();
    return () => {
      active = false;
    };
  }, [city, categoryId, subcategoryId, initialPro]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    setSubmissionError(null);
    const files = Array.from(e.target.files);
    e.target.value = "";

    const remaining = Math.max(0, 5 - attachments.length);
    if (remaining === 0) {
      setSubmissionError("You can attach up to 5 photos or files.");
      return;
    }

    const allowed = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
    const maxBytes = 8 * 1024 * 1024;
    const valid = files
      .filter((f) => {
        const ext = f.name.toLowerCase().split(".").pop() || "";
        return (
          (allowed.has((f.type || "").toLowerCase()) ||
            ["jpg", "jpeg", "png", "webp", "pdf"].includes(ext)) &&
          f.size > 0 &&
          f.size <= maxBytes
        );
      })
      .slice(0, remaining);

    if (valid.length === 0) {
      setSubmissionError("Please choose JPEG, PNG, WebP, or PDF files up to 8MB.");
      return;
    }

    setIsOptimizingFiles(true);
    try {
      const prepared = await Promise.all(
        valid.map(async (rawFile) => {
          const optimized = await optimizeImageForUpload(rawFile);
          return {
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            name: optimized.name,
            originalSize: rawFile.size,
            size: optimized.size,
            type: optimized.type || rawFile.type || "application/octet-stream",
            file: optimized,
            status: "ready" as const,
            progress: 0,
          };
        })
      );
      setAttachments((prev) => [...prev, ...prepared].slice(0, 5));
    } finally {
      setIsOptimizingFiles(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || isSubmitting || isOptimizingFiles) return;

    const errs: Record<string, string> = {};
    if (!categoryId) errs.categoryId = "Choose a service category.";
    if (categoryId === OTHER_OPTION_VALUE && customCategory.trim().length < 2) {
      errs.categoryId = "Enter your service type.";
    }
    if (description.trim().length < 10) {
      errs.description = "Please briefly describe what you need (at least 10 characters).";
    }
    if (serviceAddress.trim().length < 4) {
      errs.serviceAddress = "Enter the street or area where the service is needed.";
    }
    if (!city.trim()) {
      errs.city = "Select or enter your city.";
    }

    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    if (!user) {
      setShowAuthGate(true);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmissionError(null);

    try {
      let uploadedAttachments: UploadedAttachmentPayload[] = [];
      if (attachments.length > 0) {
        setSubmissionStage(`Uploading ${attachments.length} photo${attachments.length === 1 ? "" : "s"}...`);
        const uploadResults = await Promise.allSettled(
          attachments.map(async (item): Promise<UploadedAttachmentPayload> => {
            if (item.status === "uploaded" && item.storagePath) {
              return {
                storage_bucket: item.storageBucket || "booking-attachments",
                storage_path: item.storagePath,
                file_name: item.name,
                mime_type: item.type || "application/octet-stream",
                file_size_bytes: item.size,
              };
            }
            const uploaded = await uploadSingleAttachment({
              bucketId: "booking-attachments",
              file: item.file,
            });
            setAttachments((prev) =>
              prev.map((a) =>
                a.id === item.id
                  ? {
                      ...a,
                      status: "uploaded",
                      progress: 100,
                      storagePath: uploaded.storage_path,
                      storageBucket: uploaded.storage_bucket,
                    }
                  : a
              )
            );
            return uploaded;
          })
        );

        const failedCount = uploadResults.filter((r) => r.status === "rejected").length;
        if (failedCount > 0) {
          throw new Error(
            `${failedCount} file(s) failed to upload. Please remove or try submitting again.`
          );
        }
        uploadedAttachments = uploadResults
          .filter((r): r is PromiseFulfilledResult<UploadedAttachmentPayload> => r.status === "fulfilled")
          .map((r) => r.value);
      }

      setSubmissionStage("Submitting your request...");

      // Auto-derive concise summary title if customer didn't type one
      const autoTitle =
        title.trim() ||
        initialService?.name ||
        selectedSubcategoryObj?.name ||
        (categoryId === OTHER_OPTION_VALUE ? customCategory.trim() : selectedCategoryObj?.name) ||
        description.trim().slice(0, 60);

      const formData = new FormData();
      formData.set("categoryId", categoryId);
      if (categoryId === OTHER_OPTION_VALUE) {
        formData.set("customCategory", customCategory.trim());
        formData.set("isCustomTask", "true");
      }
      if (subcategoryId) formData.set("subcategoryId", subcategoryId);
      if (initialService?.id) formData.set("serviceId", initialService.id);
      if (selectedPro?.professional_id) {
        formData.set("professionalId", selectedPro.professional_id);
      }
      formData.set("title", autoTitle);
      formData.set("description", description.trim());
      formData.set("city", city.trim());
      formData.set("serviceAddress", serviceAddress.trim());
      formData.set("preferredDate", preferredDate || "");
      formData.set("preferredTimeSlot", preferredTimeSlot);
      formData.set("urgency", urgency);
      if (targetBudgetNaira.trim()) formData.set("budgetEstimateNaira", targetBudgetNaira.trim());
      if (additionalInstructions.trim()) {
        formData.set("additionalInstructions", additionalInstructions.trim());
      }
      formData.set("contactPreference", contactPreference);
      formData.set("attachmentsJson", JSON.stringify(uploadedAttachments));

      const res = await createBookingAction(
        { status: "idle", message: "" },
        formData
      );

      if (res.status === "success" && res.bookingId && res.referenceCode) {
        setCreatedBooking({
          id: res.bookingId,
          referenceCode: res.referenceCode,
        });
      } else {
        setSubmissionError(res.message || "Could not submit your booking. Please try again.");
        if (res.fieldErrors) setFieldErrors(res.fieldErrors);
      }
    } catch (err) {
      setSubmissionError(
        err instanceof Error ? err.message : "Something went wrong. Please try again."
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
      setSubmissionStage("");
    }
  };

  // Clear Confirmation Screen
  if (createdBooking) {
    return (
      <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 sm:p-8 text-center space-y-5 shadow-xs">
        <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-2xl font-black">
          ✓
        </div>
        <div className="space-y-1.5">
          <span className="inline-block px-3 py-1 rounded-full text-xs font-mono font-bold bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C]">
            {createdBooking.referenceCode}
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold text-[#1F2328] dark:text-white">
            {selectedPro ? "Booking Request Sent!" : "Your Need Has Been Posted!"}
          </h2>
          <p className="text-sm text-[#4A525C] dark:text-[#C3C8CF] max-w-md mx-auto">
            {selectedPro
              ? `${selectedPro.business_name} has been notified and will review your request shortly.`
              : `Verified professionals in ${city} have been notified and will send clear quotes soon.`}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <Link
            href={`/bookings/${createdBooking.id}`}
            className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center px-6 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-sm font-bold transition shadow-xs"
          >
            View Booking &amp; Quotes →
          </Link>
          <button
            type="button"
            onClick={() => {
              setCreatedBooking(null);
              setDescription("");
              setAttachments([]);
              router.refresh();
            }}
            className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center px-5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm font-semibold text-[#1F2328] dark:text-white cursor-pointer"
          >
            Submit Another Request
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-7 shadow-xs space-y-5"
    >
      {/* Auto-populated Selected Professional Banner */}
      {selectedPro && (
        <div className="p-3.5 rounded-2xl bg-[#FCEBDD]/60 dark:bg-[#E8590C]/15 border border-[#E8590C]/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#1F2328] text-white font-bold text-sm flex items-center justify-center overflow-hidden shrink-0">
              {selectedPro.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selectedPro.avatar_url}
                  alt={selectedPro.business_name}
                  className="w-full h-full object-cover"
                />
              ) : (
                selectedPro.business_name.slice(0, 2).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#E8590C]">
                Direct Booking With
              </p>
              <p className="text-sm font-extrabold text-[#1F2328] dark:text-white truncate">
                {selectedPro.business_name}
              </p>
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] truncate">
                {selectedPro.primary_city}
                {(selectedPro.base_callout_fee_kobo ?? 0) > 0
                  ? ` • From ₦${Math.round((selectedPro.base_callout_fee_kobo ?? 0) / 100).toLocaleString()}`
                  : ""}
              </p>
            </div>
          </div>
          {!initialPro && (
            <button
              type="button"
              onClick={() => setSelectedPro(null)}
              className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#E8590C] px-2 py-1 cursor-pointer shrink-0"
            >
              Change
            </button>
          )}
        </div>
      )}

      {/* Auto-populated Selected Service Banner */}
      {initialService && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#4A525C] dark:text-[#C3C8CF]">
            Selected Service:{" "}
            <strong className="text-[#1F2328] dark:text-white">{initialService.name}</strong>
          </span>
          {initialService.base_price_min_kobo > 0 && (
            <span className="font-bold text-[#E8590C] shrink-0">
              From ₦{Math.round(initialService.base_price_min_kobo / 100).toLocaleString()}
            </span>
          )}
        </div>
      )}

      {submissionError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-200"
        >
          {submissionError}
        </div>
      )}

      {showAuthGate && !user && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 space-y-3"
        >
          <p className="text-sm font-bold text-amber-950 dark:text-amber-200">
            Sign in to submit your request
          </p>
          <p className="text-xs text-amber-900 dark:text-amber-300">
            Create a free EasyLife account or log in so professionals can send you quotes and updates.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Link
              href={`/login?next=${encodeURIComponent(returnHref)}`}
              className="min-h-[42px] inline-flex items-center px-4 rounded-xl bg-[#E8590C] text-white text-xs font-bold"
            >
              Sign In →
            </Link>
            <Link
              href={`/register?next=${encodeURIComponent(returnHref)}`}
              className="min-h-[42px] inline-flex items-center px-4 rounded-xl border border-amber-300 dark:border-amber-700 text-xs font-bold text-amber-950 dark:text-amber-200"
            >
              Create Account
            </Link>
          </div>
        </div>
      )}

      {/* 1. WHAT DO YOU NEED? */}
      <div className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="need-category"
              className="block text-xs font-bold text-[#1F2328] dark:text-slate-200 mb-1.5"
            >
              Service Category *
            </label>
            <select
              id="need-category"
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setSubcategoryId("");
              }}
              className="w-full h-12 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm font-medium text-[#1F2328] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value={OTHER_OPTION_VALUE}>Other service...</option>
            </select>
            {fieldErrors.categoryId && (
              <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.categoryId}</p>
            )}
          </div>

          {categoryId === OTHER_OPTION_VALUE ? (
            <div>
              <label
                htmlFor="need-custom-cat"
                className="block text-xs font-bold text-[#1F2328] dark:text-slate-200 mb-1.5"
              >
                Specify Service *
              </label>
              <input
                id="need-custom-cat"
                type="text"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="e.g. Borehole repair, Event DJ"
                className="w-full h-12 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
              />
            </div>
          ) : availableSubcategories.length > 0 ? (
            <div>
              <label
                htmlFor="need-subcategory"
                className="block text-xs font-bold text-[#1F2328] dark:text-slate-200 mb-1.5"
              >
                Specific Service <span className="font-normal text-slate-400">(Optional)</span>
              </label>
              <select
                id="need-subcategory"
                value={subcategoryId}
                onChange={(e) => {
                  const next = e.target.value;
                  setSubcategoryId(next);
                  const found = availableSubcategories.find((s) => s.id === next);
                  if (found && !title.trim()) setTitle(found.name);
                }}
                className="w-full h-12 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm font-medium text-[#1F2328] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
              >
                <option value="">Any / Not sure yet</option>
                {availableSubcategories.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        <div>
          <label
            htmlFor="need-description"
            className="block text-xs font-bold text-[#1F2328] dark:text-slate-200 mb-1.5"
          >
            Describe what you need *
          </label>
          <textarea
            id="need-description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Write in simple words — e.g. My 1.5HP split AC is blowing warm air and needs servicing."
            className="w-full p-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm sm:text-base text-[#1F2328] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
          />
          {fieldErrors.description && (
            <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.description}</p>
          )}
        </div>
      </div>

      {/* 2. WHERE & WHEN? */}
      <div className="space-y-3.5 pt-3 border-t border-[#E6E0D8]/70 dark:border-[#2E343B]">
        <div>
          <span className="block text-xs font-bold text-[#1F2328] dark:text-slate-200 mb-1.5">
            City *
          </span>
          <div className="flex flex-wrap gap-2">
            {PILOT_CITIES.map((c) => {
              const active = city === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCity(c)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    active
                      ? "bg-[#E8590C] text-white border-[#E8590C]"
                      : "bg-[#FAF7F3] dark:bg-[#15181C] text-[#1F2328] dark:text-slate-200 border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C]"
                  }`}
                >
                  {c}
                </button>
              );
            })}
            <div className="min-w-[150px] flex-1">
              <SelectableWithOther
                id="need-city-custom"
                name="city"
                value={city}
                onChange={setCity}
                options={[...PILOT_CITIES]}
                otherLabel="Other city..."
                customPlaceholder="Type your city"
                className="w-full h-10 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-xs font-semibold"
                inputClassName="w-full h-10 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-xs"
              />
            </div>
          </div>
          {fieldErrors.city && (
            <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.city}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="need-address"
            className="block text-xs font-bold text-[#1F2328] dark:text-slate-200 mb-1.5"
          >
            Service Address or Area *
          </label>
          <input
            id="need-address"
            type="text"
            value={serviceAddress}
            onChange={(e) => setServiceAddress(e.target.value)}
            placeholder="e.g. 14 Stadium Road, GRA Phase 2"
            className="w-full h-12 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm sm:text-base text-[#1F2328] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
          />
          {fieldErrors.serviceAddress && (
            <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.serviceAddress}</p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="need-date"
              className="block text-xs font-bold text-[#1F2328] dark:text-slate-200 mb-1.5"
            >
              Preferred Date
            </label>
            <input
              id="need-date"
              type="date"
              value={preferredDate}
              onChange={(e) => setPreferredDate(e.target.value)}
              className="w-full h-12 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
            />
          </div>

          <div>
            <span className="block text-xs font-bold text-[#1F2328] dark:text-slate-200 mb-1.5">
              Time of Day
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {TIME_SLOTS.map((slot) => (
                <button
                  key={slot.id}
                  type="button"
                  onClick={() => setPreferredTimeSlot(slot.id)}
                  className={`min-h-[48px] px-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                    preferredTimeSlot === slot.id
                      ? "bg-[#1F2328] dark:bg-[#E8590C] text-white border-[#1F2328] dark:border-[#E8590C]"
                      : "bg-[#FAF7F3] dark:bg-[#15181C] text-slate-600 dark:text-slate-300 border-[#E6E0D8] dark:border-[#2E343B]"
                  }`}
                >
                  {slot.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Simple Urgency Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-500 dark:text-slate-400 mr-1">
            Urgency:
          </span>
          {(
            [
              { id: "normal", label: "Standard" },
              { id: "high", label: "Urgent (Soon)" },
              { id: "emergency", label: "Emergency" },
            ] as const
          ).map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => setUrgency(u.id)}
              className={`min-h-[36px] px-3 rounded-full text-xs font-bold border transition cursor-pointer ${
                urgency === u.id
                  ? u.id === "emergency"
                    ? "bg-red-600 text-white border-red-600"
                    : "bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] border-[#E8590C]"
                  : "bg-white dark:bg-[#15181C] text-slate-600 dark:text-slate-300 border-[#E6E0D8] dark:border-[#2E343B]"
              }`}
            >
              {u.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3. QUICK PHOTO UPLOAD + CLEARLY OPTIONAL EXTRAS */}
      <div className="space-y-3 pt-3 border-t border-[#E6E0D8]/70 dark:border-[#2E343B]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl border border-dashed border-[#E8590C]/60 bg-[#FCEBDD]/40 dark:bg-[#E8590C]/10 text-xs font-bold text-[#E8590C] hover:bg-[#FCEBDD] transition cursor-pointer">
            <span>
              {isOptimizingFiles
                ? "Preparing photos..."
                : `📷 Add Photos (${attachments.length}/5) — Optional`}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              multiple
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => setShowOptional((prev) => !prev)}
            aria-expanded={showOptional}
            className="min-h-[40px] px-3 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#E8590C] cursor-pointer"
          >
            {showOptional ? "Hide optional details ▲" : "More optional details (Budget, Pro) ▼"}
          </button>
        </div>

        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {attachments.map((att, idx) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B] text-xs font-medium"
              >
                <span className="truncate max-w-[160px]">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label={`Remove ${att.name}`}
                  className="text-red-600 font-bold cursor-pointer"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {showOptional && (
          <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B] space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="need-title-opt"
                  className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Short Title <span className="font-normal">(Optional)</span>
                </label>
                <input
                  id="need-title-opt"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Auto-filled if left blank"
                  className="w-full h-11 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="need-budget-opt"
                  className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1"
                >
                  Target Budget in ₦ <span className="font-normal">(Optional)</span>
                </label>
                <input
                  id="need-budget-opt"
                  type="number"
                  min={0}
                  value={targetBudgetNaira}
                  onChange={(e) => setTargetBudgetNaira(e.target.value)}
                  placeholder="e.g. 25000"
                  className="w-full h-11 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="need-instructions-opt"
                className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1"
              >
                Access / Gate Notes <span className="font-normal">(Optional)</span>
              </label>
              <input
                id="need-instructions-opt"
                type="text"
                value={additionalInstructions}
                onChange={(e) => setAdditionalInstructions(e.target.value)}
                placeholder="e.g. Call at estate gate, ask for Flat 4"
                className="w-full h-11 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm"
              />
            </div>

            {!initialPro && matchingPros.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Prefer a specific pro? <span className="font-normal">(Optional)</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {matchingPros.map((p) => {
                    const picked = selectedPro?.professional_id === p.professional_id;
                    return (
                      <button
                        key={p.professional_id}
                        type="button"
                        onClick={() => setSelectedPro(picked ? null : p)}
                        className={`text-left p-2.5 rounded-xl border text-xs transition cursor-pointer ${
                          picked
                            ? "bg-[#FCEBDD] dark:bg-[#E8590C]/20 border-[#E8590C] font-bold"
                            : "bg-white dark:bg-[#15181C] border-[#E6E0D8] dark:border-[#2E343B]"
                        }`}
                      >
                        <p className="font-bold text-[#1F2328] dark:text-white truncate">
                          {p.business_name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {p.primary_city} • ★ {Number(p.average_rating || 0).toFixed(1)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {loadingPros && (
              <p className="text-[11px] text-slate-400">Checking available professionals in {city}...</p>
            )}
          </div>
        )}
      </div>

      {/* 4. SINGLE CLEAR PRIMARY SUBMIT CTA */}
      <div className="pt-2 space-y-2">
        <button
          type="submit"
          disabled={isSubmitting || isOptimizingFiles}
          className="w-full min-h-[52px] rounded-2xl bg-[#E8590C] hover:bg-[#C84A06] active:scale-[0.99] text-white text-sm sm:text-base font-extrabold shadow-sm transition cursor-pointer disabled:opacity-50"
        >
          {isSubmitting
            ? submissionStage || "Submitting..."
            : selectedPro
            ? `Book ${selectedPro.business_name} →`
            : "Post My Need & Get Quotes →"}
        </button>
        <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">
          Free to submit • Pay online via Paystack or directly to your pro • Only pay when you approve a quote
        </p>
      </div>
    </form>
  );
}
