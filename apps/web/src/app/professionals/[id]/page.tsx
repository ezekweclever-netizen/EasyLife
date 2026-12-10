import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getCustomerProfile, getProfessionalById, getServiceCategories } from "@/lib/supabase/customer";
import { getActiveVerificationBadgeForUser } from "@/lib/verification/public-badges";
import { PublicShell } from "@/components/site/public-shell";
import { CustomerHeader } from "@/components/customer/customer-header";
import { VerifiedBadge } from "@/components/verification/verified-badge";
import { MessageProProfileButton } from "@/components/messaging/message-pro-profile-button";
import { getProviderTypeLabel } from "@/lib/provider-types";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const pro = await getProfessionalById(id);

  if (!pro) {
    return {
      title: "Professional Profile — EasyLife",
    };
  }

  return {
    title: `${pro.business_name || pro.display_name} — EasyLife Professional`,
    description:
      pro.headline ||
      `Service professional in ${pro.primary_city || "Nigeria"} on EasyLife.`,
  };
}

export default async function ProfessionalProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [auth, pro, categories] = await Promise.all([
    getAuthenticatedUser(),
    getProfessionalById(id),
    getServiceCategories(),
  ]);
  const customerProfile = auth
    ? await getCustomerProfile(auth.user.id, auth.accessToken)
    : null;

  const wrapWithShell = (inner: React.ReactNode) => {
    if (auth) {
      return (
        <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#15181C] pb-24 md:pb-12 text-[#1F2328] dark:text-[#FAF7F3]">
          <CustomerHeader
            user={{
              id: auth.user.id,
              email: auth.user.email,
              fullName: customerProfile?.full_name ?? undefined,
              avatarUrl: customerProfile?.avatar_url ?? null,
              primaryRole: customerProfile?.primary_role ?? "customer",
            }}
            selectedCity={customerProfile?.city || "Port Harcourt"}
          />
          <main>{inner}</main>
        </div>
      );
    }
    return <PublicShell>{inner}</PublicShell>;
  };

  // If not found in database, render verified dispatch alternative
  if (!pro) {
    return wrapWithShell(
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-[#FCEBDD] dark:bg-[#2E343B] text-[#E8590C] text-2xl mx-auto flex items-center justify-center font-bold">
          👤
        </div>
        <h1 className="text-2xl font-bold text-[#1F2328] dark:text-white">Professional Profile Not Found</h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400 max-w-md mx-auto">
          This professional profile is either not yet publicly active or currently offline. You can still submit an open service request, and our operations desk will assign an accredited technician.
        </p>
        <div className="pt-4 flex items-center justify-center gap-3">
          <Link
            href="/book"
            className="px-6 py-2.5 rounded-xl font-bold text-sm bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors"
          >
            Request a Service
          </Link>
          <Link
            href="/services"
            className="px-4 py-2.5 rounded-xl font-semibold text-sm border border-[#CBD5E1] dark:border-[#2E343B] text-[#4A525C] dark:text-slate-200 hover:bg-[#FAF7F3] dark:hover:bg-slate-800"
          >
            Browse Professionals
          </Link>
        </div>
      </div>
    );
  }

  const displayName = pro.display_name || pro.business_name || "EasyLife Professional";
  const initial = displayName[0]?.toUpperCase() || "P";
  const city = pro.primary_city || "Port Harcourt";
  const paidBadge = await getActiveVerificationBadgeForUser(pro.user_id, "professional");
  const portfolioPhotos = Array.isArray(pro.portfolio_photos)
    ? pro.portfolio_photos.filter(Boolean)
    : [];
  const providerClassification = getProviderTypeLabel(pro.provider_type);
  const realWeeklyHours = (pro.availability || []).filter(
    (a) => typeof a.day_of_week === "number" && a.day_of_week >= 0 && a.day_of_week <= 6
  );

  return wrapWithShell(
    <>
      <div className="bg-[#FAF7F3] dark:bg-[#1F2328] border-b border-[#E6E0D8] dark:border-[#2E343B]">
        {pro.cover_image_url && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
            <div className="h-40 sm:h-52 w-full rounded-2xl overflow-hidden border border-[#E6E0D8] dark:border-[#2E343B] bg-slate-900">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={pro.cover_image_url}
                alt={`${displayName} cover`}
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        )}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-start sm:items-center gap-5">
              {pro.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={pro.avatar_url}
                  alt={displayName}
                  className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover border-2 border-white dark:border-[#2E343B] shadow-md shrink-0"
                />
              ) : (
                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[#E8590C] text-white font-black text-3xl flex items-center justify-center shadow-md shrink-0">
                  {initial}
                </div>
              )}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1F2328] dark:text-white">
                    {displayName}
                  </h1>
                  <VerifiedBadge
                    category="professional"
                    active={Boolean(paidBadge)}
                    showLabel
                    size="md"
                  />
                  <span className="px-2.5 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-[#E6E0D8] dark:border-[#2E343B] text-[11px] font-bold text-[#475569] dark:text-slate-300">
                    {providerClassification}
                  </span>
                </div>

                <p className="text-sm font-medium text-[#475569] dark:text-slate-300">
                  {pro.headline || providerClassification}
                </p>

                <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B] dark:text-slate-400 pt-0.5">
                  <span className="flex items-center gap-1">
                    <span className="font-bold text-amber-500">
                      {Number(pro.review_count) > 0 && Number(pro.average_rating) > 0
                        ? `★ ${Number(pro.average_rating).toFixed(1)}`
                        : "No reviews yet"}
                    </span>
                    <span>({pro.review_count || 0} reviews)</span>
                  </span>
                  <span>•</span>
                  <span>📍 {city}, {pro.primary_state || "Nigeria"}</span>
                  {typeof pro.response_rate_pct === "number" && pro.response_rate_pct > 0 && (
                    <>
                      <span>•</span>
                      <span className="text-emerald-700 dark:text-emerald-300 font-semibold">⚡ {pro.response_rate_pct}% response rate</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Booking CTA Card */}
            <div className="bg-white dark:bg-[#1F2328] rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 flex sm:flex-col items-center justify-between gap-4 shadow-xs shrink-0 md:w-64">
              <div className="w-full text-left sm:text-center">
                <span className="text-xs text-[#64748B] dark:text-slate-400 block">Starting Callout Fee</span>
                <span className="text-lg font-extrabold text-[#1F2328] dark:text-white">
                  {pro.base_callout_fee_kobo && pro.base_callout_fee_kobo > 0
                    ? `₦${(pro.base_callout_fee_kobo / 100).toLocaleString()}`
                    : "Price on request"}
                </span>
                {pro.hourly_rate_kobo && pro.hourly_rate_kobo > 0 && (
                  <span className="text-[11px] text-[#64748B] dark:text-slate-400 block mt-0.5">
                    • ₦{(pro.hourly_rate_kobo / 100).toLocaleString()}/hr
                  </span>
                )}
              </div>
              <Link
                href={`/book?pro=${pro.professional_id}`}
                className="w-full text-center px-5 py-2.5 rounded-xl font-bold text-sm bg-[#E8590C] hover:bg-[#C84A06] text-white transition-colors shadow-sm min-h-[44px] inline-flex items-center justify-center"
              >
                Book This Pro
              </Link>
              <MessageProProfileButton
                professionalId={pro.professional_id}
                isAuthenticated={Boolean(auth)}
                isOwnProfile={auth?.user.id === pro.user_id}
              />
            </div>
          </div>
        </div>
      </div>

      {/* DETAILED INFORMATION TABS & SECTIONS */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          
          {/* LEFT 2 COLUMNS: Bio, Experience, Portfolio, Reviews */}
          <div className="lg:col-span-2 space-y-8">
            {/* Description & Bio */}
            <section className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 space-y-3 shadow-xs">
              <h2 className="text-lg font-bold text-[#1F2328] dark:text-white">About This Professional</h2>
              <p className="text-sm text-[#475569] dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {pro.bio ||
                  `${displayName} provides ${providerClassification.toLowerCase()} services in ${city}.`}
              </p>
            </section>

            {/* Experience & Credentials */}
            <section className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 space-y-4 shadow-xs">
              <h2 className="text-lg font-bold text-[#1F2328] dark:text-white">Experience &amp; Verification</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-3.5 rounded-xl bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-slate-800">
                  <span className="text-xs text-[#64748B] dark:text-slate-400 block">Industry Experience</span>
                  <span className="text-lg font-bold text-[#1F2328] dark:text-white">
                    {pro.years_of_experience && pro.years_of_experience > 0
                      ? `${pro.years_of_experience} ${pro.years_of_experience === 1 ? "Year" : "Years"}`
                      : "Declared on inquiry"}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-slate-800">
                  <span className="text-xs text-[#64748B] dark:text-slate-400 block">Completed Jobs</span>
                  <span className="text-lg font-bold text-[#1F2328] dark:text-white">
                    {pro.completed_jobs_count || 0} Completed
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-slate-800">
                  <span className="text-xs text-[#64748B] dark:text-slate-400 block">Verification Status</span>
                  <span className="text-sm font-bold text-[#E8590C] flex items-center gap-1 mt-1">
                    {paidBadge
                      ? "✓ EasyLife Verified Badge Active"
                      : pro.verification_status === "approved"
                        ? "✓ Profile Vetted"
                        : "Standard Provider Profile"}
                  </span>
                </div>
              </div>
            </section>

            {/* Offered Services Catalogue */}
            <section className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 space-y-4 shadow-xs">
              <div>
                <h2 className="text-lg font-bold text-[#1F2328] dark:text-white">
                  Services Offered ({pro.services?.length || 0})
                </h2>
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Verified service specialisations and indicative baseline call-out / starting estimates
                </p>
              </div>

              {pro.services && pro.services.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {pro.services.map((svc) => {
                    const minNaira = (svc.min_price_kobo || 0) / 100;
                    const maxNaira = svc.max_price_kobo ? svc.max_price_kobo / 100 : null;
                    return (
                      <div
                        key={svc.id}
                        className="p-4 rounded-xl border border-[#E6E0D8] dark:border-slate-800 bg-[#FAF7F3] dark:bg-[#1F2328] flex flex-col justify-between gap-2"
                      >
                        <div className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-bold text-[#1F2328] dark:text-white">
                              {svc.service_title || svc.category?.name || "Technical Service"}
                            </h3>
                            {svc.category?.name && (
                              <span className="px-2 py-0.5 rounded bg-[#FCEBDD] dark:bg-[#2E343B] text-[#E8590C] border border-[#E6E0D8] dark:border-teal-800 text-[10px] font-bold shrink-0">
                                {svc.category.name}
                              </span>
                            )}
                          </div>
                          {svc.description && (
                            <p className="text-xs text-[#475569] dark:text-slate-400 leading-relaxed">
                              {svc.description}
                            </p>
                          )}
                          {((svc as any).certification_reference || (svc as any).qualification_notes) && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {(svc as any).certification_reference && (
                                <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-[#E6E0D8] dark:border-slate-700 text-[10px] font-mono text-[#475569] dark:text-slate-300">
                                  Cert: {(svc as any).certification_reference}
                                </span>
                              )}
                              {(svc as any).qualification_notes && (
                                <span className="text-[11px] text-[#64748B] dark:text-slate-400">
                                  {(svc as any).qualification_notes}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="pt-2 border-t border-[#E6E0D8] dark:border-slate-800 flex items-center justify-between text-xs">
                          <span className="text-[#64748B] dark:text-slate-400">Starting Estimate:</span>
                          <span className="font-bold text-[#E8590C]">
                            {minNaira > 0
                              ? `₦${minNaira.toLocaleString("en-NG")}${
                                  maxNaira ? ` – ₦${maxNaira.toLocaleString("en-NG")}` : "+"
                                }`
                              : "Price on request"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Standard callout diagnostics &amp; custom quotation available upon booking.
                </p>
              )}
            </section>

            {/* Real Work Portfolio */}
            <section className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-[#1F2328] dark:text-white">
                  Work Portfolio ({portfolioPhotos.length})
                </h2>
              </div>
              {portfolioPhotos.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                  {portfolioPhotos.map((photoUrl, index) => (
                    <a
                      key={`${photoUrl}-${index}`}
                      href={photoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block border border-[#E6E0D8] dark:border-slate-800 rounded-xl overflow-hidden bg-[#FAF7F3] dark:bg-slate-900 aspect-4/3"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={photoUrl}
                        alt={`${displayName} portfolio sample ${index + 1}`}
                        className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                      />
                    </a>
                  ))}
                </div>
              ) : (
                <div className="p-5 rounded-xl bg-[#FAF7F3] dark:bg-slate-900/40 border border-dashed border-[#E6E0D8] dark:border-slate-800 text-center">
                  <p className="text-xs font-semibold text-[#475569] dark:text-slate-300">
                    No portfolio photos uploaded yet.
                  </p>
                  <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1">
                    You can request work samples directly when booking or messaging {displayName}.
                  </p>
                </div>
              )}
            </section>

            {/* Customer Reviews & Feedback */}
            <section className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-[#1F2328] dark:text-white">Customer Reviews</h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">Verified feedback from completed platform bookings</p>
                </div>
                <div className="flex items-center gap-1.5 text-sm font-bold text-amber-500">
                  <span>
                    {Number(pro.review_count) > 0 && Number(pro.average_rating) > 0
                      ? `★ ${Number(pro.average_rating).toFixed(1)}`
                      : "No reviews yet"}
                  </span>
                  <span className="text-xs text-[#64748B] dark:text-slate-400">({pro.review_count || 0} reviews)</span>
                </div>
              </div>

              {pro.reviews && pro.reviews.length > 0 ? (
                <div className="space-y-4">
                  {pro.reviews.map((rev) => (
                    <article
                      key={rev.id}
                      className="p-4 rounded-xl bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-amber-500">
                          {"★".repeat(Math.max(1, Math.min(5, rev.rating)))}
                          {"☆".repeat(Math.max(0, 5 - rev.rating))}
                        </span>
                        <span className="text-[11px] text-[#64748B] dark:text-slate-400">
                          {new Date(rev.created_at).toLocaleDateString("en-NG", {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      </div>
                      {rev.title && (
                        <h3 className="text-sm font-bold text-[#1F2328] dark:text-white">{rev.title}</h3>
                      )}
                      <p className="text-sm text-[#4A525C] dark:text-slate-300 leading-relaxed">{rev.comment}</p>
                      {rev.professional_response && (
                        <div className="mt-2 p-3 rounded-lg bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-slate-800 text-xs text-[#475569] dark:text-slate-300">
                          <span className="font-bold text-[#E8590C]">Response from {displayName}: </span>
                          {rev.professional_response}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <div className="p-6 rounded-xl bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-slate-800 text-center space-y-2">
                  <p className="text-sm font-bold text-[#1F2328] dark:text-white">No public reviews recorded yet</p>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 max-w-md mx-auto">
                    Be the first customer to book {displayName} through EasyLife and leave a review once the job is completed to your satisfaction.
                  </p>
                  <div className="pt-2">
                    <Link
                      href={`/book?pro=${pro.professional_id}`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#E8590C] hover:underline"
                    >
                      Book this technician now →
                    </Link>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* RIGHT SIDEBAR: Service Areas, Working Hours, Guarantee */}
          <div className="space-y-6">
            {/* Service Areas */}
            <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 space-y-3 shadow-xs">
              <h3 className="text-sm font-bold text-[#1F2328] dark:text-white uppercase tracking-wider">
                Service Areas Covered
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Available for callout dispatch in {city} &amp; nearby districts:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {pro.service_areas && pro.service_areas.length > 0 ? (
                  pro.service_areas.map((area) => (
                    <span
                      key={area.id}
                      className="px-2.5 py-1 rounded-md text-xs font-medium bg-[#FAF7F3] dark:bg-slate-800 text-[#4A525C] dark:text-slate-200"
                    >
                      📍 {area.lga_or_district} ({area.city})
                    </span>
                  ))
                ) : (
                  <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-[#FAF7F3] dark:bg-slate-800 text-[#4A525C] dark:text-slate-200">
                    📍 {city}, {pro.primary_state || "Nigeria"}
                  </span>
                )}
              </div>
            </div>

            {/* Working Hours */}
            <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#1F2328] dark:text-white uppercase tracking-wider">
                  Working Hours &amp; Availability
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    pro.is_available
                      ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {pro.is_available ? "Available" : "Offline"}
                </span>
              </div>
              {realWeeklyHours.length > 0 ? (
                <div className="space-y-1.5 text-xs">
                  {realWeeklyHours.map((slot) => (
                    <div
                      key={String(slot.day_of_week)}
                      className="flex justify-between py-1 border-b border-[#FAF7F3] dark:border-slate-800 last:border-b-0"
                    >
                      <span className="text-[#64748B] dark:text-slate-400">
                        {DAY_NAMES[slot.day_of_week ?? 0]}
                      </span>
                      <span className="font-semibold text-[#1F2328] dark:text-white">
                        {slot.is_available
                          ? `${slot.start_time.slice(0, 5)} – ${slot.end_time.slice(0, 5)}`
                          : "Closed"}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#64748B] dark:text-slate-400">
                  Exact appointment windows are confirmed directly upon booking request.
                </p>
              )}
            </div>

            {/* EasyLife Payment & Support Assurance Pill */}
            <div className="bg-[#FCEBDD] dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 space-y-2 text-xs text-[#E8590C]">
              <div className="flex items-center gap-2 font-bold text-sm text-[#E8590C]">
                <span>🛡️ Flexible Payments &amp; Direct Support</span>
              </div>
              <p className="text-[#4A525C] dark:text-teal-200 leading-relaxed">
                Pay online through EasyLife via Paystack or pay your verified professional directly (cash, bank transfer, or POS). Need help anytime? Reach our support desk on WhatsApp or via the contact form.
              </p>
              <div className="pt-2">
                <Link
                  href={`/book?pro=${pro.professional_id}`}
                  className="w-full block text-center py-2.5 rounded-xl font-bold bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors shadow-xs"
                >
                  Book Appointment
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
