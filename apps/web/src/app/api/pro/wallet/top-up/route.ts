import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { paystackService } from "@/lib/payments/paystack-service";
import { getProfessionalHybridCommissionData } from "@/lib/finance";

const MIN_TOPUP_NAIRA = 500;
const MAX_TOPUP_NAIRA = 5_000_000;

async function resolveProForUser(userId: string) {
  const res = await supabaseAdminFetch<Array<{ id: string; user_id: string; business_name: string }>>(
    `/rest/v1/professional_profiles?select=id,user_id,business_name&user_id=eq.${encodeURIComponent(userId)}&deleted_at=is.null&limit=1`
  );
  return res.ok ? res.data?.[0] || null : null;
}

export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const pro = await resolveProForUser(auth.user.id);
  if (!pro) {
    return NextResponse.json({ error: "Active professional profile required." }, { status: 403 });
  }

  const data = await getProfessionalHybridCommissionData(pro.id);
  return NextResponse.json({ ok: true, ...data }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const pro = await resolveProForUser(auth.user.id);
  if (!pro) {
    return NextResponse.json({ error: "Active professional profile required." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const action = String(body.action || "initiate");

  if (action === "verify") {
    const reference = String(body.reference || "").trim();
    if (!reference) {
      return NextResponse.json({ error: "Top-up payment reference is required." }, { status: 400 });
    }
    const verified = await paystackService.verifyTransaction(reference, {
      userId: auth.user.id,
      professionalId: pro.id,
      revenueStream: "wallet_top_up",
    });
    const statusCode = verified.success
      ? 200
      : verified.error?.startsWith("Forbidden:")
        ? 403
        : 400;
    return NextResponse.json(
      { ok: verified.success, ...verified },
      { status: statusCode }
    );
  }

  const amountNaira = Number(body.amountNaira);
  if (!Number.isFinite(amountNaira) || amountNaira < MIN_TOPUP_NAIRA || amountNaira > MAX_TOPUP_NAIRA) {
    return NextResponse.json(
      {
        error: `Wallet top-up amount must be between ₦${MIN_TOPUP_NAIRA.toLocaleString()} and ₦${MAX_TOPUP_NAIRA.toLocaleString()}.`,
      },
      { status: 400 }
    );
  }

  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    `${req.nextUrl.protocol}//${req.nextUrl.host}`;

  const init = await paystackService.initializePayment({
    professionalId: pro.id,
    userId: auth.user.id,
    userEmail: auth.user.email || "pro@easylife.ng",
    amountNaira,
    revenueStream: "wallet_top_up",
    paymentMode: "wallet_top_up",
    callbackUrl: `${appUrl}/pro/earnings?topup_ref=verify`,
    metadata: {
      payment_purpose: "professional_wallet_top_up",
      professional_id: pro.id,
      business_name: pro.business_name,
    },
  });

  if (!init.success) {
    return NextResponse.json(
      {
        ok: false,
        code: init.code,
        is_disabled: init.is_disabled,
        error: init.message || init.error || "Failed to initialize wallet top-up.",
      },
      { status: init.is_disabled ? 403 : 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    reference: init.reference,
    authorizationUrl: init.authorizationUrl,
    amountKobo: init.amountKobo,
  });
}
