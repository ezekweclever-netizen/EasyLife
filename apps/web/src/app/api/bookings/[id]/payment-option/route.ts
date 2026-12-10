import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { paystackService } from "@/lib/payments/paystack-service";
import {
  prepareOnlineBookingSplitContext,
  selectBookingPaymentMode,
  type DirectPaymentMethod,
} from "@/lib/finance";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { id: bookingId } = await context.params;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const action = String(body.action || "select_mode");

  if (action === "select_mode") {
    const paymentMode = String(body.paymentMode || "");
    if (paymentMode !== "online_paystack" && paymentMode !== "direct_payment") {
      return NextResponse.json(
        { error: "paymentMode must be 'online_paystack' or 'direct_payment'." },
        { status: 400 }
      );
    }

    const res = await selectBookingPaymentMode({
      bookingId,
      customerUserId: auth.user.id,
      paymentMode,
      directPaymentMethod: (body.directPaymentMethod as DirectPaymentMethod) || null,
      notes: typeof body.notes === "string" ? body.notes : null,
    });

    return NextResponse.json(res, { status: res.status });
  }

  if (action === "initiate_online") {
    const prep = await prepareOnlineBookingSplitContext({
      bookingId,
      customerUserId: auth.user.id,
    });
    if (!prep.ok || !prep.booking || !prep.amountKobo) {
      return NextResponse.json({ ok: false, error: prep.error }, { status: prep.status });
    }

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL?.trim() ||
      `${req.nextUrl.protocol}//${req.nextUrl.host}`;

    const init = await paystackService.initializePayment({
      bookingId: prep.booking.id,
      professionalId: prep.booking.professional_id || undefined,
      userId: auth.user.id,
      userEmail: auth.user.email || "customer@easylife.ng",
      amountNaira: prep.amountKobo / 100,
      revenueStream: "booking_commission",
      paymentMode: "online_paystack",
      splitSubaccountCode: prep.subaccountCode,
      splitTransactionChargeKobo: prep.commissionKobo,
      splitBearer: "account",
      callbackUrl: `${appUrl}/bookings/${prep.booking.id}?payment_ref=verify`,
      metadata: {
        booking_reference: prep.booking.reference_code,
        payment_mode: "online_paystack",
        commission_kobo: prep.commissionKobo,
        professional_net_kobo: prep.professionalNetKobo,
      },
    });

    if (!init.success) {
      return NextResponse.json(
        {
          ok: false,
          code: init.code,
          is_disabled: init.is_disabled,
          error: init.message || init.error || "Unable to start online payment.",
        },
        { status: init.is_disabled ? 403 : 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      reference: init.reference,
      authorizationUrl: init.authorizationUrl,
      amountKobo: init.amountKobo,
      commissionKobo: prep.commissionKobo,
      professionalNetKobo: prep.professionalNetKobo,
      splitApplied: Boolean(prep.subaccountCode),
    });
  }

  if (action === "verify_online") {
    const reference = String(body.reference || "").trim();
    if (!reference) {
      return NextResponse.json({ ok: false, error: "Payment reference is required." }, { status: 400 });
    }

    const verified = await paystackService.verifyTransaction(reference, {
      userId: auth.user.id,
      bookingId,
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

  return NextResponse.json({ error: "Unsupported payment action." }, { status: 400 });
}
