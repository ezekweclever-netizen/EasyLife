import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { verifyVerificationPayment } from "@/lib/verification/verification-service";

async function handleVerify(reference: string | null) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json(
      { ok: false, code: "UNAUTHENTICATED", error: "Authentication required." },
      { status: 401 }
    );
  }

  if (!reference || !reference.trim()) {
    return NextResponse.json(
      { ok: false, code: "MISSING_REFERENCE", error: "Transaction reference is required." },
      { status: 400 }
    );
  }

  const adminCheck = await verifyAdminSession();
  const result = await verifyVerificationPayment({
    reference: reference.trim(),
    requestingUserId: auth.user.id,
    isAdmin: adminCheck.ok,
    source: "verify",
  });

  if (!result.ok) {
    const status =
      result.code === "FORBIDDEN_OWNERSHIP"
        ? 403
        : result.code === "PAYMENT_NOT_FOUND"
        ? 404
        : 400;
    return NextResponse.json(result, { status });
  }

  return NextResponse.json(result, { status: 200 });
}

export async function GET(req: NextRequest) {
  const reference = req.nextUrl.searchParams.get("reference");
  return handleVerify(reference);
}

export async function POST(req: NextRequest) {
  let reference: string | null = null;
  try {
    const body = (await req.json()) as { reference?: string };
    reference = typeof body?.reference === "string" ? body.reference : null;
  } catch {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", error: "Invalid JSON payload." },
      { status: 400 }
    );
  }
  return handleVerify(reference);
}
