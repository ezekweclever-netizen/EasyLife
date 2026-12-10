import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { EASYLIFE_BRAND } from "@easylife/shared-config";
import { PublicShell } from "@/components/site/public-shell";
import { PageHero, Section } from "@/components/site/sections";

export const metadata: Metadata = {
  title: "Terms of Service — EasyLife Nigeria",
  description:
    "Review the terms and conditions governing the use of the EasyLife everyday services marketplace and maintenance platform in Nigeria.",
};

export default function TermsOfServicePage() {
  return (
    <PublicShell>
      <PageHero
        eyebrow="Legal &amp; Operating Agreement"
        title="Terms of Service"
        description="Effective Date: 1 January 2026. Please read these terms carefully before creating an account, requesting services, or offering technical services on EasyLife."
      />

      <Section tone="white">
        <div className="max-w-4xl mx-auto prose prose-slate prose-headings:text-[#1F2328] dark:prose-headings:text-[#FAF7F3] prose-a:text-[#E8590C]">
          <div className="p-6 rounded-2xl bg-[#FCEBDD] dark:bg-[#1F2328] border-2 border-[#E8590C]/30 text-sm text-[#1F2328] dark:text-[#FAF7F3] mb-8 shadow-xs">
            <h2 className="text-base font-bold text-[#E8590C] mb-2 flex items-center gap-2 not-prose">
              <span>📋</span>
              <span>Quick Plain-English Summary</span>
            </h2>
            <ul className="space-y-1.5 text-xs sm:text-sm list-disc pl-5 leading-relaxed text-[#4A525C] dark:text-[#C3C8CF] not-prose">
              <li><strong>Flexible payments:</strong> Choose to pay online via Paystack or pay your professional directly using cash, bank transfer, or POS.</li>
              <li><strong>Clear quotes:</strong> Technicians must list parts and labour costs separately before work begins. No surprise charges.</li>
              <li><strong>Stay on the platform:</strong> All messages, bookings, and payments must happen on EasyLife so our guarantees and support protect you.</li>
              <li><strong>Direct customer support:</strong> Need help with a booking or payment? Contact EasyLife Customer Support directly on WhatsApp or through our website contact form.</li>
            </ul>
          </div>

          <h2 className="text-xl font-bold mt-8 mb-4">1. Scope of the Platform</h2>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            EasyLife provides a technology platform connecting household customers, property managers, and commercial businesses with independent, verified trade professionals for everyday home repairs, technical troubleshooting, and scheduled preventive maintenance across Nigeria.
          </p>

          <h2 className="text-xl font-bold mt-8 mb-4">2. Account Eligibility &amp; Representations</h2>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            To register an account on EasyLife, you must be at least 18 years of age and legally capable of entering into binding contracts under Nigerian law. You represent that all information provided during registration—including your identity, Nigerian mobile phone number, operating address, and trade credentials—is truthful and current.
          </p>

          <h2 className="text-xl font-bold mt-8 mb-4">3. Quotation, Pricing &amp; Hybrid Payments</h2>
          <ul className="text-sm text-slate-700 dark:text-slate-200 space-y-2 list-disc pl-5">
            <li>
              <strong>Itemised Quotations:</strong> All service quotes issued by professionals must itemise replacement materials/parts separately from artisan labour. No undisclosed lump sums or hidden surcharges are permitted.
            </li>
            <li>
              <strong>Online &amp; Direct Payment Options:</strong> EasyLife operates as a hybrid marketplace. When accepting a quotation, customers may choose to pay online through EasyLife&apos;s Paystack integration or pay the professional directly (cash, bank transfer, POS, or another agreed method). Both parties confirm direct payments inside the platform so accurate booking and commission records are maintained.
            </li>
            <li>
              <strong>Commission Collection &amp; Payouts:</strong> For online Paystack payments, applicable EasyLife platform commissions are settled automatically at payment processing. For direct-payment bookings, EasyLife collects the applicable platform commission through the Professional Wallet (deducted from available wallet earnings or settled via subsequent earnings or wallet top-ups).
            </li>
            <li>
              <strong>Job Completion &amp; Follow-up:</strong> Professionals submit completion photos and notes once a service is delivered so customers can inspect the work, confirm completion, or request corrections. If you need assistance at any point, contact EasyLife Customer Support directly.
            </li>
          </ul>

          <h2 className="text-xl font-bold mt-8 mb-4">4. Cancellations &amp; Refund Policy</h2>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            Customers may cancel a booking prior to technician dispatch. If the technician has already arrived on site or procured customized, non-refundable spare parts with documented customer approval, the parts remain the property of the customer, and reasonable call-out transportation costs may apply.
          </p>

          <h2 className="text-xl font-bold mt-8 mb-4">5. Prohibition of Platform Circumvention</h2>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            To protect users and maintain accurate service records, all booking quotes, schedules, and direct-payment confirmations for jobs initiated on EasyLife must be properly recorded on the platform. Attempting to conceal completed platform bookings to evade platform commission obligations constitutes a breach of these terms and may result in account suspension.
          </p>

          <h2 className="text-xl font-bold mt-8 mb-4">6. Customer Support &amp; Issue Assistance</h2>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            If a customer, professional, or business experiences any issue with a booking, payment, or service, they should contact EasyLife Customer Support directly via our official WhatsApp Support channel or website Contact Form with their booking or transaction reference. Our support team will assist directly. Any unresolved legal claim remains subject to applicable Nigerian law.
          </p>

          <h2 className="text-xl font-bold mt-8 mb-4">7. Governing Law</h2>
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            These Terms of Service are governed by and construed in accordance with the laws of the Federal Republic of Nigeria.
          </p>
        </div>
      </Section>
    </PublicShell>
  );
}
