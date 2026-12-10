import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getCustomerBookingsPaginated,
  getCustomerProfile,
  type CustomerBookingItem,
  type CustomerBookingStatusFilter,
} from "@/lib/supabase/customer";
import { getUnreadMessageCount } from "@/lib/supabase/messages";
import { getUnreadNotificationCount } from "@/lib/supabase/notifications";
import { CustomerHeader } from "@/components/customer/customer-header";
import { DirectSupportPanel } from "@/components/support/support-actions";
import { MessageProButton } from "@/components/booking/message-pro-button";
import { getSimpleBookingStatus } from "@/lib/catalogue-display";

export const metadata: Metadata = {
  title: "Bookings — EasyLife",
  description: "Track pending, confirmed, in-progress, completed, and cancelled bookings on EasyLife.",
};

const BOOKINGS_PAGE_SIZE = 15;

const STATUS_TABS: Array<{ id: CustomerBookingStatusFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "confirmed", label: "Confirmed" },
  { id: "in_progress", label: "In Progress" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
];

const VALID_TABS = new Set<string>(STATUS_TABS.map((t) => t.id).concat(["active"]));

interface BookingsPageProps {
  searchParams: Promise<{
    tab?: string;
    page?: string;
  }>;
}

function getPaymentStatusBadge(booking: CustomerBookingItem): { label: string; className: string } {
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
      label: "Unpaid",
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

function formatDateTime(booking: CustomerBookingItem): string {
  if (booking.scheduled_start_at) {
    return new Date(booking.scheduled_start_at).toLocaleDateString("en-NG", {
      weekday: "short",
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

export default async function CustomerBookingsPage({ searchParams }: BookingsPageProps) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/bookings");
  }

  const { tab = "all", page = "1" } = await searchParams;
  const activeTab: CustomerBookingStatusFilter = VALID_TABS.has(tab)
    ? (tab as CustomerBookingStatusFilter)
    : "all";
  const currentPage = Math.max(1, Number.parseInt(page, 10) || 1);
  const offset = (currentPage - 1) * BOOKINGS_PAGE_SIZE;

  const [bookingsResult, profile, unreadNotifCount, unreadMsgCount] = await Promise.all([
    getCustomerBookingsPaginated(auth.user.id, auth.accessToken, {
      statusFilter: activeTab,
      limit: BOOKINGS_PAGE_SIZE,
      offset,
    }),
    getCustomerProfile(auth.user.id, auth.accessToken),
    getUnreadNotificationCount(auth.user.id, auth.accessToken),
    getUnreadMessageCount(auth.user.id, auth.accessToken),
  ]);

  if (profile?.primary_role === "professional") {
    redirect("/pro/bookings");
  }

  const bookings = bookingsResult.items;
  const totalCount = bookingsResult.totalCount;
  const totalPages = Math.max(1, Math.ceil(totalCount / BOOKINGS_PAGE_SIZE));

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
        selectedCity={profile?.city || "Port Harcourt"}
      />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
        {/* Page Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3] tracking-tight">
              My Bookings
            </h1>
            <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
              Track requests, quotes, schedules, and payments
            </p>
          </div>
          <Link
            href={`/post-a-need?city=${encodeURIComponent(profile?.city || "Port Harcourt")}`}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors shadow-xs shrink-0 min-h-[44px]"
          >
            <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            <span>New Booking</span>
          </Link>
        </div>

        {/* Status Tabs: All, Pending, Confirmed, In Progress, Completed, Cancelled */}
        <div
          role="tablist"
          aria-label="Booking status filter"
          className="flex flex-wrap items-center gap-2 pb-1"
        >
          {STATUS_TABS.map((t) => {
            const isActive = activeTab === t.id;
            return (
              <Link
                key={t.id}
                role="tab"
                aria-selected={isActive}
                href={`/bookings?tab=${t.id}`}
                className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors min-h-[40px] inline-flex items-center ${
                  isActive
                    ? "bg-[#E8590C] text-white shadow-xs"
                    : "bg-white dark:bg-[#1F2328] text-[#4A525C] dark:text-[#C3C8CF] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] hover:text-[#E8590C]"
                }`}
              >
                {t.label}
              </Link>
            );
          })}
        </div>

        {/* Bookings List */}
        {bookings.length > 0 ? (
          <div className="space-y-3.5">
            {bookings.map((booking) => {
              const { label: statusLabel, badgeClass } = getSimpleBookingStatus(booking.status);
              const paymentBadge = getPaymentStatusBadge(booking);
              const proName = booking.assigned_pro?.business_name || null;
              const proAvatar = booking.assigned_pro?.avatar_url || null;
              const proInitial = (proName?.charAt(0) || "E").toUpperCase();
              const locationLabel = [booking.service_address, booking.lga_or_district, booking.city]
                .filter(Boolean)
                .join(", ");

              return (
                <article
                  key={booking.id}
                  className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 sm:p-5 shadow-xs space-y-4"
                >
                  {/* Top Row: Professional + Status Badges */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-2xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] font-extrabold text-base flex items-center justify-center overflow-hidden shrink-0 border border-[#E8590C]/25">
                        {proAvatar ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={proAvatar}
                            alt={proName || "Assigned Professional"}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          proInitial
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#4A525C] dark:text-[#C3C8CF]">
                          <span className="font-bold text-[#E8590C]">{booking.reference_code}</span>
                          {booking.category?.name && (
                            <>
                              <span>·</span>
                              <span className="font-sans font-semibold">
                                {booking.category.name}
                                {booking.subcategory?.name ? ` → ${booking.subcategory.name}` : ""}
                              </span>
                            </>
                          )}
                        </div>
                        <h2 className="text-base sm:text-lg font-bold text-[#1F2328] dark:text-[#FAF7F3] mt-0.5 leading-snug">
                          {booking.title}
                        </h2>
                        <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
                          {proName ? (
                            <span className="font-semibold text-[#1F2328] dark:text-[#FAF7F3]">
                              {proName}
                            </span>
                          ) : (
                            <span>Matching verified professional...</span>
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Booking Status & Payment Status */}
                    <div className="flex flex-wrap sm:flex-col items-start sm:items-end gap-1.5 shrink-0">
                      <span className={`px-2.5 py-1 rounded-full font-bold text-xs ${badgeClass}`}>
                        {statusLabel}
                      </span>
                      <span className={`px-2.5 py-0.5 rounded-full font-semibold text-[11px] ${paymentBadge.className}`}>
                        {paymentBadge.label}
                        {booking.payment_amount_kobo && booking.payment_amount_kobo > 0
                          ? ` · ₦${Math.round(booking.payment_amount_kobo / 100).toLocaleString()}`
                          : ""}
                      </span>
                    </div>
                  </div>

                  {/* Metadata Row: Date/Time & Service Location */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] bg-[#FAF7F3] dark:bg-[#15181C] rounded-xl px-3.5 py-2.5 border border-[#E6E0D8]/60 dark:border-[#2E343B]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span aria-hidden="true">📅</span>
                      <span className="truncate">{formatDateTime(booking)}</span>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <span aria-hidden="true">📍</span>
                      <span className="truncate">{locationLabel || booking.city}</span>
                    </div>
                  </div>

                  {/* Action Buttons: View Booking + Message Professional */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <Link
                      href={`/bookings/${booking.id}`}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs sm:text-sm font-bold transition-colors min-h-[44px]"
                    >
                      <span>View Booking</span>
                      <span aria-hidden="true">&rarr;</span>
                    </Link>

                    {booking.professional_id ? (
                      <MessageProButton
                        bookingId={booking.id}
                        label="Message Professional"
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl font-semibold text-xs sm:text-sm border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] hover:text-[#E8590C] transition-colors min-h-[44px] cursor-pointer"
                      />
                    ) : (
                      <Link
                        href="/messages"
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl font-semibold text-xs sm:text-sm border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-[#4A525C] dark:text-[#C3C8CF] hover:border-[#E8590C] hover:text-[#E8590C] transition-colors min-h-[44px]"
                      >
                        <span>Messages</span>
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="pt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E6E0D8] dark:border-[#2E343B]">
                <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF]">
                  Page <span className="font-bold text-[#1F2328] dark:text-[#FAF7F3]">{currentPage}</span> of{" "}
                  <span className="font-bold text-[#1F2328] dark:text-[#FAF7F3]">{totalPages}</span> ({totalCount}{" "}
                  booking{totalCount === 1 ? "" : "s"})
                </p>
                <div className="flex items-center gap-2">
                  {currentPage > 1 && (
                    <Link
                      href={`/bookings?tab=${activeTab}&page=${currentPage - 1}`}
                      className="px-4 py-2 rounded-xl text-xs font-bold border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] min-h-[40px] inline-flex items-center"
                    >
                      &larr; Previous
                    </Link>
                  )}
                  {currentPage < totalPages && (
                    <Link
                      href={`/bookings?tab=${activeTab}&page=${currentPage + 1}`}
                      className="px-4 py-2 rounded-xl text-xs font-bold bg-[#E8590C] text-white hover:bg-[#C84A06] min-h-[40px] inline-flex items-center"
                    >
                      Next &rarr;
                    </Link>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-8 sm:p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] text-2xl mx-auto flex items-center justify-center">
              📋
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                {activeTab === "all"
                  ? "No bookings yet"
                  : `No ${STATUS_TABS.find((t) => t.id === activeTab)?.label.toLowerCase() || activeTab} bookings`}
              </h2>
              <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] max-w-md mx-auto">
                {activeTab === "all"
                  ? "Browse verified professionals or describe what you need to receive clear quotes upfront."
                  : "Switch to another tab or book a new service whenever you need a hand."}
              </p>
            </div>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                href={`/post-a-need?city=${encodeURIComponent(profile?.city || "Port Harcourt")}`}
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors min-h-[44px]"
              >
                Book a Service
              </Link>
              <Link
                href="/services"
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl font-semibold text-xs sm:text-sm border border-[#E6E0D8] dark:border-[#2E343B] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] transition-colors min-h-[44px]"
              >
                Explore Services
              </Link>
            </div>
          </div>
        )}

        <DirectSupportPanel
          title="Issue With a Booking?"
          description="Reach EasyLife Customer Support directly on WhatsApp or send us a message with your booking reference."
          accountType="customer"
          category="booking_issue"
        />
      </main>
    </div>
  );
}
