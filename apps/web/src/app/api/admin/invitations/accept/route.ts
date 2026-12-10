import { NextRequest, NextResponse } from "next/server";
import {
  acceptAdminInvitation,
  validateAdminInvitationToken,
} from "@/lib/admin/admin-management-service";

export async function GET(req: NextRequest) {
  const token = new URL(req.url).searchParams.get("token") || "";
  const result = await validateAdminInvitationToken(token);
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }

  return NextResponse.json({
    ok: true,
    fullName: result.fullName,
    email: result.email,
    adminRole: result.adminRole,
    roleLabel: result.roleLabel,
    expiresAt: result.expiresAt,
  });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const result = await acceptAdminInvitation({
    token: String(body.token || ""),
    password: String(body.password || ""),
    fullName: typeof body.fullName === "string" ? body.fullName : undefined,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }

  return NextResponse.json(result);
}
