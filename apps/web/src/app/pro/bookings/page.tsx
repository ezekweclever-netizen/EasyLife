import React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getProfessionalProfile,
  getEligibleJobRequests,
} from "@/lib/supabase/pro";
import { ProBookingsManager } from "@/components/pro/pro-bookings-manager";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Bookings — EasyLife Professional",
  description: "Manage upcoming, ongoing, and completed bookings.",
};

interface ProBookingsPageProps {
  searchParams: Promise<{ tab?: string }>;
}

export default async function ProBookingsPage({ searchParams }: ProBookingsPageProps) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/pro/bookings");
  }

  const profile = await getProfessionalProfile(auth.user.id, auth.accessToken);
  if (!profile) {
    redirect("/pro/register");
  }

  const params = await searchParams;
  const initialTab =
    params?.tab === "ongoing" || params?.tab === "completed" ? params.tab : "upcoming";

  const [openRequests, activeJobs, completedJobs] = await Promise.all([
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
  ]);

  // Direct pending requests assigned to this pro belong in Upcoming too
  const directPending = openRequests.filter(
    (j) => j.is_assigned_to_pro && j.status === "pending_pro_response"
  );

  const upcomingBookings = [
    ...directPending,
    ...activeJobs.filter((j) => ["accepted", "confirmed", "scheduled"].includes(j.status)),
  ];

  const ongoingBookings = activeJobs.filter((j) =>
    ["in_progress", "pro_marked_complete", "disputed"].includes(j.status)
  );

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
          My Bookings
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          Track upcoming visits, ongoing work, and completed history.
        </p>
      </div>

      <ProBookingsManager
        upcomingBookings={upcomingBookings}
        ongoingBookings={ongoingBookings}
        completedBookings={completedJobs}
        professionalId={profile.id}
        initialTab={initialTab}
      />
    </div>
  );
}
