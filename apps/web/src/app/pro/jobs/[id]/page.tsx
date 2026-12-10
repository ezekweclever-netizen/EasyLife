import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getProfessionalProfile,
  getProJobById,
} from "@/lib/supabase/pro";
import { JobStatusActions } from "@/components/pro/job-status-actions";
import { ProJobPaymentCard } from "@/components/pro/pro-job-payment-card";
import { BookingAttachmentsGallery } from "@/components/booking/booking-attachments-gallery";
import { DirectSupportPanel } from "@/components/support/support-actions";

export const metadata: Metadata = {
  title: "Service Request Details — EasyLife Pro",
  description: "Review service request details, prepare quotation, or manage job execution.",
};

interface ProJobDetailsPageProps {
  params: Promise<{ id: string }>;
}

export default async function ProJobDetailsPage({ params }: ProJobDetailsPageProps) {
  const { id } = await params;
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect(`/login?next=/pro/jobs/${id}`);
  }

  const profile = await getProfessionalProfile(auth.user.id, auth.accessToken);
  if (!profile) {
    redirect("/pro/register");
  }

  const job = await getProJobById(id, profile.id, auth.accessToken);
  if (!job) {
    notFound();
  }

  const isAssigned = job.is_assigned_to_pro;
  const isAcceptedOrBeyond = [
    "accepted",
    "confirmed",
    "scheduled",
    "in_progress",
    "pro_marked_complete",
    "completed",
  ].includes(job.status);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Back link & Header */}
      <div>
        <Link
          href="/pro/jobs"
          className="text-xs font-semibold text-[#E8590C] hover:underline inline-flex items-center gap-1 mb-2"
        >
          ← Back to Job Requests
        </Link>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-medium text-slate-500 dark:text-slate-400">
                {job.reference_code}
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  job.status === "completed"
                    ? "bg-emerald-100 text-emerald-800 dark:text-emerald-300"
                    : job.status === "in_progress"
                    ? "bg-blue-100 text-blue-800"
                    : "bg-amber-100 text-amber-800 dark:text-amber-300"
                }`}
              >
                {job.status.replace("_", " ")}
              </span>
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-1">
              {job.title}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href={`/pro/messages?bookingRef=${job.reference_code}`}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#1F2328] transition"
            >
              💬 Message Customer
            </Link>
          </div>
        </div>
      </div>

      {/* Main Details Card */}
      <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-slate-200 dark:border-[#2E343B] p-6 sm:p-8 shadow-xs space-y-6">
        {/* Category & Urgency */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-[#1F2328] border border-slate-200 dark:border-[#2E343B] text-xs">
          <div>
            <span className="block text-slate-500 dark:text-slate-400 font-medium">Category</span>
            <span className="block font-bold text-slate-900 dark:text-white mt-0.5">
              {job.category?.name || "Service Request"}
            </span>
          </div>
          <div>
            <span className="block text-slate-500 dark:text-slate-400 font-medium">Urgency</span>
            <span className="block font-bold text-slate-900 dark:text-white mt-0.5 capitalize">
              {job.urgency}
            </span>
          </div>
          <div>
            <span className="block text-slate-500 dark:text-slate-400 font-medium">Preferred Date</span>
            <span className="block font-bold text-slate-900 dark:text-white mt-0.5">
              {job.preferred_date || "Flexible"}
            </span>
          </div>
          <div>
            <span className="block text-slate-500 dark:text-slate-400 font-medium">Preferred Time</span>
            <span className="block font-bold text-slate-900 dark:text-white mt-0.5">
              {job.preferred_time_slot || "Anytime"}
            </span>
          </div>
        </div>

        {/* Customer Problem Description */}
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-2">
            Customer Problem Description
          </h2>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
            {job.description}
          </div>
        </div>

        {/* Uploaded Service Photos & Attachments */}
        <BookingAttachmentsGallery
          attachments={job.attachments}
          serviceImageUrl={job.service?.image_url}
          serviceName={job.service?.name || job.category?.name}
          variant="full"
          title="Uploaded Service Photos & Files"
        />

        {/* Location & Customer Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-2">
              Service Location
            </h3>
            <div className="p-4 rounded-xl border border-slate-200 dark:border-[#2E343B] bg-slate-50 dark:bg-[#1F2328] space-y-1 text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">
                {job.service_address}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                {job.lga_or_district ? `${job.lga_or_district}, ` : ""}
                {job.city}, {job.state}
              </p>
              {!isAssigned && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium mt-1">
                  🔒 Exact building number and street protected by NDPA privacy until quotation is accepted.
                </p>
              )}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-2">
              Customer Contact Information
            </h3>
            <div className="p-4 rounded-xl border border-slate-200 dark:border-[#2E343B] bg-slate-50 dark:bg-[#1F2328] space-y-1 text-xs">
              <p className="font-semibold text-slate-900 dark:text-white">
                {job.customer_display_name}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                Phone: {job.customer_phone_masked}
              </p>
              {isAcceptedOrBeyond && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium mt-1">
                  ✓ Booking confirmed and ready for service delivery.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Confirmed Appointment Notification Banner */}
        {job.scheduled_start_at && ["confirmed", "scheduled", "in_progress", "completed"].includes(job.status) && (
          <div className="p-4 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div>
              <span className="font-bold text-teal-950 block">
                ✓ Confirmed Appointment Window
              </span>
              <p className="text-teal-800 dark:text-[#F06A1F]">
                Scheduled for {new Date(job.scheduled_start_at).toLocaleDateString("en-NG", { weekday: "long", year: "numeric", month: "long", day: "numeric" })} at {new Date(job.scheduled_start_at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" })}
                {job.scheduled_end_at && ` – ${new Date(job.scheduled_end_at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" })}`}
              </p>
            </div>
            <span className="px-3 py-1 rounded-full text-[10px] font-bold bg-[#E8590C] text-white uppercase tracking-wider self-start sm:self-auto">
              Locked in Calendar
            </span>
          </div>
        )}

        {/* Hybrid Payment Mode, Direct-Payment Confirmation & Financials */}
        {isAssigned && (
          <ProJobPaymentCard
            bookingId={job.id}
            referenceCode={job.reference_code}
            agreedAmountKobo={job.agreed_amount_kobo}
            paymentMode={job.payment_mode}
            paymentStatus={job.payment_status}
            directPaymentMethod={job.direct_payment_method}
            directPaymentAmountKobo={job.direct_payment_amount_kobo}
            customerPaymentConfirmedAt={job.customer_payment_confirmed_at}
            proPaymentConfirmedAt={job.pro_payment_confirmed_at}
            commissionCollectionStatus={job.commission_collection_status}
            onlineSplitApplied={job.online_split_applied}
            bookingStatus={job.status}
          />
        )}

        {/* Completion Notes if present */}
        {job.pro_completion_notes && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800">
            <span className="text-xs font-bold text-emerald-900 block mb-1">
              Pro Completion Handover Notes
            </span>
            <p className="text-xs text-emerald-800 dark:text-emerald-300 whitespace-pre-wrap">
              {job.pro_completion_notes}
            </p>
          </div>
        )}

        {/* Job Execution Timestamps if recorded */}
        {(job.actual_start_at || job.actual_end_at) && (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1F2328] border border-slate-200 dark:border-[#2E343B] flex flex-wrap gap-6 text-xs">
            {job.actual_start_at && (
              <div>
                <span className="block text-slate-500 dark:text-slate-400 font-medium">Job Started At</span>
                <span className="block font-bold text-slate-900 dark:text-white mt-0.5">
                  {new Date(job.actual_start_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}
                </span>
              </div>
            )}
            {job.actual_end_at && (
              <div>
                <span className="block text-slate-500 dark:text-slate-400 font-medium">Completion Submitted At</span>
                <span className="block font-bold text-slate-900 dark:text-white mt-0.5">
                  {new Date(job.actual_end_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Job Management Controls */}
        <div className="pt-6 border-t border-slate-200 dark:border-[#2E343B]">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 mb-3">
            Job Execution Controls
          </h3>

          <JobStatusActions
            bookingId={job.id}
            professionalId={profile.id}
            currentStatus={job.status}
            isAssignedToPro={Boolean(isAssigned)}
          />

          {!isAssigned && ["submitted", "open", "pending_pro_response", "quoted"].includes(job.status) && (
            <div className="flex items-center gap-3">
              <Link
                href={`/pro/jobs?quote=${job.id}`}
                className="px-5 py-2.5 rounded-lg bg-[#E8590C] text-white text-xs font-bold hover:bg-[#E8590C] transition shadow-xs"
              >
                Prepare Official Quotation →
              </Link>
            </div>
          )}
        </div>
      </div>

      <DirectSupportPanel
        title="Need Help With This Job?"
        description="Contact EasyLife Customer Support directly via WhatsApp or the support form with this booking reference."
        accountType="professional"
        category="booking_issue"
        bookingReference={job.reference_code}
      />
    </div>
  );
}
