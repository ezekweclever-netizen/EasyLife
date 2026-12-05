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

  // Enforce strict One Account = One Primary Role dashboard separation:
  // - /business/jobs* -> Employer portal ('employer' primary role ONLY)
  // - /business*      -> Business Hub portal ('business' primary role ONLY)
  const requiredRole = pathname.startsWith("/business/jobs") ? "employer" : "business";
  const guard = await requirePrimaryRole([requiredRole], pathname);
  if (!guard.ok) {
    redirect(guard.redirectPath);
  }

  return <>{children}</>;
}
