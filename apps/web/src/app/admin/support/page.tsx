import React from "react";
import Link from "next/link";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import { listSupportEnquiriesForAdmin } from "@/lib/support/support-service";
import { AdminSupportManager } from "@/components/admin/admin-support-manager";

export const dynamic = "force-dynamic";

export default async function AdminCustomerSupportPage() {
  const perm = await requireAdminPermission("disputes_support", "read");
  if (!perm.ok) {
    return (
      <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-8 text-center space-y-4">
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Customer Support Access Restricted
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {perm.message}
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

  const enquiries = await listSupportEnquiriesForAdmin();

  return (
    <AdminSupportManager
      initialEnquiries={enquiries}
      canEdit={Boolean(perm.admin.permissions.disputes_support?.edit)}
    />
  );
}
