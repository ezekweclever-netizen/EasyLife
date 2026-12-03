import React from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { verifyAdminSession } from "@/lib/auth/admin-guard";

export default async function BusinessLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const headerList = await headers();
  const pathname = headerList.get("x-pathname") || "/business";

  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect(`/login?next=${encodeURIComponent(pathname)}`);
  }

  // Enforce Admin-only role restriction: Admin accounts cannot operate Business/Employer portals
  const adminCheck = await verifyAdminSession();
  if (adminCheck.ok) {
    redirect("/admin");
  }

  return <>{children}</>;
}
