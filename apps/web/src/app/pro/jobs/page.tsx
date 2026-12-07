import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getProfessionalProfile,
  getEligibleJobRequests,
} from "@/lib/supabase/pro";
import { ProJobsManager } from "@/components/pro/pro-jobs-manager";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Jobs — EasyLife Professional",
  description: "View available job requests and active work.",
};

interface ProJobsPageProps {
  searchParams: Promise<{ tab?: string }>;
}

export default async function ProJobsPage({ searchParams }: ProJobsPageProps) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/pro/jobs");
  }

  const profile = await getProfessionalProfile(auth.user.id, auth.accessToken);
  if (!profile) {
    redirect("/pro/register");
  }

  const params = await searchParams;
  const defaultTab = params?.tab === "active" ? "active" : "requests";

  const [openRequests, activeJobs] = await Promise.all([
    getEligibleJobRequests(
      { city: profile.primary_city, proId: profile.id, statusFilter: "open" },
      auth.accessToken
    ),
    getEligibleJobRequests(
      { proId: profile.id, statusFilter: "active" },
      auth.accessToken
    ),
  ]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            Jobs &amp; Requests
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Respond to requests and manage active jobs.
          </p>
        </div>

        <Link
          href="/pro/quotations"
          className="px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#E8590C] transition-colors shrink-0"
        >
          My Quotes
        </Link>
      </div>

      <ProJobsManager
        initialOpenRequests={openRequests}
        initialActiveJobs={activeJobs}
        professionalId={profile.id}
        isVerified={profile.verification_status === "approved"}
        defaultTab={defaultTab}
      />
    </div>
  );
}
