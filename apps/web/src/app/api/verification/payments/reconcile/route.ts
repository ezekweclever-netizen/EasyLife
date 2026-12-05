import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { reconcilePendingVerificationPayments } from "@/lib/verification/verification-service";

/**
 * Server-side reconciliation for delayed/missed Paystack webhook events.
 * - Authenticated users can reconcile only their own pending verification payments.
 * - Verified Administrators can reconcile across all pending verification payments.
 */
export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401 }
    );
  }

  const adminCheck = await verifyAdminSession();
  let body: { applicationId?: string; limit?: number } = {};
  try {
    const text = await req.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const summary = await reconcilePendingVerificationPayments({
    userId: adminCheck.ok ? undefined : auth.user.id,
    applicationId: typeof body.applicationId === "string" ? body.applicationId : undefined,
    limit: typeof body.limit === "number" ? body.limit : 10,
  });

  return NextResponse.json({ ok: true, ...summary }, { status: 200 });
}
