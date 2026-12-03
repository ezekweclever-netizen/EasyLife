import React from "react";
import type { Metadata } from "next";
import { fetchAdminDocuments } from "@/app/actions/admin";
import { VerificationQueueClient } from "@/components/admin/verification-queue-client";

export const metadata: Metadata = {
  title: "ID & Address Verifications — EasyLife Admin",
  description: "Review government IDs and operating addresses for professionals.",
};

export default async function AdminVerificationsPage({
  searchParams,
}: {
  searchParams?: Promise<{ search?: string }>;
}) {
  const sp = searchParams ? await searchParams : {};
  const docs = await fetchAdminDocuments("all");

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200 dark:border-[#2E343B]">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C]">
            ID &amp; Address Verification
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-1">
            Verification Queue
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Review government IDs, address proofs, and business documents before technicians go live.
          </p>
        </div>
      </div>

      <VerificationQueueClient initialDocs={docs as any} initialSearch={sp.search || ""} />
    </div>
  );
}
