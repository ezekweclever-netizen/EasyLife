import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { fetchAdminBusinesses } from "@/app/actions/admin";

export const metadata: Metadata = {
  title: "Businesses — EasyLife Admin",
  description:
    "View and manage businesses listed in the EasyLife Business Hub directory.",
};

export default async function AdminBusinessesPage() {
  const businesses = await fetchAdminBusinesses();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200 dark:border-[#2E343B]">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C]">
            Business Hub Directory
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-1">
            Registered Businesses
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Review business profiles, contact details, and directory listings across Port Harcourt, Lagos, and Abuja.
          </p>
        </div>

        <Link
          href="/business-hub"
          target="_blank"
          className="text-xs font-semibold text-[#E8590C] hover:underline self-start sm:self-auto"
        >
          View Public Business Hub ↗
        </Link>
      </div>

      <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-slate-200 dark:border-[#2E343B]/80 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
            Businesses ({businesses.length})
          </div>
          <span className="text-2xs text-slate-400">
            Port Harcourt, Lagos &amp; Abuja
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#1F2328]/80 border-b border-slate-200 dark:border-[#2E343B] text-2xs font-extrabold uppercase text-slate-500 dark:text-slate-400 tracking-wider">
              <tr>
                <th className="py-3.5 px-4">Business Name</th>
                <th className="py-3.5 px-4">Category &amp; City</th>
                <th className="py-3.5 px-4">Directory Status</th>
                <th className="py-3.5 px-4">Contact Details</th>
                <th className="py-3.5 px-4">Date Added</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {businesses.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    No businesses registered yet.
                  </td>
                </tr>
              ) : (
                businesses.map((b: any) => (
                  <tr
                    key={b.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900 dark:text-white text-sm">
                        {b.name}
                      </div>
                      <div className="text-2xs text-slate-400 font-mono">
                        /{b.slug}
                      </div>
                      {b.description && (
                        <div className="text-2xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                          {b.description}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        {b.business_category || b.industry || "General Business"}
                      </div>
                      <div className="text-2xs text-slate-500 dark:text-slate-400">
                        {b.city || "Nigeria"}
                        {b.state ? `, ${b.state}` : ""}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-2xs font-bold ${
                          b.is_directory_listed !== false && b.is_active !== false
                            ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {b.is_directory_listed !== false && b.is_active !== false
                          ? "Listed"
                          : "Hidden"}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-slate-800 dark:text-slate-100">
                        {b.contact_email || "No email"}
                      </div>
                      <div className="text-2xs text-slate-500 dark:text-slate-400">
                        {b.contact_phone || "No phone"}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-400 font-mono text-2xs">
                      {new Date(b.created_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
