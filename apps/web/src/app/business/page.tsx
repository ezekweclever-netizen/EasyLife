import React from "react";
import type { Metadata } from "next";
import { getActiveBusiness, fetchBusinessPromotions } from "@/app/actions/business";
import { getEmployerVacanciesAndApplications } from "@/app/actions/jobs";
import { BusinessNav } from "@/components/business/business-nav";
import { BusinessDashboardClient } from "@/components/business/business-dashboard-client";
import { RegisterBusinessClient } from "@/components/business/register-business-client";

export const metadata: Metadata = {
  title: "Business Hub Portal — EasyLife",
  description:
    "Manage your EasyLife Business Hub directory listing, products and services, photos and logo, promotions and seasonal deals, and job openings.",
};

export default async function BusinessDashboardPage() {
  const business = await getActiveBusiness();

  if (!business) {
    return <RegisterBusinessClient />;
  }

  const [promotions, jobsData] = await Promise.all([
    fetchBusinessPromotions(String(business.id)),
    getEmployerVacanciesAndApplications().catch(() => ({
      vacancies: [],
      summary: {
        totalVacancies: 0,
        openVacancies: 0,
        totalApplications: 0,
        pendingApplications: 0,
        shortlistedApplications: 0,
        interviewedApplications: 0,
        offeredApplications: 0,
      },
    })),
  ]);

  const servicesOffered = Array.isArray(business.services_offered)
    ? business.services_offered.map((s: unknown) => String(s)).filter(Boolean)
    : [];

  const photos = Array.isArray(business.photos)
    ? business.photos.map((p: unknown) => String(p)).filter(Boolean)
    : [];

  return (
    <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#15181C] text-[#1F2328] dark:text-[#FAF7F3]">
      <BusinessNav
        businessName={String(business.name || "Your Business")}
        businessCity={String(business.city || "Port Harcourt")}
      />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <BusinessDashboardClient
          business={{
            id: String(business.id),
            name: String(business.name || ""),
            slug: String(business.slug || business.id),
            business_category: String(
              business.business_category || business.industry || "General Services"
            ),
            description: String(business.description || ""),
            services_offered: servicesOffered,
            contact_email: String(business.contact_email || ""),
            contact_phone: String(business.contact_phone || ""),
            website: String(business.website || ""),
            address: String(business.address || ""),
            city: String(business.city || "Port Harcourt"),
            state: String(business.state || "Rivers State"),
            logo_url: business.logo_url ? String(business.logo_url) : null,
            photos,
            is_directory_listed: business.is_directory_listed !== false,
            verification_status: String(business.verification_status || "approved"),
          }}
          initialPromotions={promotions}
          activeJobsCount={jobsData.summary.openVacancies}
          totalApplicantsCount={jobsData.summary.totalApplications}
        />
      </main>
    </div>
  );
}
