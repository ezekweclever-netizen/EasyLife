import { NextRequest, NextResponse } from "next/server";
import { requirePrimaryRole } from "@/lib/auth/role-guard";
import { submitAdditionalInfoResponse } from "@/lib/verification/verification-service";

export async function POST(req: NextRequest) {
  const guard = await requirePrimaryRole(["professional", "business", "employer"]);
  if (!guard.ok) {
    return NextResponse.json(
      { ok: false, error: guard.message },
      { status: guard.reason === "unauthenticated" ? 401 : 403 }
    );
  }

  let body: { applicationId?: string; response?: string };
  try {
    body = (await req.json()) as { applicationId?: string; response?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  const applicationId = typeof body.applicationId === "string" ? body.applicationId.trim() : "";
  const response = typeof body.response === "string" ? body.response.trim() : "";

  if (!applicationId || !response) {
    return NextResponse.json(
      { ok: false, error: "applicationId and written response are required." },
      { status: 400 }
    );
  }

  const res = await submitAdditionalInfoResponse({
    applicationId,
    userId: guard.user.id,
    response,
  });

  return NextResponse.json(res, { status: res.ok ? 200 : 400 });
}
