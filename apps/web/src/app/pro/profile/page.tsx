import React, { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  buildProviderRequiredDocumentChecklist,
  getProfessionalProfile,
  getProfessionalServiceEligibilities,
} from "@/lib/supabase/pro";
import {
  getServiceCatalogueTree,
  getServiceCategories,
} from "@/lib/supabase/customer";
import { getOperatingNeighbourhoods } from "@/lib/supabase/matching";
import { getUserVerificationSummary } from "@/lib/verification/verification-service";
import { GetVerifiedPanel } from "@/components/verification/get-verified-panel";
import { ProProfileHub } from "@/components/pro/pro-profile-hub";
import { DirectSupportPanel } from "@/components/support/support-actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Profile & Settings — EasyLife Professional",
  description: "Manage your photos, professional details, services, locations, availability, and verification.",
};

interface ProProfilePageProps {
  searchParams: Promise<{ tab?: string; verification_ref?: string; reference?: string; trxref?: string }>;
}

export default async function ProProfilePage({ searchParams }: ProProfilePageProps) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/pro/profile");
  }

  const params = await searchParams;
  const hasVerificationCallback = Boolean(
    params?.verification_ref || params?.reference || params?.trxref
  );

  const [profile, verificationSummary] = await Promise.all([
    getProfessionalProfile(auth.user.id, auth.accessToken),
    getUserVerificationSummary(auth.user.id),
  ]);

  // If no professional profile yet, still allow accessing Paid Verification + quick onboarding CTA
  if (!profile) {
    return (
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 text-center space-y-3">
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
            Complete Your Professional Profile
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Finish registration to manage your photos, services, and service locations.
          </p>
          <Link
            href="/pro/register"
            className="inline-flex items-center justify-center min-h-[46px] px-5 rounded-2xl bg-[#E8590C] text-white text-sm font-bold"
          >
            Complete Setup →
          </Link>
        </div>

        <Suspense fallback={null}>
          <GetVerifiedPanel
            initialSummary={verificationSummary}
            portalLabel="Professional Verification"
          />
        </Suspense>
      </div>
    );
  }

  const [categories, catalogueTree, neighbourhoods] = await Promise.all([
    getServiceCategories(),
    getServiceCatalogueTree(false, auth.accessToken),
    getOperatingNeighbourhoods(),
  ]);

  const catalogueServiceIds = (profile.services || [])
    .map((s) => s.service_id)
    .filter((id): id is string => Boolean(id));

  const eligibilities = await getProfessionalServiceEligibilities(
    profile.id,
    catalogueServiceIds,
    auth.accessToken
  );

  const checklist = buildProviderRequiredDocumentChecklist(profile);

  const validTabs = ["details", "services", "locations", "verification"] as const;
  const requestedTab = params?.tab;
  const initialTab = hasVerificationCallback
    ? "verification"
    : validTabs.includes(requestedTab as (typeof validTabs)[number])
    ? (requestedTab as (typeof validTabs)[number])
    : "details";

  return (
    <div className="space-y-6">
      <ProProfileHub
        profile={profile}
        categories={categories}
        catalogueTree={catalogueTree}
        neighbourhoods={neighbourhoods}
        eligibilities={eligibilities}
        checklist={checklist}
        verificationSummary={verificationSummary}
        initialTab={initialTab}
      />
      <DirectSupportPanel
        title="Account &amp; Profile Support"
        description="Need help updating your profile, verification documents, or settings? Contact EasyLife Customer Support directly."
        accountType="professional"
        category="verification_issue"
      />
    </div>
  );
}
