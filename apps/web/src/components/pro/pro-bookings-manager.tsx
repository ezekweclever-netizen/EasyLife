"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ProJobRequestItem } from "@/lib/supabase/pro";
import {
  respondToDirectBookingAction,
  updateProJobStatusAction,
} from "@/app/actions/pro";
import { BookingAttachmentsGallery } from "@/components/booking/booking-attachments-gallery";
import { DirectSupportPanel } from "@/components/support/support-actions";

interface ProBookingsManagerProps {
  upcomingBookings: ProJobRequestItem[];
  ongoingBookings: ProJobRequestItem[];
  completedBookings: ProJobRequestItem[];
  professionalId: string;
  initialTab?: "upcoming" | "ongoing" | "completed";
}

function formatNaira(kobo: number | null | undefined): string | null {
  if (!kobo || kobo <= 0) return null;
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(kobo / 100);
}

export function ProBookingsManager({
  upcomingBookings,
  ongoingBookings,
  completedBookings,
  professionalId,
  initialTab = "upcoming",
}: ProBookingsManagerProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"upcoming" | "ongoing" | "completed">(initialTab);
  const [isPending, setIsPending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [completingJob, setCompletingJob] = useState<ProJobRequestItem | null>(null);
  const [completionNotes, setCompletionNotes] = useState("");

  const list =
    activeTab === "upcoming"
      ? upcomingBookings
      : activeTab === "ongoing"
      ? ongoingBookings
      : completedBookings;

  const handleDirectDecision = async (bookingId: string, decision: "accept" | "decline") => {
    setFeedback(null);
    setBusyId(bookingId);
    setIsPending(true);
    try {
      const res = await respondToDirectBookingAction({
        bookingId,
        professionalId,
        decision,
      });
      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) router.refresh();
    } catch {
      setFeedback({ ok: false, text: "Network error. Please try again." });
    } finally {
      setBusyId(null);
      setIsPending(false);
    }
  };

  const handleStartJob = async (bookingId: string) => {
    setFeedback(null);
    setBusyId(bookingId);
    setIsPending(true);
    const fd = new FormData();
    fd.append("bookingId", bookingId);
    fd.append("actionType", "start_job");
    try {
      const res = await updateProJobStatusAction(fd);
      setFeedback({ ok: res.ok, text: res.ok ? "Job started and moved to Ongoing." : res.message });
      if (res.ok) {
        setActiveTab("ongoing");
        router.refresh();
      }
    } catch {
      setFeedback({ ok: false, text: "Network error. Please try again." });
    } finally {
      setBusyId(null);
      setIsPending(false);
    }
  };

  const handleConfirmDirectReceipt = async (booking: ProJobRequestItem) => {
    setFeedback(null);
    setBusyId(booking.id);
    setIsPending(true);
    try {
      const res = await fetch(`/api/bookings/${booking.id}/direct-payment/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          directPaymentMethod: booking.direct_payment_method || "cash",
        }),
      });
      const json = await res.json();
      setFeedback({
        ok: res.ok && json.ok,
        text: json.message || json.error || "Direct payment receipt confirmation saved.",
      });
      if (res.ok && json.ok) router.refresh();
    } catch {
      setFeedback({ ok: false, text: "Network error confirming direct payment." });
    } finally {
      setBusyId(null);
      setIsPending(false);
    }
  };

  const handleSubmitCompletion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingJob) return;
    setFeedback(null);
    setBusyId(completingJob.id);
    setIsPending(true);
    const fd = new FormData();
    fd.append("bookingId", completingJob.id);
    fd.append("actionType", "submit_completion");
    fd.append("notes", completionNotes.trim());
    try {
      const res = await updateProJobStatusAction(fd);
      if (res.ok) {
        setCompletingJob(null);
        setCompletionNotes("");
        setFeedback({ ok: true, text: "Marked complete! Waiting for customer sign-off." });
        router.refresh();
      } else {
        setFeedback({ ok: false, text: res.message });
      }
    } catch {
      setFeedback({ ok: false, text: "Network error. Please try again." });
    } finally {
      setBusyId(null);
      setIsPending(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 3-Tab Segmented Switcher */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B]">
        <button
          type="button"
          onClick={() => setActiveTab("upcoming")}
          className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            activeTab === "upcoming"
              ? "bg-[#E8590C] text-white shadow-xs"
              : "text-slate-600 dark:text-slate-300"
          }`}
        >
          Upcoming ({upcomingBookings.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("ongoing")}
          className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            activeTab === "ongoing"
              ? "bg-[#E8590C] text-white shadow-xs"
              : "text-slate-600 dark:text-slate-300"
          }`}
        >
          Ongoing ({ongoingBookings.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("completed")}
          className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            activeTab === "completed"
              ? "bg-[#E8590C] text-white shadow-xs"
              : "text-slate-600 dark:text-slate-300"
          }`}
        >
          Completed ({completedBookings.length})
        </button>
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

      {list.length === 0 ? (
        <div className="p-8 text-center rounded-3xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] space-y-2">
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            No {activeTab} bookings
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
            {activeTab === "upcoming"
              ? "Confirmed and scheduled jobs will show here."
              : activeTab === "ongoing"
              ? "Jobs you have started will show here until completed."
              : "Your completed booking history will appear here."}
          </p>
          {activeTab === "upcoming" && (
            <div className="pt-2">
              <Link
                href="/pro/jobs"
                className="inline-flex items-center justify-center min-h-[42px] px-5 rounded-xl bg-[#E8590C] text-white text-xs font-bold"
              >
                Browse Job Requests →
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {list.map((booking) => {
            const amountText = formatNaira(booking.agreed_amount_kobo);
            const isBusy = isPending && busyId === booking.id;
            const canStart = ["accepted", "confirmed", "scheduled"].includes(booking.status);
            const canComplete = booking.status === "in_progress";
            const isAwaitingDecision = booking.status === "pending_pro_response";

            return (
              <article
                key={booking.id}
                className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 sm:p-5 shadow-2xs space-y-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-mono text-slate-400 block">
                      {booking.reference_code}
                    </span>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug mt-0.5">
                      {booking.title}
                    </h2>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                      booking.status === "completed"
                        ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                        : booking.status === "in_progress"
                        ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
                        : booking.status === "cancelled"
                        ? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                        : "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                    }`}
                  >
                    {booking.status.replace(/_/g, " ")}
                  </span>
                </div>

                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 line-clamp-2">
                  {booking.description}
                </p>

                <BookingAttachmentsGallery
                  attachments={booking.attachments}
                  serviceImageUrl={booking.service?.image_url}
                  serviceName={booking.service?.name || booking.category?.name}
                  variant="compact"
                />

                <div className="p-3 rounded-xl bg-[#FAF7F3] dark:bg-[#16191D] space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      Customer: {booking.customer_display_name}
                    </span>
                    {amountText && (
                      <span className="font-extrabold text-[#E8590C] shrink-0">
                        {amountText}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 truncate">
                    Location: {booking.service_address}
                  </p>
                  {(booking.scheduled_start_at || booking.preferred_date) && (
                    <p className="text-slate-500 dark:text-slate-400">
                      Schedule:{" "}
                      {booking.scheduled_start_at
                        ? new Date(booking.scheduled_start_at).toLocaleString("en-NG", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })
                        : `${booking.preferred_date}${booking.preferred_time_slot ? ` (${booking.preferred_time_slot})` : ""}`}
                    </p>
                  )}

                  {/* Hybrid Payment Mode & Confirmation Status */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        booking.payment_mode === "direct_payment"
                          ? "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                          : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      {booking.payment_mode === "direct_payment"
                        ? `Direct (${(booking.direct_payment_method || "cash").replace(/_/g, " ")})`
                        : booking.online_split_applied
                        ? "Online Paystack (Split)"
                        : "Online (Paystack)"}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        booking.payment_status === "paid"
                          ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {booking.payment_status === "paid" ? "Paid ✓" : "Unpaid"}
                    </span>
                    {booking.payment_mode === "direct_payment" && booking.commission_collection_status && booking.commission_collection_status !== "none" && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300">
                        Commission: {booking.commission_collection_status.replace(/_/g, " ")}
                      </span>
                    )}
                  </div>
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {isAwaitingDecision && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDirectDecision(booking.id, "accept")}
                        className="flex-1 min-w-[110px] min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? "..." : "Accept"}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDirectDecision(booking.id, "decline")}
                        className="flex-1 min-w-[110px] min-h-[44px] rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </>
                  )}

                  {canStart && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStartJob(booking.id)}
                      className="flex-1 min-w-[130px] min-h-[44px] rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
                    >
                      {isBusy ? "Starting..." : "Start Job"}
                    </button>
                  )}

                  {booking.payment_mode === "direct_payment" &&
                    !booking.pro_payment_confirmed_at &&
                    !["cancelled", "pending_pro_response"].includes(booking.status) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleConfirmDirectReceipt(booking)}
                        className="flex-1 min-w-[170px] min-h-[44px] rounded-xl bg-[#1F2328] hover:bg-black dark:bg-amber-600 dark:hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? "Confirming..." : "Confirm Direct Payment Received"}
                      </button>
                    )}

                  {canComplete && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setCompletingJob(booking);
                        setCompletionNotes("");
                      }}
                      className="flex-1 min-w-[140px] min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
                    >
                      Mark Completed
                    </button>
                  )}

                  <Link
                    href={`/pro/messages?bookingRef=${booking.reference_code}`}
                    className="flex-1 min-w-[110px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#2E343B] text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    Message
                  </Link>

                  <Link
                    href={`/pro/jobs/${booking.id}`}
                    className="flex-1 min-w-[110px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#2E343B] text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  >
                    Details
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <DirectSupportPanel
        title="Need Help With a Booking?"
        description="Contact EasyLife Customer Support directly on WhatsApp or via our support form for assistance with any booking."
        accountType="professional"
        category="booking_issue"
      />

      {/* Mobile-Fitted Completion Modal */}
      {completingJob && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#1F2328] rounded-t-3xl sm:rounded-3xl max-w-md w-full max-h-[90dvh] overflow-y-auto border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Mark Job as Completed
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Add a brief summary for <strong>{completingJob.title}</strong>. The customer will be notified to confirm completion.
              </p>
            </div>

            <form onSubmit={handleSubmitCompletion} className="space-y-4">
              <textarea
                rows={4}
                required
                value={completionNotes}
                onChange={(e) => setCompletionNotes(e.target.value)}
                placeholder="Describe the work completed and tested..."
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-sm text-slate-900 dark:text-white"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setCompletingJob(null)}
                  className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending || !completionNotes.trim()}
                  className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {isPending ? "Submitting..." : "Confirm Done"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
