import React from "react";
import Link from "next/link";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import { getAdminPayoutsSnapshot } from "@/lib/finance";
import { PayoutsReconciliationClient } from "@/components/admin/payouts-reconciliation-client";

export const dynamic = "force-dynamic";

export default async function AdminPayoutsPage() {
  const perm = await requireAdminPermission("wallets_payouts", "read");

  if (!perm.ok) {
    return (
      <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-8 text-center space-y-4">
        <div className="text-3xl">🔒</div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Payouts &amp; Wallets Access Restricted
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {perm.message} Contact a Super Administrator if your role requires access to professional wallet liabilities or payouts.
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

  const snapshot = await getAdminPayoutsSnapshot();
  const perms = perm.admin.permissions;

  return (
    <PayoutsReconciliationClient
      initialSnapshot={snapshot}
      capabilities={{
        canApprove: Boolean(perms.wallets_payouts?.approve),
        canExecuteTransfer: Boolean(perms.wallets_payouts?.financial_execute),
        canEditPolicy:
          perm.admin.adminRole === "super_admin" && Boolean(perms.settings?.edit),
      }}
    />
  );
}
