import React from "react";
import Link from "next/link";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import { getRevenueStreamControlsWithHistory } from "@/lib/finance";
import { RevenueStreamControlsClient } from "@/components/admin/revenue-stream-controls-client";

export const dynamic = "force-dynamic";

export default async function AdminRevenueStreamControlsPage() {
  const perm = await requireAdminPermission("revenue_controls", "read");

  if (!perm.ok) {
    return (
      <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-8 text-center space-y-4">
        <div className="text-3xl">🔒</div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Revenue Stream Controls Restricted
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {perm.message} Only authorised Super Administrators can view or modify global EasyLife revenue stream switches.
        </p>
        <Link
          href="/admin"
          className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-[#E8590C] text-white text-sm font-bold hover:bg-[#d14e09] transition"
        >
          Return to Admin Overview
        </Link>
      </div>
    );
  }

  const initialData = await getRevenueStreamControlsWithHistory();
  const canEdit =
    perm.admin.adminRole === "super_admin" &&
    Boolean(perm.admin.permissions.revenue_controls?.edit);

  return (
    <RevenueStreamControlsClient
      initialControls={initialData.controls}
      initialHistory={initialData.history}
      canEdit={canEdit}
    />
  );
}
