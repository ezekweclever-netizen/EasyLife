"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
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
import { Icon } from "@/components/site/icons";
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

const PILOT_CITIES_CONFIG = [
  {
    name: "Port Harcourt",
    state: "Rivers State",
    districts: [
      "Obio-Akpor (GRA Phase 1-3, Woji, Rumuola, Choba)",
      "Port Harcourt City (Old GRA, D-Line, Borokiri, Town)",
      "Peter Odili & Trans-Amadi Corridor",
      "Eleme & Petrochemical Area",
      "Oyigbo & Environs",
      "Other Port Harcourt Area",
    ],
  },
  {
    name: "Lagos",
    state: "Lagos State",
    districts: [
      "Eti-Osa (Lekki Phase 1, Victoria Island, Ikoyi, Chevron)",
      "Ikeja (GRA, Maryland, Allen, Opebi)",
      "Surulere & Bode Thomas",
      "Yaba & Lagos Mainland (Akoka, Ebute Metta)",
      "Alimosho (Egbeda, Ipaja)",
      "Other Lagos Area",
    ],
  },
  {
    name: "Abuja",
    state: "Federal Capital Territory",
    districts: [
      "Abuja Municipal (Maitama, Wuse 2, Garki, Asokoro)",
      "Guzape, Jabi & Utako",
      "Bwari (Kubwa, Bwari Town)",
      "Gwagwalada & Lugbe (Airport Road)",
      "Other FCT Area",
    ],
  },
];

export function PostANeedWizard({
  categories,
  subcategories = [],
  initialCategory,
  initialSubcategory,
  initialService,
  initialPro,
  initialCity = "Port Harcourt",
  initialTitle = "",
  initialDescription = "",
  initialUrgency = "normal",
  user,
  preloadedPros = [],
}: PostANeedWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Form Fields State
  const [categoryId, setCategoryId] = useState(
    initialCategory || (categories[0]?.id || "")
  );
  const [customCategory, setCustomCategory] = useState("");
  const [subcategoryId, setSubcategoryId] = useState(initialSubcategory || "");
  const [serviceQuickSearch, setServiceQuickSearch] = useState("");
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  const [urgency, setUrgency] = useState<"normal" | "high" | "emergency">(
    initialUrgency
  );

  // Pilot Location State
  const [city, setCity] = useState(initialCity);
  const [neighbourhood, setNeighbourhood] = useState("");
  const [serviceAddress, setServiceAddress] = useState("");

  // Timing State
  const [preferredDate, setPreferredDate] = useState(() => {
    const today = new Date();
    return today.toISOString().split("T")[0];
  });
  const [preferredTimeSlot, setPreferredTimeSlot] = useState(
    "Morning (8:00 AM – 12:00 PM)"
  );

  // Budget & Preferences
  const [targetBudgetNaira, setTargetBudgetNaira] = useState("");
  const [contactPreference, setContactPreference] = useState<string>("in_app");
  const [additionalInstructions, setAdditionalInstructions] = useState("");

  // Direct Pro Selection
  const [selectedPro, setSelectedPro] = useState<PublicProfessionalItem | null>(
    initialPro || null
  );
  const [matchingPros, setMatchingPros] =
    useState<PublicProfessionalItem[]>(preloadedPros);
  const [loadingPros, setLoadingPros] = useState(false);

  // Attachments State
  const [attachments, setAttachments] = useState<PreparedAttachment[]>([]);
  const [isOptimizingFiles, setIsOptimizingFiles] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [submissionStage, setSubmissionStage] = useState<string>("");
  const submittingRef = useRef(false);

  // Submission State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [createdBooking, setCreatedBooking] = useState<{
    id: string;
    referenceCode: string;
  } | null>(null);

  // Inline Auth State (when user is unauthenticated)
  const [showAuthGate, setShowAuthGate] = useState(false);

  // Resolve current active city config
  const currentCityConfig =
    PILOT_CITIES_CONFIG.find((c) => c.name === city) || PILOT_CITIES_CONFIG[0]!;

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const availableSubcategories = useMemo(() => {
    if (!categoryId || categoryId === OTHER_OPTION_VALUE) return [];
    return subcategories
      .filter((s) => s.parent_id === categoryId)
      .sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name));
  }, [subcategories, categoryId]);

  const selectedSubcategoryObj = useMemo(
    () => subcategories.find((s) => s.id === subcategoryId) || null,
    [subcategories, subcategoryId]
  );

  const quickSearchMatches = useMemo(() => {
    const q = serviceQuickSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    return subcategories
      .filter((sub) => {
        const parentName = sub.parent_id ? categoryMap.get(sub.parent_id)?.name || "" : "";
        const hay = [
          sub.name,
          parentName,
          sub.description || "",
          ...(Array.isArray(sub.keywords) ? sub.keywords : []),
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 10);
  }, [subcategories, categoryMap, serviceQuickSearch]);

  const returnToPostNeedHref = useMemo(() => {
    const sp = new URLSearchParams();
    if (categoryId && categoryId !== OTHER_OPTION_VALUE) sp.set("category", categoryId);
    if (subcategoryId) sp.set("subcategory", subcategoryId);
    if (city) sp.set("city", city);
    const qs = sp.toString();
    return qs ? `/post-a-need?${qs}` : "/post-a-need";
  }, [categoryId, subcategoryId, city]);

  // Refresh matching professionals when city, category, or subcategory changes
  useEffect(() => {
    let active = true;
    async function loadPros() {
      setLoadingPros(true);
      try {
        const pros = await getMatchingProfessionalsAction({
          city,
          categoryId: categoryId || undefined,
          subcategoryId: subcategoryId || undefined,
          limit: 4,
        });
        if (active) {
          setMatchingPros(pros);
        }
      } catch (err) {
        console.warn("Could not load matching pros:", err);
      } finally {
        if (active) setLoadingPros(false);
      }
    }
    loadPros();
    return () => {
      active = false;
    };
  }, [city, categoryId, subcategoryId]);

  // File Upload Handler (JPEG, PNG, WebP, PDF up to 8MB each, max 5 files)
  // Immediately optimizes/compresses images in parallel so final broadcasting is fast.
  const processSelectedFiles = async (rawFiles: File[]) => {
    if (!rawFiles.length) return;
    setSubmissionError(null);
    const allowedTypes = new Set([
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ]);
    const maxBytes = 8 * 1024 * 1024;
    const remainingSlots = Math.max(0, 5 - attachments.length);
    if (remainingSlots === 0) {
      setSubmissionError("You can attach up to 5 files per request.");
      return;
    }

    const rejected: string[] = [];
    const candidateFiles = rawFiles
      .filter((f) => {
        const mime = (f.type || "").toLowerCase();
        const ext = f.name.toLowerCase().split(".").pop() || "";
        const validExt = ["jpg", "jpeg", "png", "webp", "pdf"].includes(ext);
        if (
          (!allowedTypes.has(mime) && !validExt) ||
          f.size <= 0 ||
          f.size > maxBytes
        ) {
          rejected.push(f.name);
          return false;
        }
        return true;
      })
      .slice(0, remainingSlots);

    if (rejected.length > 0) {
      setSubmissionError(
        `Skipped invalid or oversized file(s): ${rejected.join(
          ", "
        )}. Only JPEG, PNG, WebP, or PDF up to 8MB are supported.`
      );
    }

    if (candidateFiles.length === 0) return;

    setIsOptimizingFiles(true);
    try {
      const prepared = await Promise.all(
        candidateFiles.map(async (rawFile) => {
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

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const files = Array.from(e.target.files);
    e.target.value = "";
    void processSelectedFiles(files);
  };

  const handleFileDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFiles(false);
    const files = Array.from(e.dataTransfer.files || []);
    void processSelectedFiles(files);
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  // Step Validations
  const validateStep1 = () => {
    const errs: Record<string, string> = {};
    if (!categoryId) {
      errs.categoryId = "Please choose a service category or enter your own.";
    } else if (categoryId === OTHER_OPTION_VALUE && customCategory.trim().length < 2) {
      errs.categoryId = "Please type your custom service category (at least 2 characters).";
    }
    if (!title.trim() || title.trim().length < 5) {
      errs.title = "Please provide a brief title (at least 5 characters).";
    }
    if (!description.trim() || description.trim().length < 15) {
      errs.description =
        "Please describe your problem or need in at least 15 characters so professionals understand the scope.";
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validateStep3 = () => {
    const errs: Record<string, string> = {};
    if (!serviceAddress.trim() || serviceAddress.trim().length < 5) {
      errs.serviceAddress =
        "Please enter your full property street address or estate name with landmark.";
    }
    if (!preferredDate) {
      errs.preferredDate = "Please choose a preferred service date.";
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleNext = () => {
    if (step === 1) {
      if (!validateStep1()) return;
      setStep(2);
    } else if (step === 2) {
      setStep(3);
    } else if (step === 3) {
      if (!validateStep3()) return;
      setStep(4);
    }
  };

  // Final Submission (parallel direct uploads + duplicate-click guard + progress feedback)
  const handleSubmit = async () => {
    if (!user) {
      setShowAuthGate(true);
      return;
    }

    if (submittingRef.current || isSubmitting || isOptimizingFiles) {
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmissionError(null);

    try {
      // 1. Upload un-uploaded attachments in parallel directly to Supabase Storage
      let uploadedAttachments: UploadedAttachmentPayload[] = [];

      if (attachments.length > 0) {
        const totalFiles = attachments.length;
        let completedCount = attachments.filter((a) => a.status === "uploaded" && a.storagePath).length;
        setSubmissionStage(
          completedCount === totalFiles
            ? "Attachments ready..."
            : `Uploading photos (${completedCount}/${totalFiles})...`
        );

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

            setAttachments((prev) =>
              prev.map((a) =>
                a.id === item.id
                  ? { ...a, status: "uploading", progress: 5, error: undefined }
                  : a
              )
            );

            try {
              const uploaded = await uploadSingleAttachment({
                bucketId: "booking-attachments",
                file: item.file,
                onProgress: (pct) => {
                  setAttachments((prev) =>
                    prev.map((a) => (a.id === item.id ? { ...a, progress: pct } : a))
                  );
                },
              });

              completedCount += 1;
              setSubmissionStage(`Uploading photos (${completedCount}/${totalFiles})...`);
              setAttachments((prev) =>
                prev.map((a) =>
                  a.id === item.id
                    ? {
                        ...a,
                        status: "uploaded",
                        progress: 100,
                        storagePath: uploaded.storage_path,
                        storageBucket: uploaded.storage_bucket,
                        error: undefined,
                      }
                    : a
                )
              );
              return uploaded;
            } catch (uploadErr) {
              const errMsg =
                uploadErr instanceof Error ? uploadErr.message : `Failed to upload "${item.name}".`;
              setAttachments((prev) =>
                prev.map((a) =>
                  a.id === item.id
                    ? { ...a, status: "error", progress: 0, error: errMsg }
                    : a
                )
              );
              throw new Error(`"${item.name}": ${errMsg}`);
            }
          })
        );

        const failedMessages = uploadResults
          .filter((r): r is PromiseRejectedResult => r.status === "rejected")
          .map((r) => (r.reason instanceof Error ? r.reason.message : String(r.reason)));

        if (failedMessages.length > 0) {
          setSubmissionError(
            `Some photos failed to upload (${failedMessages.join("; ")}). Click Send Request again to retry failed uploads, or go back to remove them.`
          );
          return;
        }

        uploadedAttachments = uploadResults
          .filter((r): r is PromiseFulfilledResult<UploadedAttachmentPayload> => r.status === "fulfilled")
          .map((r) => r.value);
      }

      // 2. Prepare FormData & transmit booking request
      setSubmissionStage("Sending your request to verified pros...");
      const formData = new FormData();
      formData.append("categoryId", categoryId || "");
      if (categoryId === OTHER_OPTION_VALUE && customCategory.trim()) {
        formData.append("customCategory", customCategory.trim());
      }
      if (subcategoryId) {
        formData.append("subcategoryId", subcategoryId);
      }
      if (initialService?.id) {
        formData.append("serviceId", initialService.id);
      }
      formData.append("title", title || "");
      formData.append("description", description || "");
      formData.append("urgency", urgency || "normal");
      formData.append("city", city || "Port Harcourt");
      formData.append("lgaOrDistrict", neighbourhood || "");
      formData.append("neighbourhood", neighbourhood || "");
      formData.append("serviceAddress", serviceAddress || "");
      formData.append("preferredDate", preferredDate || "");
      formData.append("preferredTimeSlot", preferredTimeSlot || "");
      formData.append("additionalInstructions", additionalInstructions.trim());
      formData.append("contactPreference", contactPreference);

      if (targetBudgetNaira.trim()) {
        formData.append("budgetEstimateNaira", targetBudgetNaira.trim());
      }

      if (uploadedAttachments.length > 0) {
        formData.append("attachmentsJson", JSON.stringify(uploadedAttachments));
      }

      if (selectedPro?.professional_id) {
        formData.append("professionalId", selectedPro.professional_id);
      }

      const result = await createBookingAction(
        { status: "idle", message: "" },
        formData
      );

      if (
        result.status === "success" &&
        result.bookingId &&
        result.referenceCode
      ) {
        setCreatedBooking({
          id: result.bookingId,
          referenceCode: result.referenceCode,
        });
      } else {
        setSubmissionError(result.message || "Failed to submit request.");
        if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      }
    } catch (err) {
      setSubmissionError(
        err instanceof Error
          ? err.message
          : "An unexpected network error occurred. Please try again."
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
      setSubmissionStage("");
    }
  };

  // ==========================================
  // CONFIRMATION SCREEN
  // ==========================================
  if (createdBooking) {
    const selectedCategoryObj = categories.find((c) => c.id === categoryId);

    return (
      <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-slate-200/90 dark:border-[#2E343B] p-6 sm:p-10 shadow-xl space-y-8 max-w-2xl mx-auto text-center">
        <div className="w-20 h-20 rounded-full bg-[#FCEBDD] dark:bg-[#2E343B] text-[#E8590C] mx-auto flex items-center justify-center text-4xl shadow-inner border border-teal-100 dark:border-teal-800">
          ✓
        </div>

        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#FCEBDD] dark:bg-[#2E343B] text-[#E8590C] border border-[#E8590C]/30">
            Request Sent Successfully
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
            Your Request Has Been Sent!
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
            Verified professionals in {city}
            {selectedSubcategoryObj
              ? ` for ${selectedSubcategoryObj.name}`
              : selectedCategoryObj
                ? ` for ${selectedCategoryObj.name}`
                : ""}{" "}
            have been notified. You will receive clear, transparent quotes shortly.
          </p>
        </div>

        {/* Reference Number Box */}
        <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#1F2328] border border-slate-200 dark:border-slate-800 space-y-2 text-left">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Booking Reference Code</span>
            <span className="font-semibold text-[#E8590C]">
              Save this reference
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-xl sm:text-2xl font-black text-[#E8590C] tracking-wider">
              {createdBooking.referenceCode}
            </span>
            <button
              type="button"
              onClick={() =>
                navigator.clipboard.writeText(createdBooking.referenceCode)
              }
              className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-[#1F2328] text-slate-700 dark:text-slate-200 transition-colors"
            >
              Copy Code
            </button>
          </div>
        </div>

        {/* Next Steps Timeline */}
        <div className="text-left space-y-3 pt-2">
          <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            What happens next:
          </h3>
          <div className="space-y-3 text-xs sm:text-sm">
            <div className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-[#E8590C] text-white flex items-center justify-center font-bold text-xs shrink-0">
                1
              </span>
              <div>
                <p className="font-bold text-slate-900 dark:text-white">
                  Technicians Review & Quote
                </p>
                <p className="text-slate-600 dark:text-slate-400">
                  Verified pros review your fault description and submit
                  itemized estimates.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 flex items-center justify-center font-bold text-xs shrink-0">
                2
              </span>
              <div>
                <p className="font-bold text-slate-900 dark:text-white">
                  Compare & Accept Quote
                </p>
                <p className="text-slate-600 dark:text-slate-400">
                  Inspect the parts and labour breakdown, compare ratings, and
                  choose your professional.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 flex items-center justify-center font-bold text-xs shrink-0">
                3
              </span>
              <div>
                <p className="font-bold text-slate-900 dark:text-white">
                  Protected Escrow & Job Sign-Off
                </p>
                <p className="text-slate-600 dark:text-slate-400">
                  Funds are secured in escrow and only released after the technician completes the work and you inspect it.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            href={`/bookings/${createdBooking.id}`}
            className="w-full sm:w-auto px-6 py-3 rounded-xl font-bold text-sm bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors shadow-sm"
          >
            View Request & Track Quotations &rarr;
          </Link>
          <Link
            href="/bookings"
            className="w-full sm:w-auto px-6 py-3 rounded-xl font-semibold text-sm border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            My Bookings History
          </Link>
        </div>
      </div>
    );
  }

  // ==========================================
  // PROGRESS WIZARD SHELL
  // ==========================================
  return (
    <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-slate-200/90 dark:border-[#2E343B] shadow-xl overflow-hidden max-w-4xl mx-auto">
      {/* Wizard Progress Bar */}
      <div className="bg-slate-50 dark:bg-[#1F2328] border-b border-slate-200/80 dark:border-[#2E343B] px-6 py-4">
        <div className="flex items-center justify-between max-w-xl mx-auto">
          {[
            { num: 1, label: "Describe Need" },
            { num: 2, label: "Add Photos" },
            { num: 3, label: "Location & Time" },
            { num: 4, label: "Review & Send" },
          ].map((s, idx) => (
            <div key={s.num} className="flex items-center">
              <div className="flex flex-col items-center">
                <button
                  type="button"
                  onClick={() => s.num < step && setStep(s.num as any)}
                  disabled={s.num > step}
                  className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs transition-colors ${
                    step === s.num
                      ? "bg-[#E8590C] text-white shadow-xs"
                      : step > s.num
                      ? "bg-[#FCEBDD] text-[#E8590C] dark:bg-[#2E343B] dark:text-[#FCEBDD]"
                      : "bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {step > s.num ? "✓" : s.num}
                </button>
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-1 hidden sm:block">
                  {s.label}
                </span>
              </div>
              {idx < 3 && (
                <div
                  className={`w-8 sm:w-16 h-0.5 mx-1 transition-colors ${
                    step > s.num
                      ? "bg-[#E8590C]"
                      : "bg-slate-200 dark:bg-slate-800"
                  }`}
                />
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="p-6 sm:p-8 space-y-6">
        {submissionError && (
          <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-xs sm:text-sm flex items-start gap-2">
            <span className="shrink-0 text-base">⚠️</span>
            <span>{submissionError}</span>
          </div>
        )}

        {/* ========================================================
            STEP 1: DESCRIBE YOUR NEED
        ======================================================== */}
        {step === 1 && (
          <div className="space-y-6">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
              <span className="text-xs font-bold text-[#E8590C] uppercase tracking-wider">
                Step 1 of 4: Describe What You Need
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
                Tell us what service you need
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                Choose from all 12 service sectors and 186 subcategories, or describe your need in your own words.
              </p>
            </div>

            {/* Service Sector & Subcategory Picker (with Quick Search across all 186 subcategories) */}
            <div className="space-y-3 p-4 rounded-2xl bg-slate-50/80 dark:bg-[#15181C]/70 border border-slate-200 dark:border-[#2E343B]">
              {subcategories.length > 0 && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="need-quick-search"
                    className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                  >
                    Quick Search Any Service ({subcategories.length} Subcategories)
                  </label>
                  <input
                    id="need-quick-search"
                    type="search"
                    value={serviceQuickSearch}
                    onChange={(e) => setServiceQuickSearch(e.target.value)}
                    placeholder="Type e.g. Website, Plumbing, Accounting, Solar, Welding, Catering, Tutoring..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                  />
                  {quickSearchMatches.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {quickSearchMatches.map((sub) => {
                        const parentName = sub.parent_id
                          ? categoryMap.get(sub.parent_id)?.name
                          : null;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => {
                              if (sub.parent_id) setCategoryId(sub.parent_id);
                              setSubcategoryId(sub.id);
                              setSelectedPro(null);
                              setServiceQuickSearch("");
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1F2328] border border-[#E8590C]/40 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-[#FCEBDD] hover:text-[#E8590C] transition cursor-pointer"
                          >
                            {sub.name}
                            {parentName && (
                              <span className="ml-1 text-[10px] text-slate-400">
                                ({parentName.split("&")[0]?.trim()})
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="need-category"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                  >
                    Service Sector <span className="text-red-500">*</span>
                  </label>
                  <SelectableWithOther
                    id="need-category"
                    options={categories.map((c) => ({ value: c.id, label: c.name }))}
                    value={categoryId}
                    onChange={(nextCatId) => {
                      setCategoryId(nextCatId);
                      setSubcategoryId((prevSub) => {
                        const prevObj = subcategories.find((s) => s.id === prevSub);
                        return prevObj && prevObj.parent_id === nextCatId ? prevSub : "";
                      });
                    }}
                    separateCustomState
                    customValue={customCategory}
                    onCustomValueChange={setCustomCategory}
                    otherLabel="Other (Enter your own category)"
                    customPlaceholder="e.g. Bespoke Metal Fabrication, Marine Survey..."
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                  />
                  {fieldErrors.categoryId && (
                    <p className="text-xs text-red-600 dark:text-red-400">
                      {fieldErrors.categoryId}
                    </p>
                  )}
                </div>

                {categoryId !== OTHER_OPTION_VALUE && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="need-subcategory"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                    >
                      Specific Subcategory (Optional)
                    </label>
                    <select
                      id="need-subcategory"
                      value={subcategoryId}
                      disabled={availableSubcategories.length === 0}
                      onChange={(e) => setSubcategoryId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C] disabled:opacity-55"
                    >
                      <option value="">
                        {availableSubcategories.length > 0
                          ? `General / Any in Sector (${availableSubcategories.length} options)`
                          : "No subcategories available"}
                      </option>
                      {availableSubcategories.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {sub.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* Problem Description Textarea */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="problem-description"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Service Requirement / Project Description <span className="text-red-500">*</span>
                </label>
                <span className="text-xs text-slate-400">
                  {description.length} / 1000
                </span>
              </div>
              <textarea
                id="problem-description"
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what you need clearly — e.g. e-commerce website with Paystack checkout, 5kVA inverter battery replacement, CAC business registration, AC servicing, or event catering..."
                className="w-full px-4 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
              />
              {fieldErrors.description && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {fieldErrors.description}
                </p>
              )}
            </div>

            {/* Title / Summary Field */}
            <div className="space-y-1.5">
              <label
                htmlFor="need-title"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
              >
                Brief Title / Need Summary <span className="text-red-500">*</span>
              </label>
              <input
                id="need-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Company website design, inverter repair, or monthly bookkeeping"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
              />
              {fieldErrors.title && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {fieldErrors.title}
                </p>
              )}
            </div>

            {/* Matched Verified Professionals Preview */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Verified Professionals Ready in {city}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                    Vetted Trades
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {matchingPros.length} available
                </span>
              </div>

              {/* Pro Matching Radio Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Broadcast Option */}
                <div
                  onClick={() => setSelectedPro(null)}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                    selectedPro === null
                      ? "border-[#E8590C] bg-[#FCEBDD]/50 dark:bg-[#2E343B]/40 ring-1 ring-[#E8590C]"
                      : "border-slate-200 dark:border-slate-800 hover:border-slate-300 bg-white dark:bg-[#1F2328]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-slate-900 dark:text-white">
                      Broadcast to All Verified Pros
                    </span>
                    <span className="text-[10px] font-bold text-[#E8590C]">
                      Fastest Quotes
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Your request is sent to all verified trade specialists in your area to submit competitive quotes.
                  </p>
                </div>

                {/* Specific Pro Options */}
                {matchingPros.slice(0, 3).map((pro) => (
                  <div
                    key={pro.professional_id}
                    onClick={() => setSelectedPro(pro)}
                    className={`p-3.5 rounded-2xl border cursor-pointer transition-all ${
                      selectedPro?.professional_id === pro.professional_id
                        ? "border-[#E8590C] bg-[#FCEBDD]/50 dark:bg-[#2E343B]/40 ring-1 ring-[#E8590C]"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-300 bg-white dark:bg-[#1F2328]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 truncate">
                        <div className="w-6 h-6 rounded-full bg-[#E8590C] text-white flex items-center justify-center font-bold text-[10px]">
                          {pro.display_name ? pro.display_name[0] : "P"}
                        </div>
                        <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                          {pro.business_name || pro.display_name}
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        ★ {pro.average_rating ? pro.average_rating.toFixed(1) : "5.0"}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                      {pro.completed_jobs_count || 0} completed jobs • {pro.primary_city || city}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Next Step CTA */}
            <div className="pt-4 flex justify-end">
              <button
                type="button"
                onClick={handleNext}
                className="px-6 py-2.5 rounded-xl font-bold text-sm bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors shadow-sm flex items-center gap-1.5"
              >
                <span>Next: Add Photos</span>
                <span>&rarr;</span>
              </button>
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 2: MEDIA & ATTACHMENTS
        ======================================================== */}
        {step === 2 && (
          <div className="space-y-6">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
              <span className="text-xs font-bold text-[#E8590C] uppercase tracking-wider">
                Step 2 of 4: Add Photos (Optional)
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
                Add photos of the problem
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                Clear photos help technicians give you accurate price quotes faster.
              </p>
            </div>

            {/* Upload Box */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFiles(true);
              }}
              onDragLeave={() => setIsDraggingFiles(false)}
              onDrop={handleFileDrop}
              className={`border-2 border-dashed rounded-3xl p-8 text-center space-y-3 transition-colors ${
                isDraggingFiles
                  ? "border-[#E8590C] bg-[#FCEBDD]/40 dark:bg-[#2E343B]"
                  : "border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-[#1F2328]/50 hover:bg-slate-50 dark:hover:bg-[#1F2328]"
              }`}
            >
              <div className="w-14 h-14 rounded-2xl bg-[#FCEBDD] dark:bg-[#2E343B] text-[#E8590C] text-2xl mx-auto flex items-center justify-center shadow-inner">
                📷
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {isOptimizingFiles ? "Optimising photos for fast upload..." : "Drag and drop photos here"}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Supports JPEG, PNG, WebP, and PDF (Up to 5 files, 8MB each — photos are automatically compressed)
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-[#E8590C] text-white hover:bg-[#C84A06] cursor-pointer transition-colors shadow-xs">
                <span>{isOptimizingFiles ? "Optimising..." : "Choose Photos"}</span>
                <input
                  type="file"
                  multiple
                  disabled={isOptimizingFiles}
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            {/* Uploaded Files Grid */}
            {attachments.length > 0 && (
              <div className="space-y-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Attached Media ({attachments.length} / 5)
                </span>
                <div className="space-y-2">
                  {attachments.map((file, idx) => (
                    <div
                      key={file.id}
                      className="flex flex-col gap-1.5 p-3.5 rounded-xl bg-white dark:bg-[#1F2328] border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 truncate">
                          <span className="text-base">
                            {file.type === "application/pdf" ? "📄" : "🖼️"}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-white truncate">
                            {file.name}
                          </span>
                          <span className="text-slate-400 shrink-0">
                            ({file.size < 1024 * 1024
                              ? `${Math.max(1, Math.round(file.size / 1024))} KB`
                              : `${(file.size / 1024 / 1024).toFixed(2)} MB`})
                          </span>
                          {file.status === "uploaded" && (
                            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                              ✓ Uploaded
                            </span>
                          )}
                          {file.status === "error" && (
                            <span className="text-[10px] font-bold text-red-600 dark:text-red-400 shrink-0">
                              ✕ Retry needed
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeAttachment(idx)}
                          disabled={isSubmitting}
                          className="text-red-500 hover:text-red-700 dark:text-red-400 font-semibold text-xs ml-3 shrink-0 disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </div>
                      {file.error && (
                        <p className="text-[11px] text-red-600 dark:text-red-400">{file.error}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Upload Progress Bar removed from Step 2 */}
            <div className="pt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2.5 rounded-xl font-semibold text-sm border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                &larr; Back
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="px-6 py-2.5 rounded-xl font-bold text-sm bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors shadow-sm flex items-center gap-1.5"
              >
                <span>Next: Location &amp; Time</span>
                <span>&rarr;</span>
              </button>
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 3: LOCATION, SCHEDULE, BUDGET & PREFERENCES
        ======================================================== */}
        {step === 3 && (
          <div className="space-y-6">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
              <span className="text-xs font-bold text-[#E8590C] uppercase tracking-wider">
                Step 3 of 4: Location &amp; Preferred Time
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
                Where and when do you need the service?
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                Active in Port Harcourt, Lagos, and Abuja. Select your area and preferred time.
              </p>
            </div>

            {/* City Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="city-select"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  City <span className="text-red-500">*</span>
                </label>
                <SelectableWithOther
                  id="city-select"
                  options={PILOT_CITIES_CONFIG.map((c) => ({
                    value: c.name,
                    label: `${c.name} (${c.state})`,
                  }))}
                  value={city}
                  onChange={(nextCity) => {
                    setCity(nextCity);
                    setNeighbourhood("");
                  }}
                  otherLabel="Other (Enter your city)"
                  customPlaceholder="Enter your city (e.g. Enugu, Warri, Ibadan)"
                  required
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                />
              </div>

              {/* LGA / District Selector */}
              <div className="space-y-1.5">
                <label
                  htmlFor="district-select"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Neighbourhood / District
                </label>
                <SelectableWithOther
                  id="district-select"
                  options={currentCityConfig.districts}
                  value={neighbourhood}
                  onChange={setNeighbourhood}
                  emptyOptionLabel="Select Operating Neighbourhood"
                  otherLabel="Other (Enter your neighbourhood)"
                  customPlaceholder="Type your neighbourhood or LGA..."
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                />
              </div>
            </div>

            {/* Physical Address */}
            <div className="space-y-1.5">
              <label
                htmlFor="street-address"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
              >
                Street Address, Flat / House Number &amp; Landmark <span className="text-red-500">*</span>
              </label>
              <input
                id="street-address"
                type="text"
                value={serviceAddress}
                onChange={(e) => setServiceAddress(e.target.value)}
                placeholder="e.g. Flat 3B, Plot 14 Peter Odili Road, Opposite Total Filling Station"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
              />
              {fieldErrors.serviceAddress && (
                <p className="text-xs text-red-600 dark:text-red-400">
                  {fieldErrors.serviceAddress}
                </p>
              )}
            </div>

            {/* Date & Preferred Arrival Slot */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="pref-date"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Preferred Date <span className="text-red-500">*</span>
                </label>
                <input
                  id="pref-date"
                  type="date"
                  value={preferredDate}
                  min={new Date().toISOString().split("T")[0]}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                />
                {fieldErrors.preferredDate && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {fieldErrors.preferredDate}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="time-slot"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Preferred Arrival Slot
                </label>
                <SelectableWithOther
                  id="time-slot"
                  options={[
                    "Morning (8:00 AM – 12:00 PM)",
                    "Afternoon (12:00 PM – 4:00 PM)",
                    "Evening (4:00 PM – 7:00 PM)",
                    "Emergency (Immediate 2-Hour Response)",
                  ]}
                  value={preferredTimeSlot}
                  onChange={setPreferredTimeSlot}
                  otherLabel="Other (Enter preferred time)"
                  customPlaceholder="e.g. Weekdays after 5:30 PM or Saturday morning"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                />
              </div>
            </div>

            {/* Urgency Level Selector */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Urgency Level
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  {
                    id: "normal",
                    label: "Standard",
                    desc: "Within scheduled date/time",
                    badge: "Regular",
                  },
                  {
                    id: "high",
                    label: "Urgent",
                    desc: "Priority same-day dispatch",
                    badge: "Same Day",
                  },
                  {
                    id: "emergency",
                    label: "Emergency",
                    desc: "🚨 Immediate 2-hour dispatch",
                    badge: "24/7 Priority",
                  },
                ].map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setUrgency(u.id as any)}
                    className={`p-3.5 rounded-2xl text-left border transition-all ${
                      urgency === u.id
                        ? "border-[#E8590C] bg-[#FCEBDD]/50 dark:bg-[#2E343B]/40 ring-1 ring-[#E8590C]"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-300 bg-white dark:bg-[#1F2328]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-slate-900 dark:text-white">
                        {u.label}
                      </span>
                      <span className="text-[10px] font-semibold text-[#E8590C]">
                        {u.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {u.desc}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* Target Budget & Contact Preference */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="budget-input"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Target Budget (₦ Naira) — Optional
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-2.5 text-sm text-slate-400">
                    ₦
                  </span>
                  <input
                    id="budget-input"
                    type="text"
                    value={targetBudgetNaira}
                    onChange={(e) => setTargetBudgetNaira(e.target.value)}
                    placeholder="e.g. 25,000"
                    className="w-full pl-8 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                  />
                </div>
                <p className="text-[10px] text-slate-400">
                  Leave blank if you prefer technicians to submit unrestricted quotes.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="contact-pref"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Contact Preference
                </label>
                <SelectableWithOther
                  id="contact-pref"
                  options={[
                    { value: "in_app", label: "In-App Chat & Notification (Default)" },
                    { value: "whatsapp", label: "WhatsApp Message" },
                    { value: "phone", label: "Direct Phone Call" },
                  ]}
                  value={contactPreference}
                  onChange={setContactPreference}
                  otherLabel="Other (Enter contact method)"
                  customPlaceholder="e.g. Email or SMS only"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                />
              </div>
            </div>

            <div className="pt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-4 py-2.5 rounded-xl font-semibold text-sm border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                &larr; Back
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="px-6 py-2.5 rounded-xl font-bold text-sm bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors shadow-sm flex items-center gap-1.5"
              >
                <span>Next: Review &amp; Send</span>
                <span>&rarr;</span>
              </button>
            </div>
          </div>
        )}

        {/* ========================================================
            STEP 4: REVIEW & BROADCAST REQUEST
        ======================================================== */}
        {step === 4 && (
          <div className="space-y-6">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
              <span className="text-xs font-bold text-[#E8590C] uppercase tracking-wider">
                Step 4 of 4: Review &amp; Send Request
              </span>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
                Check your request details before sending
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                Verified trade professionals in {city} will receive your request and send clear quotes.
              </p>
            </div>

            {/* Summary Review Card */}
            <div className="p-5 sm:p-6 rounded-3xl bg-slate-50 dark:bg-[#1F2328] border border-slate-200 dark:border-slate-800 space-y-4 text-xs sm:text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-xs">
                    Service Sector &amp; Subcategory
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {categoryId === OTHER_OPTION_VALUE
                      ? customCategory || "Custom Service"
                      : categories.find((c) => c.id === categoryId)?.name ||
                        "General Service"}
                    {selectedSubcategoryObj ? ` → ${selectedSubcategoryObj.name}` : ""}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-xs">
                    Urgency
                  </span>
                  <span className="font-bold capitalize text-[#E8590C]">
                    {urgency}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-xs">
                    Preferred Schedule
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {preferredDate} — {preferredTimeSlot}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-xs">
                    Service Location
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {city} {neighbourhood ? `(${neighbourhood})` : ""}
                  </span>
                </div>
              </div>

              <div>
                <span className="text-slate-500 dark:text-slate-400 block text-xs">
                  Summary Title
                </span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {title}
                </span>
              </div>

              <div>
                <span className="text-slate-500 dark:text-slate-400 block text-xs">
                  Problem Description
                </span>
                <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line bg-white dark:bg-[#1F2328] p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 mt-1">
                  {description}
                </p>
              </div>

              <div>
                <span className="text-slate-500 dark:text-slate-400 block text-xs">
                  Address &amp; Landmark
                </span>
                <p className="text-slate-800 dark:text-slate-200 font-medium">
                  {serviceAddress}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-6 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                {targetBudgetNaira && (
                  <div>
                    <span className="text-slate-400 block">Target Budget</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      ₦{Number(targetBudgetNaira.replace(/[^0-9.]/g, "")).toLocaleString()}
                    </span>
                  </div>
                )}
                <div>
                  <span className="text-slate-400 block">Contact Method</span>
                  <span className="font-bold text-slate-900 dark:text-white capitalize">
                    {contactPreference === "in_app" ? "In-App Chat" : contactPreference}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Sent To</span>
                  <span className="font-bold text-[#E8590C]">
                    {selectedPro
                      ? `Direct to ${selectedPro.business_name || selectedPro.display_name}`
                      : `Verified pros in ${city}`}
                  </span>
                </div>
                {attachments.length > 0 && (
                  <div>
                    <span className="text-slate-400 block">Attached Files</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {attachments.length} file(s)
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Free to Request & Payment Protection */}
            <div className="p-4 rounded-2xl bg-[#FCEBDD] dark:bg-[#2E343B] border border-[#E8590C]/30 text-xs text-[#E8590C] space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <span>🛡️ Free to Request &amp; Safe Payments</span>
              </p>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                Sending this request is free. Verified pros will send you clear price quotes. Your money is held safely until the job is done and you approve the work.
              </p>
            </div>

            {/* Unauthenticated Inline Auth Gate */}
            {!user && (
              <div className="p-6 rounded-3xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-3">
                <div className="flex items-start gap-3">
                  <span className="text-2xl">🔐</span>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                      Sign in or create an account to send your request
                    </h3>
                    <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                      Your details are ready. Sign in or create a free account so verified pros can send quotes to your dashboard.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Link
                    href={`/login?next=${encodeURIComponent(returnToPostNeedHref)}`}
                    className="px-5 py-2.5 rounded-xl font-bold text-xs bg-[#E8590C] text-white hover:bg-[#C84A06] transition shadow-xs"
                  >
                    Log In to Existing Account
                  </Link>
                  <Link
                    href={`/register?next=${encodeURIComponent(returnToPostNeedHref)}`}
                    className="px-5 py-2.5 rounded-xl font-bold text-xs border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#1F2328] text-slate-800 dark:text-slate-100 hover:bg-slate-50 transition"
                  >
                    Create Free Account
                  </Link>
                </div>
              </div>
            )}

            {/* Upload Progress Bar during submission */}
            {isSubmitting && attachments.length > 0 && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#1F2328] border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <span>{submissionStage || "Uploading photos..."}</span>
                  <span>
                    {Math.round(
                      attachments.reduce((acc, a) => acc + (a.status === "uploaded" ? 100 : a.progress), 0) /
                        attachments.length
                    )}
                    %
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#E8590C] transition-all duration-200"
                    style={{
                      width: `${Math.round(
                        attachments.reduce((acc, a) => acc + (a.status === "uploaded" ? 100 : a.progress), 0) /
                          attachments.length
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="pt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="px-4 py-2.5 rounded-xl font-semibold text-sm border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                disabled={isSubmitting}
              >
                &larr; Back
              </button>

              {user ? (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={isSubmitting || isOptimizingFiles}
                  className="px-8 py-3 rounded-xl font-bold text-sm bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors shadow-md flex items-center gap-2 disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>{submissionStage || "Sending Request..."}</span>
                    </>
                  ) : (
                    <span>Send Request ✓</span>
                  )}
                </button>
              ) : (
                <Link
                  href={`/login?next=${encodeURIComponent(returnToPostNeedHref)}`}
                  className="px-8 py-3 rounded-xl font-bold text-sm bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors shadow-md flex items-center gap-2"
                >
                  <span>Log In to Send Request &rarr;</span>
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
