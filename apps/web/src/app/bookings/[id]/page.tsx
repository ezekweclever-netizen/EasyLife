import React from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getCustomerBookingById, getCustomerProfile } from "@/lib/supabase/customer";
import { getUnreadMessageCount } from "@/lib/supabase/messages";
import { getUnreadNotificationCount } from "@/lib/supabase/notifications";
import { CustomerHeader } from "@/components/customer/customer-header";
import { BookingDetailClient } from "@/components/booking/booking-detail-client";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Booking Details — EasyLife`,
    description: `Track service request status, quotations, and appointments for booking ${id}.`,
  };
}

export default async function BookingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/bookings");
  }

  const { id } = await params;

  const [booking, profile, unreadNotifCount, unreadMsgCount] = await Promise.all([
    getCustomerBookingById(id, auth.user.id, auth.accessToken),
    getCustomerProfile(auth.user.id, auth.accessToken),
    getUnreadNotificationCount(auth.user.id, auth.accessToken),
    getUnreadMessageCount(auth.user.id, auth.accessToken),
  ]);

  if (!booking) {
    notFound();
  }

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

      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <BookingDetailClient
          booking={booking}
          customerEmail={auth.user.email ?? undefined}
        />
      </main>
    </div>
  );
}
