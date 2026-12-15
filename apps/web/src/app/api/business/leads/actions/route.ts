import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { paystackService } from "@/lib/payments/paystack-service";
import { unlockLeadWithActiveCredit, updateBusinessLeadStatus } from "@/lib/finance";

export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const action = String(body.action || "");

  if (action === "verify_checkout") {
    const reference = String(body.reference || "").trim();
    if (!reference) {
      return NextResponse.json({ error: "Payment reference is required." }, { status: 400 });
    }
    const verified = await paystackService.verifyTransaction(reference, {
      userId: auth.user.id,
    });
    return NextResponse.json(
      {
        ok: verified.success,
        status: verified.status,
        reference: verified.reference,
        message: verified.success
          ? `Payment ${verified.reference} verified and activated.`
          : verified.error || "Unable to verify payment yet.",
      },
      { status: verified.success ? 200 : 400 }
    );
  }

  const businessId = String(body.businessId || "").trim();
  const leadId = String(body.leadId || "").trim();
  if (!businessId || !leadId) {
    return NextResponse.json({ error: "businessId and leadId are required." }, { status: 400 });
  }

  if (action === "unlock_with_credit") {
    const res = await unlockLeadWithActiveCredit(businessId, auth.user.id, leadId);
    return NextResponse.json(res, { status: res.status });
  }

  if (action === "update_status") {
    const nextStatus = String(body.status || "");
    if (!["viewed", "contacted", "converted", "archived"].includes(nextStatus)) {
      return NextResponse.json({ error: "Invalid lead status." }, { status: 400 });
    }
    const res = await updateBusinessLeadStatus(
      businessId,
      auth.user.id,
      leadId,
      nextStatus as "viewed" | "contacted" | "converted" | "archived"
    );
    return NextResponse.json(res, { status: res.status });
  }

  return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
}
