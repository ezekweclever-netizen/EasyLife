import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getProfessionalProfile,
  getEligibleJobRequests,
  getProEarningsSummary,
} from "@/lib/supabase/pro";
import { getUserVerificationSummary } from "@/lib/verification/verification-service";
import { VerifiedBadge } from "@/components/verification/verified-badge";
import { ProAvailabilityToggle } from "@/components/pro/pro-availability-toggle";
import { BookingAttachmentsGallery } from "@/components/booking/booking-attachments-gallery";
import { DirectSupportPanel } from "@/components/support/support-actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Home — EasyLife Professional",
  description: "Your mobile-first EasyLife Professional workspace.",
};

interface ProDashboardPageProps {
  searchParams: Promise<{ verification_ref?: string; reference?: string; trxref?: string }>;
}

function formatNaira(kobo: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format((kobo || 0) / 100);
}

export default async function ProDashboardPage({ searchParams }: ProDashboardPageProps) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/pro/dashboard");
  }

  // Forward Paystack verification callbacks seamlessly to the Profile Verification tab
  const params = await searchParams;
  const verRef = params?.verification_ref || params?.reference || params?.trxref;
  if (verRef) {
    redirect(`/pro/profile?tab=verification&verification_ref=${encodeURIComponent(verRef)}#get-verified`);
  }

  const [profile, verificationSummary] = await Promise.all([
    getProfessionalProfile(auth.user.id, auth.accessToken),
    getUserVerificationSummary(auth.user.id),
  ]);

  // New professional who hasn't completed onboarding yet
  if (!profile) {
    return (
      <div className="max-w-lg mx-auto space-y-5 pt-4">
        <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 text-center space-y-4 shadow-xs">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] flex items-center justify-center">
            <svg className="w-7 h-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
            </svg>
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Finish Setting Up Your Profile
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Add your trade, service area, and call-out rate so customers can send you job requests.
            </p>
          </div>
          <Link
            href="/pro/register"
            className="w-full min-h-[48px] inline-flex items-center justify-center px-5 py-3 rounded-2xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-sm font-bold shadow-sm transition-colors"
          >
            Complete Professional Setup →
          </Link>
        </div>

        <Link
          href="/pro/profile?tab=verification#get-verified"
          className="flex items-center justify-between gap-3 bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] px-4 py-3.5 text-sm font-semibold text-slate-800 dark:text-slate-100"
        >
          <span>Apply for Verified Professional Badge</span>
          <span className="text-[#E8590C] font-bold">→</span>
        </Link>
      </div>
    );
  }

  const [openRequests, activeJobs, completedJobs, earnings] = await Promise.all([
    getEligibleJobRequests(
      { city: profile.primary_city, proId: profile.id, statusFilter: "open" },
      auth.accessToken
    ),
    getEligibleJobRequests(
      { proId: profile.id, statusFilter: "active" },
      auth.accessToken
    ),
    getEligibleJobRequests(
      { proId: profile.id, statusFilter: "completed" },
      auth.accessToken
    ),
    getProEarningsSummary(profile.id, auth.accessToken),
  ]);

  const completedCount = Math.max(
    completedJobs.length,
    earnings.completed_jobs_count,
    profile.completed_jobs_count || 0
  );
  const displayName = profile.full_name || profile.business_name;
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  const isPaidVerified = Boolean(verificationSummary.isBadgeActive);
  const nextActiveBooking = activeJobs[0] || null;
  const topOpenRequest = openRequests[0] || null;

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {/* 1. Identity & Availability Card */}
      <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] overflow-hidden shadow-xs">
        {profile.cover_image_url && (
          <div className="h-24 sm:h-28 w-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={profile.cover_image_url}
              alt={`${profile.business_name} cover`}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <div className="p-5 space-y-4">
          <div className="flex items-center gap-3.5">
            {/* Profile Photo with Online Dot */}
            <Link href="/pro/profile" className="relative shrink-0" aria-label="Edit profile photo">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#1F2328] text-white flex items-center justify-center font-extrabold text-lg overflow-hidden border-2 border-[#E6E0D8] dark:border-[#2E343B]">
                {profile.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={profile.avatar_url}
                    alt={displayName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span>{initials}</span>
                )}
              </div>
              <span
                className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white dark:border-[#1F2328] ${
                  profile.is_available ? "bg-emerald-500" : "bg-slate-400"
                }`}
              />
            </Link>

            {/* Name + Verification Badge */}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Welcome back
              </p>
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                  {displayName}
                </h1>
                {isPaidVerified && (
                  <VerifiedBadge category="professional" active showLabel size="sm" />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {profile.business_name} • {profile.primary_city}
                </span>
                {!isPaidVerified && (
                  <Link
                    href="/pro/profile?tab=verification#get-verified"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#1D9BF0]/10 text-[#1D9BF0] hover:bg-[#1D9BF0]/20 transition-colors"
                  >
                    Get Verified →
                  </Link>
                )}
              </div>
            </div>
          </div>

          {/* One-Tap Online/Offline Availability Switch */}
          <ProAvailabilityToggle
            professionalId={profile.id}
            initialAvailable={Boolean(profile.is_available)}
          />
        </div>
      </section>

      {/* 2. Prominent Primary Action Button */}
      <Link
        href="/pro/jobs"
        className="w-full min-h-[54px] flex items-center justify-between gap-3 px-5 py-3.5 rounded-2xl bg-[#E8590C] hover:bg-[#C84A06] active:scale-[0.99] text-white font-bold text-sm sm:text-base shadow-sm transition"
      >
        <span className="flex items-center gap-2.5">
          <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2}>
            <rect x="3" y="7" width="18" height="13" rx="2" />
            <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          </svg>
          <span>
            {openRequests.length > 0
              ? `View Available Jobs & Requests (${openRequests.length})`
              : "View Available Jobs & Requests"}
          </span>
        </span>
        <span aria-hidden="true" className="text-lg leading-none">→</span>
      </Link>

      {/* 3. Four Essential Metrics (2x2 Mobile-First Grid) */}
      <section aria-label="Key Overview" className="grid grid-cols-2 gap-3.5">
        <Link
          href="/pro/jobs"
          className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-2.5 hover:border-[#E8590C]/50 transition-colors shadow-2xs"
        >
          <div className="w-9 h-9 rounded-xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] flex items-center justify-center">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white leading-none">
              {openRequests.length}
            </p>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1.5">
              Booking Requests
            </p>
          </div>
        </Link>

        <Link
          href="/pro/bookings"
          className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-2.5 hover:border-[#E8590C]/50 transition-colors shadow-2xs"
        >
          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <rect x="3" y="4" width="18" height="17" rx="2" />
              <path d="M8 2v4M16 2v4M3 10h18" />
            </svg>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white leading-none">
              {activeJobs.length}
            </p>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1.5">
              Active Bookings
            </p>
          </div>
        </Link>

        <Link
          href="/pro/bookings?tab=completed"
          className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-2.5 hover:border-[#E8590C]/50 transition-colors shadow-2xs"
        >
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M20 6 9 17l-5-5" />
            </svg>
          </div>
          <div>
            <p className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white leading-none">
              {completedCount}
            </p>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1.5">
              Completed Jobs
            </p>
          </div>
        </Link>

        <Link
          href="/pro/earnings"
          className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-2.5 hover:border-[#E8590C]/50 transition-colors shadow-2xs"
        >
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M3 7a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v2h-5a3 3 0 0 0 0 6h5v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
              <path d="M21 10h-6a2 2 0 1 0 0 4h6v-4Z" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white leading-none truncate">
              {formatNaira(earnings.total_earned_kobo)}
            </p>
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1.5">
              Total Earnings
            </p>
          </div>
        </Link>
      </section>

      {/* 4. Focused Next Action (at most 1 Active Booking & 1 New Request) */}
      {nextActiveBooking && (
        <section className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              Active Booking
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 capitalize">
              {nextActiveBooking.status.replace(/_/g, " ")}
            </span>
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {nextActiveBooking.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
              {nextActiveBooking.customer_display_name} • {nextActiveBooking.city}
            </p>
          </div>
          <BookingAttachmentsGallery
            attachments={nextActiveBooking.attachments}
            serviceImageUrl={nextActiveBooking.service?.image_url}
            serviceName={nextActiveBooking.service?.name || nextActiveBooking.category?.name}
            variant="compact"
          />
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <Link
              href={`/pro/messages?bookingRef=${nextActiveBooking.reference_code}`}
              className="min-h-[42px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-[#2E343B] text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
            >
              Message
            </Link>
            <Link
              href={`/pro/jobs/${nextActiveBooking.id}`}
              className="min-h-[42px] inline-flex items-center justify-center rounded-xl bg-[#1F2328] dark:bg-white text-white dark:text-[#1F2328] text-xs font-bold transition-colors"
            >
              Manage Job →
            </Link>
          </div>
        </section>
      )}

      {topOpenRequest && (
        <section className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 space-y-3 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#E8590C]">
              Latest Request
            </span>
            <Link href="/pro/jobs" className="text-xs font-bold text-[#E8590C] hover:underline">
              See all ({openRequests.length})
            </Link>
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {topOpenRequest.title}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
              {topOpenRequest.description}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 truncate">
              {topOpenRequest.service_address}
            </p>
          </div>
          <BookingAttachmentsGallery
            attachments={topOpenRequest.attachments}
            serviceImageUrl={topOpenRequest.service?.image_url}
            serviceName={topOpenRequest.service?.name || topOpenRequest.category?.name}
            variant="compact"
          />
          <Link
            href={`/pro/jobs/${topOpenRequest.id}`}
            className="w-full min-h-[42px] inline-flex items-center justify-center rounded-xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] dark:text-[#F06A1F] text-xs font-bold hover:bg-[#E8590C] hover:text-white transition-colors"
          >
            Review Request →
          </Link>
        </section>
      )}

      {!nextActiveBooking && !topOpenRequest && (
        <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] p-6 text-center space-y-1.5">
          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
            You&apos;re all caught up
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Keep your status Online to receive new service requests in {profile.primary_city}.
          </p>
        </div>
      )}

      <DirectSupportPanel
        title="Need Professional Support?"
        description="Have an issue with a booking, customer, wallet, or bank withdrawal? Reach EasyLife Customer Support directly."
        accountType="professional"
        category="professional_service_issue"
      />
    </div>
  );
}
