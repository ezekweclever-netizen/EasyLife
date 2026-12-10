import React from "react";
import Link from "next/link";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import { getFinanceHubSnapshot } from "@/lib/finance";
import { FinanceHubClient } from "@/components/admin/finance-hub-client";

export const dynamic = "force-dynamic";

export default async function AdminFinanceHubPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const txPerm = await requireAdminPermission("finance_transactions", "read");
  const rptPerm = txPerm.ok ? txPerm : await requireAdminPermission("financial_reports", "read");

  if (!rptPerm.ok) {
    return (
      <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-8 text-center space-y-4">
        <div className="text-3xl">🔒</div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Revenue &amp; Monetisation Access Restricted
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {rptPerm.message} Contact a Super Administrator if your role requires access to financial reports or transactions.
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
  let snapshot;
  try {
    snapshot = await getFinanceHubSnapshot();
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
  const perms = rptPerm.admin.permissions;

  return (
    <FinanceHubClient
      initialSnapshot={snapshot}
      initialTab={resolvedSearch?.tab}
      capabilities={{
        canEditFinance: Boolean(perms.finance_transactions?.edit),
        canExportReports: Boolean(perms.financial_reports?.export),
        canApproveRefunds: Boolean(perms.refunds?.approve),
        canCreateExpenses: Boolean(perms.expenses?.create),
        canApproveExpenses: Boolean(perms.expenses?.approve),
        canEditSubscriptions: Boolean(perms.subscriptions?.edit),
        canEditAds: Boolean(perms.content_marketing?.edit || perms.content_marketing?.approve),
        canEditJobs: Boolean(perms.jobs?.edit || perms.jobs?.approve),
        canManageRevenueControls: Boolean(perms.revenue_controls?.edit),
      }}
    />
  );
}
