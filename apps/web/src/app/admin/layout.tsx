import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import {
  ADMIN_ROLE_MAP,
  resolveSectionForAdminRoute,
} from "@/lib/auth/admin-permissions";
import { AdminSidebar } from "@/components/admin/admin-sidebar";

export const metadata: Metadata = {
  title: "EasyLife Operations & Marketplace Administration",
  description:
    "Enterprise management console for user accounts, professional verification, dispute arbitration, financial governance, and marketplace operations.",
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const headerList = await headers();
  const pathname = headerList.get("x-pathname") || "/admin";

  // Allow dedicated Admin Login and secure Admin Invitation Activation routes without auth loop
  if (pathname === "/admin/login" || pathname === "/admin/accept-invite") {
    return <>{children}</>;
  }

  const adminCheck = await verifyAdminSession();

  if (!adminCheck.ok) {
    if (adminCheck.reason === "unauthenticated") {
      redirect(`/admin/login?next=${encodeURIComponent(pathname)}`);
    }

    const statusTitle =
      adminCheck.reason === "suspended"
        ? "Administrator Account Suspended"
        : adminCheck.reason === "deactivated"
          ? "Administrator Access Revoked"
          : adminCheck.reason === "pending_invitation"
            ? "Administrator Invitation Pending"
            : "Administrator Access Restricted";

    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 space-y-6 shadow-2xl text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center justify-center text-2xl">
            🛡️
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-extrabold text-white">{statusTitle}</h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              {adminCheck.message ||
                `Your signed-in account (${adminCheck.user?.email || "Authenticated User"}) does not hold active administrator permissions for the EasyLife Operations Console.`}
            </p>
          </div>
          <div className="flex flex-col gap-3 pt-2">
            <Link
              href="/dashboard"
              className="w-full py-2.5 px-4 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white font-semibold text-sm transition"
            >
              Return to User Dashboard
            </Link>
            <Link
              href="/admin/login"
              className="w-full py-2.5 px-4 rounded-xl border border-slate-700 hover:bg-slate-800 text-slate-300 font-semibold text-sm transition"
            >
              Sign In with Authorised Administrator Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Server-side route permission enforcement (cannot bypass hidden sidebar links via direct URL!)
  const requiredSection = resolveSectionForAdminRoute(pathname);
  const canReadRoute =
    !requiredSection || Boolean(adminCheck.permissions[requiredSection]?.read);

  const adminEmail = adminCheck.user.email || "admin@easylife.ng";
  const adminName = adminCheck.fullName;
  const roleMeta = ADMIN_ROLE_MAP[adminCheck.adminRole];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row antialiased">
      {/* Permission-Filtered Navigation Sidebar */}
      <AdminSidebar
        adminEmail={adminEmail}
        adminName={adminName}
        adminRole={adminCheck.adminRole}
        permissions={adminCheck.permissions}
      />

      {/* Main Administrative Work Canvas */}
      <div className="flex-1 lg:pl-72 flex flex-col min-h-screen overflow-x-hidden">
        {/* Top Operational Status Header */}
        <header className="h-14 bg-white dark:bg-[#1F2328] border-b border-slate-200 dark:border-[#2E343B] px-4 sm:px-8 flex items-center justify-between gap-4 shrink-0 sticky top-0 z-30 shadow-2xs">
          <div className="flex items-center gap-3 min-w-0 overflow-hidden">
            <div className="flex items-center gap-2 shrink-0">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider whitespace-nowrap">
                EasyLife Admin Console
              </span>
            </div>
            <span className="hidden 2xl:inline-block text-slate-300 dark:text-slate-700 shrink-0">|</span>
            <span className="hidden 2xl:inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-medium truncate">
              Active Regional Hubs:
              <strong className="text-slate-800 dark:text-slate-200 font-semibold">
                Port Harcourt • Lagos • Abuja
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap ${roleMeta.badgeColor}`}
            >
              {roleMeta.shortLabel}
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-2xs font-bold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 whitespace-nowrap">
              🛡️ Audit Trail Immutable
            </span>
          </div>
        </header>

        {/* Content Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto space-y-8">
          {canReadRoute ? (
            children
          ) : (
            <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-8 text-center space-y-4 max-w-xl mx-auto mt-8">
              <div className="text-3xl">🔒</div>
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                Section Restricted for Your Role
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Your assigned role (<strong>{roleMeta.label}</strong>) does not have{" "}
                <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs">
                  {requiredSection}:read
                </code>{" "}
                permission. Contact a Super Administrator if you require access.
              </p>
              <Link
                href="/admin"
                className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-sm font-bold transition"
              >
                Return to Dashboard Overview
              </Link>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
