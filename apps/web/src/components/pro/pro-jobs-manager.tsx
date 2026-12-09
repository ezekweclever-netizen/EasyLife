"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ProJobRequestItem } from "@/lib/supabase/pro";
import { respondToDirectBookingAction } from "@/app/actions/pro";
import { QuotationModal } from "@/components/pro/quotation-modal";
import { BookingAttachmentsGallery } from "@/components/booking/booking-attachments-gallery";

interface ProJobsManagerProps {
  initialOpenRequests: ProJobRequestItem[];
  initialActiveJobs: ProJobRequestItem[];
  initialCompletedJobs?: ProJobRequestItem[];
  professionalId: string;
  isVerified: boolean;
  defaultTab?: "requests" | "active";
}

function formatNaira(kobo: number | null | undefined): string | null {
  if (!kobo || kobo <= 0) return null;
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(kobo / 100);
}

export function ProJobsManager({
  initialOpenRequests,
  initialActiveJobs,
  professionalId,
  defaultTab = "requests",
}: ProJobsManagerProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"requests" | "active">(defaultTab);
  const [selectedCity, setSelectedCity] = useState("All Cities");
  const [selectedUrgency, setSelectedUrgency] = useState("all");
  const [activeQuoteJob, setActiveQuoteJob] = useState<ProJobRequestItem | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [actingBookingId, setActingBookingId] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const filterJobs = (jobs: ProJobRequestItem[]) =>
    jobs.filter((j) => {
      if (selectedCity !== "All Cities" && !j.city.toLowerCase().includes(selectedCity.toLowerCase())) {
        return false;
      }
      if (selectedUrgency !== "all" && j.urgency !== selectedUrgency) {
        return false;
      }
      return true;
    });

  const displayedJobs =
    activeTab === "requests"
      ? filterJobs(initialOpenRequests)
      : filterJobs(initialActiveJobs);

  const handleDirectDecision = async (bookingId: string, decision: "accept" | "decline") => {
    setFeedback(null);
    setActingBookingId(bookingId);
    setIsPending(true);
    try {
      const res = await respondToDirectBookingAction({
        bookingId,
        professionalId,
        decision,
      });
      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        router.refresh();
      }
    } catch {
      setFeedback({ ok: false, text: "Network error. Please try again." });
    } finally {
      setActingBookingId(null);
      setIsPending(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Clean Mobile-First Segmented Tabs */}
      <div className="grid grid-cols-2 gap-1.5 p-1 bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B]">
        <button
          type="button"
          onClick={() => setActiveTab("requests")}
          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
            activeTab === "requests"
              ? "bg-[#E8590C] text-white shadow-xs"
              : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
          }`}
        >
          New Requests ({initialOpenRequests.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("active")}
          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
            activeTab === "active"
              ? "bg-[#E8590C] text-white shadow-xs"
              : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
          }`}
        >
          Active Jobs ({initialActiveJobs.length})
        </button>
      </div>

      {/* Compact Filters */}
      <div className="grid grid-cols-2 gap-2.5">
        <select
          value={selectedCity}
          onChange={(e) => setSelectedCity(e.target.value)}
          aria-label="Filter by city"
          className="h-11 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-[#1F2328]"
        >
          <option value="All Cities">All Cities</option>
          <option value="Port Harcourt">Port Harcourt</option>
          <option value="Lagos">Lagos</option>
          <option value="Abuja">Abuja</option>
        </select>

        <select
          value={selectedUrgency}
          onChange={(e) => setSelectedUrgency(e.target.value)}
          aria-label="Filter by urgency"
          className="h-11 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 bg-white dark:bg-[#1F2328]"
        >
          <option value="all">All Urgencies</option>
          <option value="emergency">Emergency</option>
          <option value="high">High Priority</option>
          <option value="normal">Normal</option>
          <option value="scheduled">Scheduled</option>
        </select>
      </div>

      {feedback && (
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

      {/* Jobs Cards */}
      {displayedJobs.length === 0 ? (
        <div className="p-8 text-center rounded-3xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] space-y-1.5">
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            {activeTab === "requests" ? "No new requests right now" : "No active jobs yet"}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
            {activeTab === "requests"
              ? "New customer requests matching your city and filter will appear here."
              : "Accepted bookings and jobs in progress will appear here."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {displayedJobs.map((job) => {
            const agreedText = formatNaira(job.agreed_amount_kobo);
            const isDirectRequest =
              Boolean(job.is_assigned_to_pro) &&
              ["pending_pro_response", "submitted", "open"].includes(job.status);
            const isBusy = isPending && actingBookingId === job.id;

            return (
              <article
                key={job.id}
                className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 sm:p-5 shadow-2xs flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#E8590C] truncate">
                      {job.category?.name || "Service Request"}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                        job.urgency === "emergency"
                          ? "bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300"
                          : activeTab === "active"
                          ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {activeTab === "active" ? job.status.replace(/_/g, " ") : job.urgency}
                    </span>
                  </div>

                  <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {job.title}
                  </h2>

                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                    {job.description}
                  </p>

                  <BookingAttachmentsGallery
                    attachments={job.attachments}
                    serviceImageUrl={job.service?.image_url}
                    serviceName={job.service?.name || job.category?.name}
                    variant="compact"
                  />

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                    <p className="font-medium text-slate-800 dark:text-slate-100 truncate">
                      Location: {job.service_address}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                      <span className="truncate">{job.customer_display_name}</span>
                      {job.preferred_date && <span>{job.preferred_date}</span>}
                    </div>
                    {agreedText && (
                      <p className="text-sm font-extrabold text-[#E8590C] pt-0.5">
                        {agreedText}
                      </p>
                    )}
                  </div>
                </div>

                {/* Touch-Friendly Action Buttons */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                  {activeTab === "requests" && isDirectRequest ? (
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDirectDecision(job.id, "accept")}
                        className="min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? "..." : "Accept"}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDirectDecision(job.id, "decline")}
                        className="min-h-[42px] rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                      >
                        Decline
                      </button>
                      <Link
                        href={`/pro/jobs/${job.id}`}
                        className="min-h-[42px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#2E343B] text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        Details
                      </Link>
                    </div>
                  ) : activeTab === "requests" ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <Link
                        href={`/pro/jobs/${job.id}`}
                        className="min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#2E343B] text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                      >
                        Details
                      </Link>
                      <button
                        type="button"
                        onClick={() => setActiveQuoteJob(job)}
                        className="min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
                      >
                        Send Quote
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      <Link
                        href={`/pro/messages?bookingRef=${job.reference_code}`}
                        className="min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#2E343B] text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                      >
                        Message
                      </Link>
                      <Link
                        href={`/pro/jobs/${job.id}`}
                        className="min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[#1F2328] dark:bg-white text-white dark:text-[#1F2328] text-xs sm:text-sm font-bold transition-colors"
                      >
                        Manage Job
                      </Link>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {activeQuoteJob && (
        <QuotationModal
          bookingId={activeQuoteJob.id}
          bookingRef={activeQuoteJob.reference_code}
          bookingTitle={activeQuoteJob.title}
          professionalId={professionalId}
          isOpen={Boolean(activeQuoteJob)}
          onClose={() => setActiveQuoteJob(null)}
          onSuccess={() => {
            setActiveQuoteJob(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
