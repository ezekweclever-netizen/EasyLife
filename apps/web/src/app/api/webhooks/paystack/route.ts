import { NextRequest, NextResponse } from "next/server";
import { paystackService } from "@/lib/payments/paystack-service";
import {
  isVerificationReference,
  processVerificationWebhookEvent,
} from "@/lib/verification/verification-service";
import { processPaystackTransferOrRefundWebhook } from "@/lib/finance";

/**
 * Paystack Webhook Handler
 *
 * Strict requirements:
 * 1. Validates HMAC SHA512 signature in 'x-paystack-signature' against raw request body
 * 2. Routes paid verification events (`EL-VER-*` or `metadata.payment_purpose === 'paid_verification'`)
 *    idempotently via processVerificationWebhookEvent (moves to under_review ONLY — never auto-approves!)
 * 3. Routes standard booking payment events idempotently via PaystackPaymentService
 * 4. Never trusts unverified or frontend payment confirmations
 * 5. Responds with 200 OK to acknowledge receipt
 */
export async function POST(req: NextRequest) {
  try {
    const signature = req.headers.get("x-paystack-signature");
    if (!signature) {
      return NextResponse.json(
        { error: "Missing x-paystack-signature header." },
        { status: 401 }
      );
    }

    const rawBody = await req.text();
    const isValid = paystackService.verifyWebhookSignature(rawBody, signature);

    if (!isValid) {
      console.warn("[Paystack Webhook] Invalid webhook signature detected.");
      return NextResponse.json(
        { error: "Invalid webhook signature." },
        { status: 400 }
      );
    }

    let payload: any;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    const eventName: string = String(payload?.event || "");
    const reference: string | undefined = payload?.data?.reference;
    const purpose: string | undefined = payload?.data?.metadata?.payment_purpose;

    // Route Paystack Transfer (transfer.success / transfer.failed / transfer.reversed) & Refund webhooks idempotently
    if (eventName.startsWith("transfer.") || eventName.startsWith("refund.")) {
      const result = await processPaystackTransferOrRefundWebhook(payload);
      return NextResponse.json(
        {
          received: true,
          domain: eventName.startsWith("transfer.") ? "professional_payout" : "refund",
          event: eventName,
          reference,
          status: result.status,
          idempotent: Boolean(result.idempotent),
        },
        { status: 200 }
      );
    }

    if (isVerificationReference(reference) || purpose === "paid_verification") {
      const result = await processVerificationWebhookEvent(payload);
      return NextResponse.json(
        {
          received: true,
          domain: "paid_verification",
          event: payload.event,
          reference,
          status: result.status,
          idempotent: Boolean(result.idempotent),
        },
        { status: 200 }
      );
    }

    // Standard booking payment event processing
    const result = await paystackService.processWebhookEvent(payload);

    return NextResponse.json(
      {
        received: true,
        domain: "booking_payment",
        event: payload.event,
        reference,
        status: result.status,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("[Paystack Webhook] Handler error:", err);
    return NextResponse.json(
      { error: "Internal server error processing webhook." },
      { status: 500 }
    );
  }
}
