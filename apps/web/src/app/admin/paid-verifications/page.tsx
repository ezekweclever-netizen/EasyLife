import React from "react";
import type { Metadata } from "next";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { redirect } from "next/navigation";
import { PaidVerificationManagerClient } from "@/components/admin/paid-verification-manager-client";

export const metadata: Metadata = {
  title: "Paid Verification Management — EasyLife Admin",
  description:
    "Review paid verification applications, approve or reject badges, request written clarification, manage suspensions/revocations, and configure verification pricing.",
};

export default async function AdminPaidVerificationsPage() {
  const adminCheck = await verifyAdminSession();
  if (!adminCheck.ok) {
    redirect(adminCheck.reason === "unauthenticated" ? "/admin/login?next=/admin/paid-verifications" : "/dashboard");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200 dark:border-[#2E343B]">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C]">
            Paid Verification Programme
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-1">
            Verification Management
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Review paid Professional, Business, and Employer verification applications, manage active badges, track revenue, and configure category fees and validity periods.
          </p>
        </div>
      </div>

      <PaidVerificationManagerClient />
    </div>
  );
}
