import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getCustomerBookings,
  getCustomerProfile,
  getDiscoverableProfessionals,
  getHomepageCatalogueData,
  type CustomerBookingItem,
} from "@/lib/supabase/customer";
import { getUnreadMessageCount } from "@/lib/supabase/messages";
import { getUnreadNotificationCount } from "@/lib/supabase/notifications";
import { getActiveVerificationBadgesByUserIds } from "@/lib/verification/public-badges";
import { CustomerHeader } from "@/components/customer/customer-header";
import { DirectSupportPanel } from "@/components/support/support-actions";
import { MessageProButton } from "@/components/booking/message-pro-button";
import { VerifiedBadge } from "@/components/verification/verified-badge";
import { Icon } from "@/components/site/icons";
import { getSimpleBookingStatus, resolveCatalogueIcon } from "@/lib/catalogue-display";

export const metadata: Metadata = {
  title: "Home — EasyLife Customer",
  description:
    "Find trusted professionals, manage your bookings, and message verified technicians on EasyLife Nigeria.",
};

interface DashboardPageProps {
  searchParams: Promise<{
    city?: string;
  }>;
}

const ACTIVE_STATUSES = new Set([
  "draft",
  "submitted",
  "open",
  "pending_pro_response",
  "matched",
  "quoted",
  "accepted",
  "confirmed",
  "scheduled",
  "in_progress",
  "pro_marked_complete",
]);

function getPaymentBadge(booking: CustomerBookingItem): { label: string; className: string } {
  const ps = (booking.payment_status || "").toLowerCase();
  if (ps === "paid") {
    return {
      label: "Paid",
      className:
        "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800",
    };
  }
  if (ps === "released" || ps === "settled" || ps === "completed") {
    return {
      label: "Paid",
      className:
        "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800",
    };
  }
  if (ps === "refunded") {
    return {
      label: "Refunded",
      className:
        "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700",
    };
  }
  if (booking.agreed_amount_kobo && booking.agreed_amount_kobo > 0) {
    return {
      label: "Payment Pending",
      className:
        "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800",
    };
  }
  return {
    label: "Awaiting Quote",
    className:
      "bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700",
  };
}

function formatBookingDate(booking: CustomerBookingItem): string {
  if (booking.scheduled_start_at) {
    return new Date(booking.scheduled_start_at).toLocaleDateString("en-NG", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Africa/Lagos",
    });
  }
  if (booking.preferred_date) {
    return booking.preferred_time_slot
      ? `${booking.preferred_date} · ${booking.preferred_time_slot}`
      : booking.preferred_date;
  }
  return new Date(booking.created_at).toLocaleDateString("en-NG", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
}

export default async function CustomerDashboardPage({ searchParams }: DashboardPageProps) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/dashboard");
  }

  const { city: cityParam } = await searchParams;
  const profile = await getCustomerProfile(auth.user.id, auth.accessToken);
  if (profile?.primary_role === "professional") {
    redirect("/pro/dashboard");
  }
  if (profile?.primary_role === "business" || profile?.primary_role === "employer") {
    redirect("/business");
  }
  const selectedCity = cityParam || profile?.city || "Port Harcourt";

  const [catalogueSummary, cityPros, allBookings, unreadNotifCount, unreadMsgCount] =
    await Promise.all([
      getHomepageCatalogueData(),
      getDiscoverableProfessionals({ city: selectedCity, limit: 6 }),
      getCustomerBookings(auth.user.id, auth.accessToken, "all", 12),
      getUnreadNotificationCount(auth.user.id, auth.accessToken),
      getUnreadMessageCount(auth.user.id, auth.accessToken),
    ]);

  const pros =
    cityPros.length > 0
      ? cityPros
      : await getDiscoverableProfessionals({ limit: 6 });

  const paidBadges = await getActiveVerificationBadgesByUserIds(
    pros.map((p) => p.user_id).filter(Boolean),
    "professional"
  );

  const popularCategories = catalogueSummary.mainCategories.slice(0, 8);
  const activeBookings = allBookings.filter((b) => ACTIVE_STATUSES.has(b.status));
  const recentBookings = allBookings.filter((b) => !ACTIVE_STATUSES.has(b.status)).slice(0, 3);

  const firstName =
    (profile?.display_name || profile?.full_name || auth.user.email?.split("@")[0] || "there").split(
      " "
    )[0] || "there";
  const avatarInitial = (firstName.charAt(0) || "C").toUpperCase();

  return (
    <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#15181C] pb-24 md:pb-12 text-[#1F2328] dark:text-[#FAF7F3]">
      <CustomerHeader
        user={{
          id: auth.user.id,
          email: auth.user.email,
          fullName: profile?.full_name ?? undefined,
          avatarUrl: profile?.avatar_url ?? null,
          primaryRole: profile?.primary_role ?? "customer",
        }}
        unreadNotificationsCount={unreadNotifCount}
        unreadMessagesCount={unreadMsgCount}
        selectedCity={selectedCity}
      />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-7">
        {/* 1. Welcome & Search App Card */}
        <section className="rounded-3xl bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-6 shadow-xs space-y-5">
          {/* Welcome Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <Link
                href="/profile"
                aria-label="Open profile settings"
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#1F2328] text-white border-2 border-[#E8590C]/35 flex items-center justify-center font-bold text-lg overflow-hidden shrink-0 shadow-xs"
              >
                {profile?.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={profile.avatar_url}
                    alt={profile.full_name || "Customer avatar"}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  avatarInitial
                )}
              </Link>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[#E8590C]">
                  {selectedCity}
                </p>
                <h1 className="text-xl sm:text-2xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3] tracking-tight leading-snug break-words">
                  Welcome back, {firstName}
                </h1>
              </div>
            </div>

            {/* Quick Unread Indicators */}
            <div className="flex items-center gap-2 shrink-0">
              <Link
                href="/messages"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-xs font-semibold text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] transition-colors min-h-[40px]"
                aria-label={`Messages (${unreadMsgCount} unread)`}
              >
                <svg className="w-4 h-4 text-[#E8590C] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg>
                <span>Messages</span>
                {unreadMsgCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#E8590C] text-white text-[10px] font-bold">
                    {unreadMsgCount > 99 ? "99+" : unreadMsgCount}
                  </span>
                )}
              </Link>

              <Link
                href="/notifications"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-xs font-semibold text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] transition-colors min-h-[40px]"
                aria-label={`Notifications (${unreadNotifCount} unread)`}
              >
                <svg className="w-4 h-4 text-[#E8590C] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                  />
                </svg>
                <span>Alerts</span>
                {unreadNotifCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#E8590C] text-white text-[10px] font-bold">
                    {unreadNotifCount > 99 ? "99+" : unreadNotifCount}
                  </span>
                )}
              </Link>
            </div>
          </div>

          {/* Search Bar: "What service do you need?" */}
          <form action="/services" method="get" className="flex flex-col sm:flex-row gap-2.5">
            <input type="hidden" name="city" value={selectedCity} />
            <div className="relative flex-1">
              <svg
                className="w-5 h-5 text-[#4A525C] dark:text-[#C3C8CF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
              <input
                type="search"
                name="q"
                placeholder="What service do you need?"
                aria-label="What service do you need?"
                className="w-full pl-11 pr-4 py-3.5 rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-sm sm:text-base text-[#1F2328] dark:text-[#FAF7F3] placeholder:text-[#4A525C]/75 dark:placeholder:text-[#C3C8CF]/70 focus:outline-none focus:ring-2 focus:ring-[#E8590C] min-h-[48px]"
              />
            </div>
            <button
              type="submit"
              className="px-6 py-3.5 rounded-2xl bg-[#E8590C] hover:bg-[#C84A06] text-white font-bold text-sm transition-colors shadow-xs min-h-[48px] shrink-0 cursor-pointer"
            >
              Search
            </button>
          </form>

          {/* Compact Primary Quick Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/post-a-need?city=${encodeURIComponent(selectedCity)}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] hover:bg-[#FCEBDD]/80 transition-colors min-h-[36px]"
            >
              <span>+ Book a Service</span>
            </Link>
            <Link
              href={`/services?city=${encodeURIComponent(selectedCity)}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] transition-colors min-h-[36px]"
            >
              <span>Browse Pros in {selectedCity}</span>
            </Link>
            <Link
              href="/bookings"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] transition-colors min-h-[36px]"
            >
              <span>Track Bookings ({activeBookings.length} active)</span>
            </Link>
          </div>
        </section>

        {/* 2. Popular Service Categories */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg sm:text-xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3]">
              Popular Categories
            </h2>
            <Link
              href="/services?view=catalogue"
              className="text-xs sm:text-sm font-bold text-[#E8590C] hover:underline whitespace-nowrap"
            >
              See all {catalogueSummary.mainCategories.length || 12} &rarr;
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {popularCategories.map((cat) => (
              <Link
                key={cat.id}
                href={`/services?cat=${encodeURIComponent(cat.slug)}&city=${encodeURIComponent(selectedCity)}`}
                className="group rounded-2xl bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] p-4 flex flex-col items-start gap-2.5 hover:border-[#E8590C] hover:shadow-sm transition-all min-h-[104px]"
              >
                <div className="w-10 h-10 rounded-xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Icon name={resolveCatalogueIcon(cat.icon_name, cat.slug)} className="w-5 h-5" />
                </div>
                <span className="text-xs sm:text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] leading-snug line-clamp-2 group-hover:text-[#E8590C] transition-colors">
                  {cat.name}
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* 3. Active Bookings */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg sm:text-xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3]">
              Active Bookings
            </h2>
            <Link
              href="/bookings"
              className="text-xs sm:text-sm font-bold text-[#E8590C] hover:underline whitespace-nowrap"
            >
              View all &rarr;
            </Link>
          </div>

          {activeBookings.length > 0 ? (
            <div className="space-y-3">
              {activeBookings.slice(0, 3).map((booking) => {
                const { label: statusLabel, badgeClass } = getSimpleBookingStatus(booking.status);
                const paymentBadge = getPaymentBadge(booking);
                const proName = booking.assigned_pro?.business_name || null;
                const proAvatar = booking.assigned_pro?.avatar_url || null;

                return (
                  <div
                    key={booking.id}
                    className="rounded-2xl bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] p-4 sm:p-5 shadow-xs space-y-3.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-full bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] font-bold text-sm flex items-center justify-center overflow-hidden shrink-0 border border-[#E8590C]/20">
                          {proAvatar ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={proAvatar} alt={proName || "Pro"} className="w-full h-full object-cover" />
                          ) : (
                            (proName?.charAt(0) || "E").toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-bold text-[#1F2328] dark:text-[#FAF7F3] truncate">
                            {booking.title}
                          </h3>
                          <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] truncate">
                            {proName ? proName : "Awaiting verified pro assignment"} ·{" "}
                            {booking.category?.name || "Service"}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${badgeClass}`}>
                          {statusLabel}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${paymentBadge.className}`}>
                          {paymentBadge.label}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4A525C] dark:text-[#C3C8CF]">
                      <span>📅 {formatBookingDate(booking)}</span>
                      <span className="truncate">📍 {booking.lga_or_district || booking.city}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#FAF7F3] dark:border-[#2E343B]">
                      <Link
                        href={`/bookings/${booking.id}`}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center px-4 py-2 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold transition-colors min-h-[40px]"
                      >
                        View Booking
                      </Link>
                      {booking.professional_id && (
                        <MessageProButton bookingId={booking.id} label="Message Pro" compact />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl bg-white dark:bg-[#1F2328] border border-dashed border-[#E6E0D8] dark:border-[#2E343B] p-6 text-center space-y-2.5">
              <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                No active bookings right now
              </p>
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] max-w-sm mx-auto">
                Need a plumber, electrician, cleaner, mechanic, or IT specialist? Find a verified pro in minutes.
              </p>
              <div className="pt-1">
                <Link
                  href={`/services?city=${encodeURIComponent(selectedCity)}`}
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold transition-colors min-h-[42px]"
                >
                  Find a Service
                </Link>
              </div>
            </div>
          )}
        </section>

        {/* 4. Nearby / Recommended Professionals */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg sm:text-xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3]">
              Recommended Professionals
            </h2>
            <Link
              href={`/services?city=${encodeURIComponent(selectedCity)}`}
              className="text-xs sm:text-sm font-bold text-[#E8590C] hover:underline whitespace-nowrap"
            >
              Explore all &rarr;
            </Link>
          </div>

          {pros.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {pros.slice(0, 6).map((pro) => {
                const name = pro.business_name || pro.display_name || "EasyLife Professional";
                const initial = name[0]?.toUpperCase() || "P";
                const paidBadge = paidBadges.get(pro.user_id) || null;
                const calloutNaira =
                  pro.base_callout_fee_kobo && pro.base_callout_fee_kobo > 0
                    ? `₦${Math.round(pro.base_callout_fee_kobo / 100).toLocaleString()}`
                    : "Price on request";

                return (
                  <div
                    key={pro.professional_id}
                    className="rounded-2xl bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] p-4 shadow-xs flex flex-col justify-between gap-3.5"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-[#1F2328] text-white font-bold text-base flex items-center justify-center overflow-hidden shrink-0 border border-[#E6E0D8] dark:border-[#2E343B]">
                          {pro.avatar_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={pro.avatar_url} alt={name} className="w-full h-full object-cover" />
                          ) : (
                            initial
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] truncate">
                              {name}
                            </h3>
                            <VerifiedBadge
                              category="professional"
                              active={Boolean(paidBadge)}
                              size="sm"
                            />
                          </div>
                          <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] line-clamp-1 mt-0.5">
                            {pro.headline || `Verified specialist in ${pro.primary_city || selectedCity}`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs text-[#4A525C] dark:text-[#C3C8CF] pt-1">
                        <span className="font-semibold text-[#1F2328] dark:text-[#FAF7F3]">
                          ★ {pro.average_rating ? Number(pro.average_rating).toFixed(1) : "New"}
                          {pro.review_count > 0 ? ` (${pro.review_count})` : ""}
                        </span>
                        <span className="truncate">📍 {pro.primary_city || selectedCity}</span>
                        <span className="font-bold text-[#E8590C] shrink-0">{calloutNaira}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#FAF7F3] dark:border-[#2E343B]">
                      <Link
                        href={`/professionals/${pro.professional_id}`}
                        className="inline-flex items-center justify-center py-2.5 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-xs font-semibold text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] transition-colors min-h-[40px]"
                      >
                        Profile
                      </Link>
                      <Link
                        href={`/post-a-need?pro=${encodeURIComponent(pro.professional_id)}&city=${encodeURIComponent(
                          pro.primary_city || selectedCity
                        )}`}
                        className="inline-flex items-center justify-center py-2.5 px-3 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold transition-colors min-h-[40px]"
                      >
                        Book
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] p-6 text-center space-y-2">
              <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                No professionals listed for {selectedCity} yet
              </p>
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF]">
                Post your service request and our dispatch team will connect you with an accredited technician.
              </p>
            </div>
          )}
        </section>

        {/* 5. Recent Bookings (Completed / Past) */}
        {recentBookings.length > 0 && (
          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg sm:text-xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3]">
                Recent Bookings
              </h2>
              <Link
                href="/bookings?tab=completed"
                className="text-xs sm:text-sm font-bold text-[#E8590C] hover:underline whitespace-nowrap"
              >
                History &rarr;
              </Link>
            </div>

            <div className="space-y-2.5">
              {recentBookings.map((booking) => {
                const { label: statusLabel, badgeClass } = getSimpleBookingStatus(booking.status);
                return (
                  <Link
                    key={booking.id}
                    href={`/bookings/${booking.id}`}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] p-4 hover:border-[#E8590C] transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] truncate">
                        {booking.title}
                      </p>
                      <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] truncate">
                        {booking.assigned_pro?.business_name || booking.category?.name || "Service"} ·{" "}
                        {formatBookingDate(booking)}
                      </p>
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${badgeClass}`}>
                      {statusLabel}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        <DirectSupportPanel
          title="Need Assistance? Contact EasyLife Support"
          description="Questions about a booking, service provider, or payment? Reach our support team directly on WhatsApp or via our contact form."
          accountType="customer"
          category="booking_issue"
        />
      </main>
    </div>
  );
}
