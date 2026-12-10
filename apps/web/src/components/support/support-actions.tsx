"use client";

import React from "react";
import Link from "next/link";
import {
  buildContactSupportPath,
  buildWhatsAppSupportUrl,
  type SupportAccountType,
  type SupportIssueCategory,
} from "@/lib/support/support-config";

interface DirectSupportPanelProps {
  title?: string;
  description?: string;
  accountType?: SupportAccountType;
  category?: SupportIssueCategory;
  bookingReference?: string | null;
  transactionReference?: string | null;
  compact?: boolean;
  className?: string;
}

export function DirectSupportPanel({
  title = "Need Help? Contact EasyLife Support",
  description = "Speak directly with our Customer Support team via WhatsApp or send us a support request through our contact form.",
  accountType = "customer",
  category = "booking_issue",
  bookingReference,
  transactionReference,
  compact = false,
  className = "",
}: DirectSupportPanelProps) {
  const waUrl = buildWhatsAppSupportUrl({
    accountType,
    topic: category,
    bookingReference,
    transactionReference,
  });

  const contactHref = buildContactSupportPath({
    accountType,
    category,
    bookingReference,
    transactionReference,
  });

  if (compact) {
    return (
      <div
        className={`flex flex-wrap items-center gap-2 ${className}`}
        aria-label="Customer Support Actions"
      >
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-white text-xs font-bold transition shadow-2xs"
        >
          <span>WhatsApp Support</span>
          <span aria-hidden="true">↗</span>
        </a>
        <Link
          href={contactHref}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] hover:border-[#E8590C] text-[#1F2328] dark:text-[#FAF7F3] text-xs font-bold transition"
        >
          <span>Contact Support Form</span>
        </Link>
      </div>
    );
  }

  return (
    <section
      className={`rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs ${className}`}
    >
      <div className="space-y-1 min-w-0">
        <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#9A3412] dark:text-[#FDBA74]">
          Direct Customer Support
        </span>
        <h3 className="text-sm sm:text-base font-extrabold text-[#1F2328] dark:text-white">
          {title}
        </h3>
        <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
          {description}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-white text-xs font-bold transition shadow-xs"
        >
          Chat on WhatsApp ↗
        </a>
        <Link
          href={contactHref}
          className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-xl border border-[#E8590C]/40 bg-[#E8590C]/10 hover:bg-[#E8590C]/20 text-[#E8590C] text-xs font-bold transition"
        >
          Contact Form
        </Link>
      </div>
    </section>
  );
}
