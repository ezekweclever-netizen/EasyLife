import React from "react";
import Link from "next/link";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import { listAdministrators } from "@/lib/admin/admin-management-service";
import { AdminManagementClient } from "@/components/admin/admin-management-client";

export const dynamic = "force-dynamic";

export default async function AdminAdministratorsPage() {
  const perm = await requireAdminPermission("administrators", "read");

  if (!perm.ok) {
    return (
      <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-8 text-center space-y-4">
        <div className="text-3xl">🔒</div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Administrator Management Access Restricted
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {perm.message} Only authorised Super Administrators can manage administrator accounts, roles, and permissions.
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

  const initialData = await listAdministrators();

  return (
    <AdminManagementClient
      initialAdministrators={initialData.administrators}
      initialCounts={initialData.counts}
      initialActiveSuperAdminCount={initialData.activeSuperAdminCount}
      currentAdminAccountId={perm.admin.adminAccountId}
      currentAdminUserId={perm.admin.user.id}
      currentAdminRole={perm.admin.adminRole}
      canCreate={perm.admin.permissions.administrators.create}
      canEdit={perm.admin.permissions.administrators.edit}
    />
  );
}
