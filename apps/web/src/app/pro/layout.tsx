import React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requirePrimaryRole } from "@/lib/auth/role-guard";
import { getEligibleJobRequests, getProfessionalProfile } from "@/lib/supabase/pro";
import { getUnreadMessageCount } from "@/lib/supabase/messages";
import { getUnreadNotificationCount } from "@/lib/supabase/notifications";
import { ProHeader } from "@/components/pro/pro-header";
import { ProBottomNav } from "@/components/pro/pro-bottom-nav";

export const metadata: Metadata = {
  title: "Professional Portal — EasyLife Nigeria",
  description: "Manage bookings, job requests, earnings, and verification on EasyLife.",
};

export default async function ProLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Enforce One Account = One Primary Role: only 'professional' accounts may access /pro/*
  const reqHeaders = await headers();
  const requestedPath = reqHeaders.get("x-next-path") || reqHeaders.get("x-pathname") || "/pro/dashboard";
  const nextPath = requestedPath.startsWith("/pro") ? requestedPath : "/pro/dashboard";
  const guard = await requirePrimaryRole(["professional"], nextPath);
  if (!guard.ok) {
    redirect(guard.redirectPath);
  }
  const auth = { user: guard.user, accessToken: guard.accessToken };

  const profile = await getProfessionalProfile(auth.user.id, auth.accessToken);

  let pendingRequestsCount = 0;
  let activeBookingsCount = 0;
  let unreadMessagesCount = 0;
  let unreadNotificationsCount = 0;

  if (profile) {
    const [openRequests, activeJobs, unreadMsgs, unreadNotifs] = await Promise.all([
      getEligibleJobRequests(
        { city: profile.primary_city, proId: profile.id, statusFilter: "open" },
        auth.accessToken
      ),
      getEligibleJobRequests(
        { proId: profile.id, statusFilter: "active" },
        auth.accessToken
      ),
      getUnreadMessageCount(auth.user.id, auth.accessToken),
      getUnreadNotificationCount(auth.user.id, auth.accessToken),
    ]);
    pendingRequestsCount = openRequests.length;
    activeBookingsCount = activeJobs.length;
    unreadMessagesCount = unreadMsgs;
    unreadNotificationsCount = unreadNotifs;
  }

  return (
    <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#14171A] text-slate-900 dark:text-slate-100 flex flex-col font-sans overflow-x-hidden">
      <ProHeader
        businessName={profile?.business_name || guard.profile.full_name || auth.user.email?.split("@")[0] || "Professional"}
        userEmail={auth.user.email}
        avatarUrl={profile?.avatar_url || guard.profile.avatar_url}
        pendingRequestsCount={pendingRequestsCount}
        activeBookingsCount={activeBookingsCount}
        unreadMessagesCount={unreadMessagesCount}
        unreadNotificationsCount={unreadNotificationsCount}
      />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-8">
        {children}
      </main>

      <ProBottomNav
        pendingRequestsCount={pendingRequestsCount}
        activeBookingsCount={activeBookingsCount}
      />
    </div>
  );
}
