import { NextRequest, NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import {
  getAdministratorById,
  updateAdministrator,
} from "@/lib/admin/admin-management-service";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const perm = await requireAdminPermission("administrators", "read");
  if (!perm.ok) {
    return NextResponse.json({ error: perm.message }, { status: perm.status });
  }

  const { id } = await context.params;
  const data = await getAdministratorById(id);
  if (!data.account) {
    return NextResponse.json({ error: "Administrator account not found." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, ...data });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const perm = await requireAdminPermission("administrators", "edit");
  if (!perm.ok) {
    return NextResponse.json({ error: perm.message }, { status: perm.status });
  }

  const { id } = await context.params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const result = await updateAdministrator(perm.admin, id, {
    fullName: typeof body.fullName === "string" ? body.fullName : undefined,
    phone: typeof body.phone === "string" || body.phone === null ? (body.phone as string | null) : undefined,
    department:
      typeof body.department === "string" || body.department === null
        ? (body.department as string | null)
        : undefined,
    notes: typeof body.notes === "string" || body.notes === null ? (body.notes as string | null) : undefined,
    adminRole: typeof body.adminRole === "string" ? (body.adminRole as any) : undefined,
    status: typeof body.status === "string" ? (body.status as any) : undefined,
    reason: typeof body.reason === "string" ? body.reason : undefined,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }

  return NextResponse.json(result);
}
