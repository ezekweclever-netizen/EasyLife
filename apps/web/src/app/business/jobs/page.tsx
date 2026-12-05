import React, { Suspense } from "react";
import type { Metadata } from "next";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getActiveBusiness } from "@/app/actions/business";
import { getEmployerVacanciesAndApplications } from "@/app/actions/jobs";
import { getUserVerificationSummary } from "@/lib/verification/verification-service";
import { BusinessNav } from "@/components/business/business-nav";
import { EmployerJobsClient } from "@/components/business/employer-jobs-client";
import { GetVerifiedPanel } from "@/components/verification/get-verified-panel";

export const metadata: Metadata = {
  title: "Employer Jobs & Candidate Management — EasyLife",
  description:
    "Manage posted trade vacancies, review candidate applications, schedule interviews, and verify your Employer account.",
};

export default async function BusinessJobsPage() {
  const [auth, business, jobsData] = await Promise.all([
    getAuthenticatedUser(),
    getActiveBusiness(),
    getEmployerVacanciesAndApplications(),
  ]);

  const verificationSummary = auth ? await getUserVerificationSummary(auth.user.id) : null;

  return (
    <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#15181C] text-slate-900 dark:text-slate-100">
      <BusinessNav
        businessName={String(business?.name || auth?.user.email?.split("@")[0] || "Employer Operations")}
        businessCity={String(business?.city || "Port Harcourt")}
        portalRole="employer"
      />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        <Suspense fallback={null}>
          <GetVerifiedPanel
            initialSummary={verificationSummary}
            portalLabel="Employer Verification"
          />
        </Suspense>

        <EmployerJobsClient
          initialData={jobsData}
          businessName={business?.name ? String(business.name) : undefined}
        />
      </main>
    </div>
  );
}
