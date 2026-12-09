import React from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requirePrimaryRole } from "@/lib/auth/role-guard";

export default async function BusinessLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const headerList = await headers();
  const pathname = headerList.get("x-pathname") || "/business";

  // Enforce unified Business/Employer role across all /business/* routes.
  // Legacy 'employer' accounts are normalized to 'business' in requirePrimaryRole.
  const guard = await requirePrimaryRole(["business"], pathname);
  if (!guard.ok) {
    redirect(guard.redirectPath);
  }

  return <>{children}</>;
}
