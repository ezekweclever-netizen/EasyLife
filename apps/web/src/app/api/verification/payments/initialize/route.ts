import { NextRequest, NextResponse } from "next/server";
import { requirePrimaryRole } from "@/lib/auth/role-guard";
import { initializeVerificationPayment } from "@/lib/verification/verification-service";

export async function POST(req: NextRequest) {
  const guard = await requirePrimaryRole(["professional", "business", "employer"]);
  if (!guard.ok) {
    const status = guard.reason === "unauthenticated" ? 401 : 403;
    return NextResponse.json(
      { ok: false, code: guard.reason.toUpperCase(), error: guard.message },
      { status }
    );
  }

  let body: { isRenewal?: boolean; applicationNotes?: string; callbackUrl?: string } = {};
  try {
    const text = await req.text();
    if (text.trim()) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json(
      { ok: false, code: "INVALID_JSON", error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const userEmail = guard.user.email || guard.profile.email;
  if (!userEmail) {
    return NextResponse.json(
      { ok: false, code: "MISSING_EMAIL", error: "An email address is required for Paystack checkout." },
      { status: 400 }
    );
  }

  // Only allow safe same-origin callback URLs
  let safeCallbackUrl: string | undefined;
  if (typeof body.callbackUrl === "string" && body.callbackUrl.trim()) {
    try {
      const parsed = new URL(body.callbackUrl.trim());
      if (parsed.origin === req.nextUrl.origin) {
        safeCallbackUrl = parsed.toString();
      }
    } catch {
      // Ignore invalid callback URL and fall back to server default
    }
  }

  const result = await initializeVerificationPayment({
    userId: guard.user.id,
    userEmail,
    isRenewal: Boolean(body.isRenewal),
    applicationNotes: typeof body.applicationNotes === "string" ? body.applicationNotes : undefined,
    callbackUrl: safeCallbackUrl,
  });

  if (!result.ok) {
    const status =
      result.code === "ROLE_NOT_ELIGIBLE" || result.code === "ACCOUNT_INACTIVE"
        ? 403
        : result.code === "APPLICATION_ALREADY_UNDER_REVIEW" ||
          result.code === "ALREADY_VERIFIED" ||
          result.code === "VERIFICATION_DISABLED"
        ? 409
        : 400;
    return NextResponse.json(result, { status });
  }

  return NextResponse.json(result, { status: 200 });
}
