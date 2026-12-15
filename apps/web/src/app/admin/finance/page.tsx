import React from "react";
import Link from "next/link";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { getFinanceHubSnapshot } from "@/lib/finance";
import { FinanceHubClient } from "@/components/admin/finance-hub-client";

export const dynamic = "force-dynamic";

export default async function AdminFinanceHubPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const adminCheck = await verifyAdminSession();

  const perms = adminCheck.ok ? adminCheck.permissions : null;
  const canReadFinance = Boolean(perms?.finance_transactions?.read);
  const canReadReports = Boolean(perms?.financial_reports?.read);
  const canReadSubscriptions = Boolean(perms?.subscriptions?.read);
  const canReadAds = Boolean(perms?.content_marketing?.read);
  const canReadJobs = Boolean(perms?.jobs?.read);
  const canReadControls = Boolean(perms?.revenue_controls?.read);
  const canReadRefunds = Boolean(perms?.refunds?.read || canReadFinance);
  const canReadExpenses = Boolean(perms?.expenses?.read || canReadFinance);
  const canReadVerification = Boolean(perms?.verifications?.read || canReadFinance);
  const canReadBusinesses = Boolean(perms?.businesses?.read || canReadFinance);

  const hasAnyHubAccess =
    adminCheck.ok &&
    (canReadFinance || canReadReports || canReadSubscriptions || canReadAds || canReadControls);

  if (!hasAnyHubAccess || !perms) {
    return (
      <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-8 text-center space-y-4">
        <div className="text-3xl">🔒</div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Revenue &amp; Monetisation Access Restricted
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          Your administrator role does not have permission to view Revenue &amp; Monetisation data. Contact a Super Administrator if your role requires access.
        </p>
        <Link
          href="/admin"
          className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#E8590C] text-white text-sm font-bold"
        >
          Return to Dashboard Overview
        </Link>
      </div>
    );
  }

  const resolvedSearch = searchParams ? await searchParams : undefined;
  let fullSnapshot;
  try {
    fullSnapshot = await getFinanceHubSnapshot();
  } catch (err) {
    console.error(
      "[AdminFinanceHubPage] Failed to load financial hub snapshot:",
      err instanceof Error ? err.message : err
    );
    return (
      <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-8 text-center space-y-4">
        <div className="text-3xl">⚠️</div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Unable to Load Revenue &amp; Monetisation Data
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          The financial ledger service did not respond cleanly. Your session and database records remain intact — please retry in a moment.
        </p>
        <div className="flex items-center justify-center gap-3 pt-1">
          <Link
            href="/admin/finance"
            className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#E8590C] text-white text-sm font-bold"
          >
            Retry Revenue Hub
          </Link>
          <Link
            href="/admin"
            className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold"
          >
            Admin Overview
          </Link>
        </div>
      </div>
    );
  }

  // Server-side least-privilege scoping matching GET /api/admin/finance/hub
  const snapshot = {
    ...fullSnapshot,
    revenueControls: canReadControls ? fullSnapshot.revenueControls : [],
    revenueControlHistory: canReadControls ? fullSnapshot.revenueControlHistory : [],
    ledgerEntries: canReadFinance ? fullSnapshot.ledgerEntries : [],
    transactions: canReadFinance ? fullSnapshot.transactions : [],
    commissionRules: canReadFinance ? fullSnapshot.commissionRules : [],
    paidBookings: canReadFinance ? fullSnapshot.paidBookings : [],
    refunds: canReadRefunds ? fullSnapshot.refunds : [],
    expenses: canReadExpenses ? fullSnapshot.expenses : [],
    hybridCommissions: canReadFinance ? fullSnapshot.hybridCommissions : undefined,
    subscriptionPlans: canReadSubscriptions || canReadFinance ? fullSnapshot.subscriptionPlans : [],
    userSubscriptions: canReadSubscriptions || canReadFinance ? fullSnapshot.userSubscriptions : [],
    advertisingPackages: canReadAds || canReadFinance ? fullSnapshot.advertisingPackages : [],
    advertisingCampaigns: canReadAds || canReadFinance ? fullSnapshot.advertisingCampaigns : [],
    leadPackages: canReadBusinesses ? fullSnapshot.leadPackages : [],
    businessLeads: canReadBusinesses ? fullSnapshot.businessLeads : [],
    leadPurchases: canReadBusinesses ? fullSnapshot.leadPurchases : [],
  };

  return (
    <FinanceHubClient
      initialSnapshot={snapshot}
      initialTab={resolvedSearch?.tab}
      capabilities={{
        canReadReports: canReadReports || canReadFinance,
        canReadFinance,
        canReadSubscriptions: canReadSubscriptions || canReadFinance,
        canReadVerification,
        canReadAds: canReadAds || canReadFinance,
        canReadLeads: canReadBusinesses,
        canReadJobs: canReadJobs || canReadFinance,
        canReadRefunds,
        canReadExpenses,
        canReadControls,
        canEditFinance: Boolean(perms.finance_transactions?.edit),
        canExportReports: Boolean(perms.financial_reports?.export),
        canApproveRefunds: Boolean(perms.refunds?.approve),
        canCreateExpenses: Boolean(perms.expenses?.create),
        canApproveExpenses: Boolean(perms.expenses?.approve),
        canEditSubscriptions: Boolean(perms.subscriptions?.edit),
        canEditAds: Boolean(perms.content_marketing?.edit || perms.content_marketing?.approve),
        canEditJobs: Boolean(perms.jobs?.edit || perms.jobs?.approve),
        canManageRevenueControls:
          adminCheck.adminRole === "super_admin" && Boolean(perms.revenue_controls?.edit),
      }}
    />
  );
}
