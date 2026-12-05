import { NextRequest, NextResponse } from "next/server";
import type { AdminVerificationDecision } from "@easylife/shared-types";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { adminDecideVerification } from "@/lib/verification/verification-service";

const ALLOWED_DECISIONS: readonly AdminVerificationDecision[] = [
  "approve",
  "reject",
  "request_info",
  "suspend",
  "reinstate",
  "revoke",
];

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const adminCheck = await verifyAdminSession();
  if (!adminCheck.ok) {
    return NextResponse.json(
      { ok: false, error: adminCheck.reason === "unauthenticated" ? "Authentication required." : "Administrator access required." },
      { status: adminCheck.reason === "unauthenticated" ? 401 : 403 }
    );
  }

  const { id } = await context.params;
  const applicationId = id?.trim();
  if (!applicationId) {
    return NextResponse.json({ ok: false, error: "Application ID is required." }, { status: 400 });
  }

  let body: { decision?: string; reason?: string; adminNotes?: string };
  try {
    body = (await req.json()) as { decision?: string; reason?: string; adminNotes?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  const decision = body.decision as AdminVerificationDecision;
  if (!decision || !ALLOWED_DECISIONS.includes(decision)) {
    return NextResponse.json(
      { ok: false, error: `Invalid decision. Must be one of: ${ALLOWED_DECISIONS.join(", ")}.` },
      { status: 400 }
    );
  }

  const result = await adminDecideVerification({
    applicationId,
    adminUserId: adminCheck.user.id,
    decision,
    reason: typeof body.reason === "string" ? body.reason : undefined,
    adminNotes: typeof body.adminNotes === "string" ? body.adminNotes : undefined,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
