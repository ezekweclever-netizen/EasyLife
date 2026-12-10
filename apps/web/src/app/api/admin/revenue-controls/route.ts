import { NextRequest, NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import {
  getRevenueStreamControlsWithHistory,
  isValidControlledRevenueStream,
  toggleRevenueStreamControl,
} from "@/lib/finance";

export async function GET() {
  const perm = await requireAdminPermission("revenue_controls", "read");
  if (!perm.ok) {
    return NextResponse.json({ error: perm.message }, { status: perm.status });
  }

  const data = await getRevenueStreamControlsWithHistory();
  return NextResponse.json(
    {
      ok: true,
      canEdit:
        perm.admin.adminRole === "super_admin" &&
        Boolean(perm.admin.permissions.revenue_controls?.edit),
      ...data,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(req: NextRequest) {
  const perm = await requireAdminPermission("revenue_controls", "edit");
  if (!perm.ok) {
    return NextResponse.json({ error: perm.message }, { status: perm.status });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (!isValidControlledRevenueStream(body.streamKey)) {
    return NextResponse.json(
      { error: "A valid revenue stream key is required." },
      { status: 400 }
    );
  }

  if (typeof body.isEnabled !== "boolean") {
    return NextResponse.json(
      { error: "Boolean 'isEnabled' field is required." },
      { status: 400 }
    );
  }

  const result = await toggleRevenueStreamControl(perm.admin, {
    streamKey: body.streamKey,
    isEnabled: body.isEnabled,
    reason: typeof body.reason === "string" ? body.reason : undefined,
    disabledMessage:
      typeof body.disabledMessage === "string" ? body.disabledMessage : undefined,
    inFlightValidityHours:
      typeof body.inFlightValidityHours === "number"
        ? body.inFlightValidityHours
        : undefined,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }

  return NextResponse.json(result);
}
