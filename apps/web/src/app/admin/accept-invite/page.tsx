import React from "react";
import { AcceptInviteClient } from "@/components/admin/accept-invite-client";

export const dynamic = "force-dynamic";

export default async function AdminAcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  return <AcceptInviteClient initialToken={params.token || ""} />;
}
