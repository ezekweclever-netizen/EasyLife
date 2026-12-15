import React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getActiveBusiness, fetchBusinessPromotions } from "@/app/actions/business";
import { getEmployerVacanciesAndApplications } from "@/app/actions/jobs";
import { getUserVerificationSummary } from "@/lib/verification/verification-service";
import { getBusinessMonetizationBundle } from "@/lib/finance/business-monetization-service";
import { getCustomerBookings, getCustomerProfile } from "@/lib/supabase/customer";
import { getUnreadMessageCount } from "@/lib/supabase/messages";
import { getUnreadNotificationCount } from "@/lib/supabase/notifications";
import { BusinessNav } from "@/components/business/business-nav";
import {
  BusinessDashboardClient,
  type BusinessTabKey,
} from "@/components/business/business-dashboard-client";
import { RegisterBusinessClient } from "@/components/business/register-business-client";
import { DirectSupportPanel } from "@/components/support/support-actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Business/Employer Dashboard — EasyLife",
  description:
    "Unified mobile-first workspace to manage your business profile, services, listings, bookings, job vacancies, recruitment, payments, and verification.",
};

const VALID_TABS = new Set<BusinessTabKey>([
  "home",
  "profile",
  "services",
  "bookings",
  "jobs",
  "payments",
  "verification",
  "settings",
]);

export default async function BusinessDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    verification_ref?: string;
    reference?: string;
    trxref?: string;
  }>;
}) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/business");
  }

  const params = await searchParams;
  const verRef = params?.verification_ref;
  const payRef = params?.reference || params?.trxref;
  const rawTab = (
    params?.tab ||
    (verRef ? "verification" : payRef ? "payments" : "home")
  ).toLowerCase() as BusinessTabKey;
  const initialTab: BusinessTabKey = VALID_TABS.has(rawTab) ? rawTab : "home";

  const [
    profile,
    business,
    jobsData,
    verificationSummary,
    bookings,
    unreadMessagesCount,
    unreadNotificationsCount,
  ] = await Promise.all([
    getCustomerProfile(auth.user.id, auth.accessToken),
    getActiveBusiness(),
    getEmployerVacanciesAndApplications(),
    getUserVerificationSummary(auth.user.id),
    getCustomerBookings(auth.user.id, auth.accessToken, "all", 30),
    getUnreadMessageCount(auth.user.id, auth.accessToken),
    getUnreadNotificationCount(auth.user.id, auth.accessToken),
  ]);

  const activeBookingsCount = bookings.filter(
    (b) => !["completed", "cancelled"].includes(b.status)
  ).length;
  const openJobsCount = jobsData.summary.openVacancies;

  if (!business) {
    return (
      <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#15181C] text-[#1F2328] dark:text-[#FAF7F3] pb-24 lg:pb-12">
        <BusinessNav
          businessName={profile?.full_name || "Your Business"}
          businessCity={profile?.city || "Port Harcourt"}
          userEmail={auth.user.email}
          avatarUrl={profile?.avatar_url}
          unreadMessagesCount={unreadMessagesCount}
          unreadNotificationsCount={unreadNotificationsCount}
          openJobsCount={openJobsCount}
          activeBookingsCount={activeBookingsCount}
        />
        <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <RegisterBusinessClient />
        </main>
      </div>
    );
  }

  const [promotions, monetizationBundle] = await Promise.all([
    fetchBusinessPromotions(String(business.id)),
    getBusinessMonetizationBundle(String(business.id), auth.user.id),
  ]);

  const servicesOffered = Array.isArray(business.services_offered)
    ? business.services_offered.map((s: unknown) => String(s)).filter(Boolean)
    : [];

  const photos = Array.isArray(business.photos)
    ? business.photos.map((p: unknown) => String(p)).filter(Boolean)
    : [];

  return (
    <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#15181C] text-[#1F2328] dark:text-[#FAF7F3] pb-24 lg:pb-12">
      <BusinessNav
        businessName={String(business.name || profile?.full_name || "Your Business")}
        businessCity={String(business.city || profile?.city || "Port Harcourt")}
        userEmail={auth.user.email}
        avatarUrl={business.logo_url ? String(business.logo_url) : profile?.avatar_url}
        unreadMessagesCount={unreadMessagesCount}
        unreadNotificationsCount={unreadNotificationsCount}
        openJobsCount={openJobsCount}
        activeBookingsCount={activeBookingsCount}
      />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7">
        <BusinessDashboardClient
          initialTab={initialTab}
          userEmail={auth.user.email || ""}
          business={{
            id: String(business.id),
            name: String(business.name || ""),
            slug: String(business.slug || business.id),
            business_category: String(
              business.business_category || business.industry || "General Services"
            ),
            description: String(business.description || ""),
            services_offered: servicesOffered,
            contact_email: String(business.contact_email || auth.user.email || ""),
            contact_phone: String(business.contact_phone || profile?.phone || ""),
            website: String(business.website || ""),
            address: String(business.address || ""),
            city: String(business.city || profile?.city || "Port Harcourt"),
            state: String(business.state || profile?.state || "Rivers State"),
            logo_url: business.logo_url ? String(business.logo_url) : null,
            photos,
            is_directory_listed: business.is_directory_listed !== false,
            verification_status: String(business.verification_status || "approved"),
          }}
          initialPromotions={promotions}
          initialJobsData={jobsData}
          bookings={bookings}
          verificationSummary={verificationSummary}
          monetizationBundle={monetizationBundle}
        />

        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pb-10">
          <DirectSupportPanel
            title="Business & Employer Support"
            description="Need help with your business profile, job postings, bookings, or payments? Contact EasyLife Customer Support directly."
            accountType="business_employer"
            category="business_account_issue"
          />
        </div>
      </main>
    </div>
  );
}
