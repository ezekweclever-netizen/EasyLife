import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getUnreadNotificationCount, getUserNotifications } from "@/lib/supabase/notifications";
import { NotificationsClient } from "@/components/notifications/notifications-client";

export const metadata: Metadata = {
  title: "Notifications — EasyLife Pro",
  description: "Real-time booking requests, customer messages, and wallet payment notifications.",
};

export default async function ProNotificationsPage() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/pro/notifications");
  }

  const [notifications, unreadCount] = await Promise.all([
    getUserNotifications(auth.user.id, auth.accessToken, 50),
    getUnreadNotificationCount(auth.user.id, auth.accessToken),
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3] tracking-tight">
            Notifications
          </h1>
          <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
            New booking requests, customer replies, quote acceptances, and payment alerts
          </p>
        </div>

        <Link
          href="/pro/messages"
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs font-bold text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] hover:text-[#E8590C] transition self-start sm:self-auto min-h-[42px]"
        >
          <span>Open Messages</span>
          <span aria-hidden="true">&rarr;</span>
        </Link>
      </div>

      <NotificationsClient
        initialNotifications={notifications}
        initialUnreadCount={unreadCount}
        settingsHref="/pro/profile"
      />
    </div>
  );
}
