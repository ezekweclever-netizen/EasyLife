import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getCustomerProfile } from "@/lib/supabase/customer";
import { getUnreadMessageCount } from "@/lib/supabase/messages";
import { getUnreadNotificationCount, getUserNotifications } from "@/lib/supabase/notifications";
import { CustomerHeader } from "@/components/customer/customer-header";
import { BusinessNav } from "@/components/business/business-nav";
import { NotificationsClient } from "@/components/notifications/notifications-client";

export const metadata: Metadata = {
  title: "Notifications — EasyLife",
  description: "Real-time booking, message, and payment notifications on EasyLife.",
};

export default async function NotificationsPage() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/notifications");
  }

  const [profile, notifications, unreadCount, unreadMsgCount] = await Promise.all([
    getCustomerProfile(auth.user.id, auth.accessToken),
    getUserNotifications(auth.user.id, auth.accessToken, 50),
    getUnreadNotificationCount(auth.user.id, auth.accessToken),
    getUnreadMessageCount(auth.user.id, auth.accessToken),
  ]);

  // Keep Professionals inside the Professional Portal chrome
  if (profile?.primary_role === "professional") {
    redirect("/pro/notifications");
  }

  const isBusinessUser =
    profile?.primary_role === "business" || profile?.primary_role === "employer";

  return (
    <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#15181C] pb-24 md:pb-12 text-[#1F2328] dark:text-[#FAF7F3]">
      {isBusinessUser ? (
        <BusinessNav
          businessName={profile?.full_name || "Business Account"}
          businessCity={profile?.city || "Port Harcourt"}
          userEmail={auth.user.email}
          avatarUrl={profile?.avatar_url ?? null}
          unreadMessagesCount={unreadMsgCount}
          unreadNotificationsCount={unreadCount}
        />
      ) : (
        <CustomerHeader
          user={{
            id: auth.user.id,
            email: auth.user.email,
            fullName: profile?.full_name ?? undefined,
            avatarUrl: profile?.avatar_url ?? null,
            primaryRole: profile?.primary_role ?? "customer",
          }}
          unreadNotificationsCount={unreadCount}
          unreadMessagesCount={unreadMsgCount}
          selectedCity={profile?.city || "Port Harcourt"}
        />
      )}

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3] tracking-tight">
              Notifications
            </h1>
            <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
              Booking updates, new messages, and payment confirmations
            </p>
          </div>

          <Link
            href="/messages"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs font-bold text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] hover:text-[#E8590C] transition self-start sm:self-auto min-h-[42px]"
          >
            <span>Open Messages</span>
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>

        <NotificationsClient
          initialNotifications={notifications}
          initialUnreadCount={unreadCount}
          settingsHref={isBusinessUser ? "/business?tab=settings" : "/profile"}
        />
      </main>
    </div>
  );
}
