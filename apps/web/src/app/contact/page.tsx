import React from "react";
import type { Metadata } from "next";
import { PublicShell } from "@/components/site/public-shell";
import { PageHero, Section, SectionHeading } from "@/components/site/sections";
import { ContactForm } from "@/components/forms/contact-form";
import { SocialLinks } from "@/components/site/social-links";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getCustomerProfile } from "@/lib/supabase/customer";
import {
  buildWhatsAppSupportUrl,
  OFFICIAL_SUPPORT_DISPLAY_PHONE,
  OFFICIAL_SUPPORT_EMAIL,
  type SupportAccountType,
} from "@/lib/support/support-config";

export const metadata: Metadata = {
  title: "Customer Support & Contact Us — EasyLife Nigeria",
  description:
    "Contact EasyLife Customer Support directly via WhatsApp or our support form for help with bookings, payments, withdrawals, or accounts.",
};

interface ContactPageProps {
  searchParams: Promise<{
    topic?: string;
    category?: string;
    accountType?: string;
    bookingRef?: string;
    txRef?: string;
    subject?: string;
  }>;
}

export default async function ContactPage({ searchParams }: ContactPageProps) {
  const params = await searchParams;
  const auth = await getAuthenticatedUser();
  const profile = auth ? await getCustomerProfile(auth.user.id, auth.accessToken) : null;

  const derivedAccountType: SupportAccountType =
    params.accountType === "professional" ||
    params.accountType === "business_employer" ||
    params.accountType === "customer" ||
    params.accountType === "visitor"
      ? params.accountType
      : profile?.primary_role === "professional"
        ? "professional"
        : profile?.primary_role === "business" || profile?.primary_role === "employer"
          ? "business_employer"
          : auth
            ? "customer"
            : "visitor";

  const waDirectUrl = buildWhatsAppSupportUrl({
    accountType: derivedAccountType,
    topic: params.category || params.topic || null,
    bookingReference: params.bookingRef || null,
    transactionReference: params.txRef || null,
  });

  return (
    <PublicShell>
      <PageHero
        eyebrow="EasyLife Customer Support"
        title="We're Here to Help"
        description="Have an issue with a booking, payment, bank account, or service? Reach EasyLife Customer Support directly on WhatsApp or submit a support request below."
      />

      <Section tone="white">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          {/* Contact Details & Operating Hubs */}
          <div className="lg:col-span-5 space-y-8">
            <div className="rounded-2xl bg-[#1F2328] text-white p-6 border border-[#2E343B] space-y-4">
              <div>
                <h4 className="text-sm sm:text-base font-bold text-[#E8590C] uppercase tracking-wider">
                  Direct Customer Support Channels
                </h4>
                <p className="text-xs text-slate-300 mt-1">
                  For fastest assistance with an active booking or payment, message our official WhatsApp Support desk directly.
                </p>
              </div>
              <div className="space-y-3 text-sm text-slate-300">
                <div className="flex justify-between pb-2 border-b border-slate-800">
                  <span className="text-slate-400">Monday &ndash; Friday</span>
                  <span className="font-semibold text-white">8:00 AM &ndash; 6:00 PM WAT</span>
                </div>
                <div className="flex justify-between pb-2 border-b border-slate-800">
                  <span className="text-slate-400">Saturday</span>
                  <span className="font-semibold text-white">9:00 AM &ndash; 4:00 PM WAT</span>
                </div>
                <div className="flex justify-between pb-2 border-b border-slate-800">
                  <span className="text-slate-400">Support Email</span>
                  <a
                    href={`mailto:${OFFICIAL_SUPPORT_EMAIL}`}
                    className="font-semibold text-white hover:text-[#E8590C]"
                  >
                    {OFFICIAL_SUPPORT_EMAIL}
                  </a>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Official WhatsApp</span>
                  <a
                    href={waDirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold text-[#25D366] hover:underline inline-flex items-center gap-1"
                  >
                    <span>{OFFICIAL_SUPPORT_DISPLAY_PHONE}</span>
                    <span className="text-xs">↗</span>
                  </a>
                </div>
              </div>
              <a
                href={waDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center min-h-[44px] rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-white text-sm font-bold transition shadow-xs"
              >
                Open WhatsApp Customer Support ↗
              </a>
            </div>

            <div>
              <SectionHeading
                id="contact-info-heading"
                eyebrow="Operating Hubs"
                title="Our Regional Offices"
                description="EasyLife maintains active local ground presence across Port Harcourt, Lagos, and Abuja."
              />

              <div className="mt-6 space-y-4">
                <div className="rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 bg-white dark:bg-[#1F2328]">
                  <p className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#E8590C]">
                    Port Harcourt Hub (Rivers State)
                  </p>
                  <p className="text-base font-semibold text-[#1F2328] dark:text-[#FAF7F3] mt-1">
                    EasyLife Operations Desk
                  </p>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
                    Trans-Amadi Commercial Layout, Port Harcourt, Rivers State
                  </p>
                </div>

                <div className="rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 bg-white dark:bg-[#1F2328]">
                  <p className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#E8590C]">
                    Lagos Hub
                  </p>
                  <p className="text-base font-semibold text-[#1F2328] dark:text-[#FAF7F3] mt-1">
                    EasyLife Operations Desk
                  </p>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
                    Admiralty Way, Lekki Phase 1, Lagos State
                  </p>
                </div>

                <div className="rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 bg-white dark:bg-[#1F2328]">
                  <p className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#E8590C]">
                    Abuja Hub (FCT)
                  </p>
                  <p className="text-base font-semibold text-[#1F2328] dark:text-[#FAF7F3] mt-1">
                    EasyLife Operations Desk
                  </p>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
                    Central Business District, Abuja, Federal Capital Territory
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <h4 className="text-sm font-bold uppercase tracking-wider text-[#E8590C]">
                  Follow EasyLife
                </h4>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                  Connect with us on our official social media channels.
                </p>
              </div>
              <SocialLinks variant="contact" />
            </div>
          </div>

          {/* Customer Support Form */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] p-6 sm:p-8 shadow-sm">
              <div className="mb-6">
                <h2 className="text-2xl font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                  Submit a Support Request
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                  Provide your booking or transaction reference if available so our support team can resolve your issue promptly.
                </p>
              </div>

              <ContactForm
                defaultTopic={params.category || params.topic}
                defaultAccountType={derivedAccountType}
                defaultBookingRef={params.bookingRef || ""}
                defaultTransactionRef={params.txRef || ""}
                defaultSubject={params.subject || ""}
                defaultName={profile?.full_name || ""}
                defaultEmail={auth?.user.email || ""}
                defaultPhone={profile?.phone || ""}
              />
            </div>
          </div>
        </div>
      </Section>
    </PublicShell>
  );
}
