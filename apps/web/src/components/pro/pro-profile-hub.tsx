"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  CatalogueCategoryNode,
  ProfessionalServiceEligibilityResult,
} from "@easylife/shared-types";
import type { ServiceCategoryItem } from "@/lib/supabase/customer";
import type { getOperatingNeighbourhoods } from "@/lib/supabase/matching";
import type {
  buildProviderRequiredDocumentChecklist,
  ProfessionalProfile,
} from "@/lib/supabase/pro";
import type { getUserVerificationSummary } from "@/lib/verification/verification-service";
import { logoutAction } from "@/app/actions/profile";
import { VerifiedBadge } from "@/components/verification/verified-badge";
import { GetVerifiedPanel } from "@/components/verification/get-verified-panel";
import { ProCoverPhotoUploader } from "@/components/pro/pro-cover-photo-uploader";
import { ProAvailabilityToggle } from "@/components/pro/pro-availability-toggle";
import { ProProfileEditor } from "@/components/pro/pro-profile-editor";
import { ProPortfolioManager } from "@/components/pro/pro-portfolio-manager";
import { ProServicesManager } from "@/components/pro/pro-services-manager";
import { ProLocationsAvailabilityManager } from "@/components/pro/pro-locations-availability-manager";
import { DocumentUploadCard } from "@/components/pro/document-upload-card";

type VerificationSummary = Awaited<ReturnType<typeof getUserVerificationSummary>>;
type ProviderRequiredDocumentChecklist = ReturnType<typeof buildProviderRequiredDocumentChecklist>;
type OperatingNeighbourhoods = Awaited<ReturnType<typeof getOperatingNeighbourhoods>>;

type ProfileTab = "details" | "services" | "locations" | "verification";

interface ProProfileHubProps {
  profile: ProfessionalProfile;
  categories: ServiceCategoryItem[];
  catalogueTree: CatalogueCategoryNode[];
  neighbourhoods: OperatingNeighbourhoods;
  eligibilities: Record<string, ProfessionalServiceEligibilityResult>;
  checklist: ProviderRequiredDocumentChecklist;
  verificationSummary: VerificationSummary;
  initialTab?: ProfileTab;
}

export function ProProfileHub({
  profile,
  categories,
  catalogueTree,
  neighbourhoods,
  eligibilities,
  checklist,
  verificationSummary,
  initialTab = "details",
}: ProProfileHubProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<ProfileTab>(initialTab);
  const [showKycDocs, setShowKycDocs] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Respect #get-verified / #documents hashes automatically
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash === "#get-verified" || window.location.hash === "#verification") {
      setActiveTab("verification");
    } else if (window.location.hash === "#documents") {
      setActiveTab("verification");
      setShowKycDocs(true);
    }
  }, []);

  const tabs: Array<{ id: ProfileTab; label: string }> = [
    { id: "details", label: "Details" },
    { id: "services", label: "Services" },
    { id: "locations", label: "Locations" },
    { id: "verification", label: "Verification" },
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Top Profile Header Card with Cover Photo & Availability */}
      <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] overflow-hidden shadow-xs">
        <ProCoverPhotoUploader
          professionalId={profile.id}
          currentCoverUrl={profile.cover_image_url}
          businessName={profile.business_name}
        />

        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white truncate">
                  {profile.business_name}
                </h1>
                <VerifiedBadge
                  category="professional"
                  active={Boolean(verificationSummary.isBadgeActive)}
                  showLabel
                  size="sm"
                />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {profile.primary_city}, {profile.primary_state}
              </p>
            </div>

            <Link
              href={`/professionals/${profile.id}`}
              className="px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#E8590C] transition-colors shrink-0"
            >
              View Public Profile
            </Link>
          </div>

          <ProAvailabilityToggle
            professionalId={profile.id}
            initialAvailable={Boolean(profile.is_available)}
            compact
          />
        </div>
      </section>

      {/* Clean 4-Tab Segmented Navigation */}
      <div
        role="tablist"
        aria-label="Profile Sections"
        className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B]"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              router.replace(`/pro/profile?tab=${tab.id}`, { scroll: false });
            }}
            className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
              activeTab === tab.id
                ? "bg-[#E8590C] text-white shadow-xs"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Personal & Professional Details + Work Portfolio + Quick Links & Sign Out */}
      {activeTab === "details" && (
        <div className="space-y-5">
          <ProProfileEditor profile={profile} />
          <ProPortfolioManager
            professionalId={profile.id}
            initialPhotos={profile.portfolio_photos}
          />

          {/* Secondary Tools & Account Management (kept cleanly out of main Home clutter) */}
          <section className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 sm:p-5 space-y-3 shadow-2xs">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Account &amp; Quick Tools
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Link
                href="/pro/messages"
                className="min-h-[46px] flex items-center justify-between px-4 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-[#E8590C] transition-colors"
              >
                <span>Customer Messages</span>
                <span className="text-slate-400">→</span>
              </Link>
              <Link
                href="/pro/quotations"
                className="min-h-[46px] flex items-center justify-between px-4 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm font-semibold text-slate-800 dark:text-slate-100 hover:border-[#E8590C] transition-colors"
              >
                <span>My Quotations</span>
                <span className="text-slate-400">→</span>
              </Link>
            </div>

            <form action={logoutAction} className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="submit"
                className="w-full min-h-[46px] rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-400 text-sm font-bold hover:bg-red-100 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
              >
                Sign Out
              </button>
            </form>
          </section>
        </div>
      )}

      {/* Tab 2: Services & Pricing */}
      {activeTab === "services" && (
        <ProServicesManager
          professionalId={profile.id}
          services={profile.services || []}
          categories={categories}
          catalogueTree={catalogueTree}
          eligibilities={eligibilities}
          defaultYearsExperience={profile.years_of_experience}
        />
      )}

      {/* Tab 3: Service Locations & Weekly Availability */}
      {activeTab === "locations" && (
        <ProLocationsAvailabilityManager
          professionalId={profile.id}
          primaryCity={profile.primary_city}
          primaryState={profile.primary_state}
          areas={profile.service_areas || []}
          availability={profile.availability || []}
          neighbourhoods={neighbourhoods}
        />
      )}

      {/* Tab 4: Paid Verification Badge (Get Verified) + Optional Trade Credentials */}
      {activeTab === "verification" && (
        <div className="space-y-5">
          <Suspense fallback={null}>
            <GetVerifiedPanel
              initialSummary={verificationSummary}
              portalLabel="Professional Verification"
            />
          </Suspense>

          <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 shadow-2xs">
            <button
              type="button"
              onClick={() => setShowKycDocs((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Trade Credentials &amp; Optional Documents
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Not required for the Paid Verification Badge. Expand to manage optional trade certificates.
                </p>
              </div>
              <span className="text-xs font-bold text-[#E8590C] shrink-0">
                {showKycDocs ? "Hide" : "Manage"}
              </span>
            </button>

            {showKycDocs && (
              <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <DocumentUploadCard
                  professionalId={profile.id}
                  verificationStatus={profile.verification_status}
                  existingDocuments={profile.documents || []}
                  checklist={checklist}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
