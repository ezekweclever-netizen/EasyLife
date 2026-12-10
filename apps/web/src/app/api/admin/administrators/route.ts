import { NextRequest, NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import {
  inviteAdministrator,
  listAdministrators,
} from "@/lib/admin/admin-management-service";

export async function GET(req: NextRequest) {
  const perm = await requireAdminPermission("administrators", "read");
  if (!perm.ok) {
    return NextResponse.json({ error: perm.message }, { status: perm.status });
  }

  const { searchParams } = new URL(req.url);
  const data = await listAdministrators({
    search: searchParams.get("search") || undefined,
    role: searchParams.get("role") || undefined,
    status: searchParams.get("status") || undefined,
  });

  return NextResponse.json({
    ok: true,
    currentAdminId: perm.admin.adminAccountId,
    currentAdminRole: perm.admin.adminRole,
    ...data,
  });
}

export async function POST(req: NextRequest) {
  const perm = await requireAdminPermission("administrators", "create");
  if (!perm.ok) {
    return NextResponse.json({ error: perm.message }, { status: perm.status });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const result = await inviteAdministrator(perm.admin, {
    fullName: String(body.fullName || ""),
    email: String(body.email || ""),
    phone: typeof body.phone === "string" ? body.phone : undefined,
    department: typeof body.department === "string" ? body.department : undefined,
    adminRole: String(body.adminRole || "") as any,
    notes: typeof body.notes === "string" ? body.notes : undefined,
    customPermissions: Array.isArray(body.customPermissions) ? (body.customPermissions as any) : [],
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }

  return NextResponse.json(result, { status: 201 });
}
