import { NextRequest, NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import {
  listSupportEnquiriesForAdmin,
  updateSupportEnquiryByAdmin,
} from "@/lib/support/support-service";

export async function GET(req: NextRequest) {
  const perm = await requireAdminPermission("disputes_support", "read");
  if (!perm.ok) {
    return NextResponse.json({ error: perm.message }, { status: perm.status });
  }

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const category = searchParams.get("category");

  const enquiries = await listSupportEnquiriesForAdmin({ status, category });
  return NextResponse.json(
    {
      ok: true,
      enquiries,
      capabilities: {
        canEdit: Boolean(perm.admin.permissions.disputes_support?.edit),
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(req: NextRequest) {
  const perm = await requireAdminPermission("disputes_support", "edit");
  if (!perm.ok) {
    return NextResponse.json({ error: perm.message }, { status: perm.status });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const enquiryId = String(body.enquiryId || "").trim();
  const status = String(body.status || "").trim();
  if (!enquiryId) {
    return NextResponse.json({ error: "enquiryId is required." }, { status: 400 });
  }
  if (!["received", "in_progress", "resolved"].includes(status)) {
    return NextResponse.json(
      { error: "Status must be received, in_progress, or resolved." },
      { status: 400 }
    );
  }

  const res = await updateSupportEnquiryByAdmin({
    enquiryId,
    status: status as "received" | "in_progress" | "resolved",
    internalNotes: typeof body.internalNotes === "string" ? body.internalNotes : undefined,
    resolutionNotes: typeof body.resolutionNotes === "string" ? body.resolutionNotes : undefined,
    actorUserId: perm.admin.user.id,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 500 });
  }

  return NextResponse.json({ ok: true, message: "Support enquiry updated." });
}
