/**
 * EasyLife Paystack Payment Gateway Integration
 * 
 * STRICT COMPLIANCE:
 * - Kept DISABLED by default pending provider commercial arrangement and regulatory checks.
 * - Does not trust frontend payment confirmation.
 * - Enforces HMAC SHA512 webhook signature verification.
 * - Processes transactions idempotently to prevent double-crediting.
 * - Server-side reference generation and verified verification callbacks.
 */

import crypto from "crypto";
import {
  InitializePaymentInput,
  PaymentInitializationResult,
  VerifyPaymentResult,
  RecordRefundInput,
  PaymentTransactionRecord,
} from "./types";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { notifyBookingPaymentConfirmed } from "@/lib/notifications/dispatch";
import {
  assertRevenueStreamEnabled,
  creditProfessionalWalletTopUpToLedger,
  evaluateInFlightPaymentValidity,
  recordBookingPaymentToLedger,
  recordOnlineSplitBookingPaymentToLedger,
  recordRefundAndLedgerAdjustment,
  settleMonetisationPaymentOnSuccess,
  type ControlledRevenueStreamKey,
  type NonBookingRevenueStream,
} from "@/lib/finance";

export class PaystackPaymentService {
  private getSecretKey(): string | null {
    return process.env.PAYSTACK_SECRET_KEY?.trim() || null;
  }

  /**
   * Compliance Guard: Checks if online payment functionality is approved and enabled
   */
  isPaymentEnabled(): boolean {
    return process.env.PAYMENTS_ENABLED === "true";
  }

  /**
   * Generates a unique, cryptographically random transaction reference
   */
  generateReference(): string {
    const randomHex = crypto.randomBytes(6).toString("hex").toUpperCase();
    return `trx_easylife_${Date.now()}_${randomHex}`;
  }

  /**
   * Initiates payment on Paystack server-side
   */
  async initializePayment(
    input: InitializePaymentInput
  ): Promise<PaymentInitializationResult> {
    // 1. Enforce Disabled Status if not approved
    if (!this.isPaymentEnabled()) {
      return {
        success: false,
        code: "PAYMENTS_DISABLED_COMPLIANCE",
        is_disabled: true,
        message:
          "Online payment gateway is temporarily disabled pending commercial merchant agreement and regulatory compliance approval.",
      };
    }

    const secretKey = this.getSecretKey();
    if (!secretKey) {
      return {
        success: false,
        error: "Paystack secret key is not configured in environment.",
      };
    }

    // 1b. Enforce Super Admin Revenue Stream Control BEFORE generating any payment reference
    //     (Wallet top-ups settle professional commission obligations / wallet funding rather than a monetisation toggle)
    const rawStream = input.revenueStream || "booking_commission";
    const isWalletTopUp = rawStream === "wallet_top_up";
    let validityMs = 24 * 60 * 60 * 1000;

    if (!isWalletTopUp) {
      const revenueStream = rawStream as ControlledRevenueStreamKey;
      const streamCheck = await assertRevenueStreamEnabled(revenueStream);
      if (!streamCheck.allowed) {
        return {
          success: false,
          code: streamCheck.code,
          is_disabled: true,
          message: streamCheck.message,
        };
      }
      validityMs = Math.max(1, streamCheck.control.in_flight_validity_hours || 24) * 60 * 60 * 1000;
    }

    const reference = this.generateReference();
    const amountKobo = Math.round(input.amountNaira * 100);
    const expiresAt = new Date(Date.now() + validityMs).toISOString();
    const hasSplit =
      !isWalletTopUp &&
      Boolean(input.bookingId) &&
      Boolean(input.splitSubaccountCode && input.splitSubaccountCode.trim().length > 0);
    const splitCommissionKobo = hasSplit
      ? Math.max(0, Math.min(amountKobo, Math.round(input.splitTransactionChargeKobo || 0)))
      : 0;
    const splitProNetKobo = hasSplit ? Math.max(0, amountKobo - splitCommissionKobo) : 0;

    // 2. Persist initial pending transaction record in database
    try {
      await supabaseAdminFetch("/rest/v1/payment_transactions", {
        method: "POST",
        body: {
          reference,
          booking_id: input.bookingId || null,
          professional_id: input.professionalId || null,
          user_id: input.userId,
          amount_kobo: amountKobo,
          currency: "NGN",
          channel: "paystack",
          status: "pending",
          revenue_stream: rawStream,
          payment_mode: input.paymentMode || (isWalletTopUp ? "wallet_top_up" : "online_paystack"),
          split_applied: hasSplit,
          paystack_subaccount_code: hasSplit ? input.splitSubaccountCode!.trim() : null,
          split_platform_commission_kobo: splitCommissionKobo,
          split_pro_settlement_kobo: splitProNetKobo,
          expires_at: expiresAt,
          idempotency_key: `init_${reference}`,
          metadata: {
            ...(input.metadata || {}),
            split_applied: hasSplit,
            subaccount_code: hasSplit ? input.splitSubaccountCode!.trim() : null,
          },
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      });
    } catch (err: any) {
      return {
        success: false,
        error: `Failed to record payment transaction: ${err.message}`,
      };
    }

    // 3. Call Paystack Initialize Endpoint (with native Paystack Subaccount Split when enrolled)
    try {
      const paystackPayload: Record<string, unknown> = {
        email: input.userEmail,
        amount: amountKobo,
        reference,
        callback_url:
          input.callbackUrl ||
          `${process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/bookings/${input.bookingId}?payment_ref=${reference}`,
        metadata: {
          booking_id: input.bookingId,
          user_id: input.userId,
          revenue_stream: rawStream,
          split_applied: hasSplit,
          ...input.metadata,
        },
      };

      if (hasSplit && input.splitSubaccountCode) {
        paystackPayload.subaccount = input.splitSubaccountCode.trim();
        paystackPayload.transaction_charge = splitCommissionKobo;
        paystackPayload.bearer = input.splitBearer || "account";
      }

      const res = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(paystackPayload),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Paystack HTTP ${res.status}: ${errText}`);
      }

      const json = await res.json();
      if (!json.status || !json.data) {
        throw new Error(json.message || "Paystack initialization failed.");
      }

      return {
        success: true,
        reference,
        authorizationUrl: json.data.authorization_url,
        accessCode: json.data.access_code,
        amountKobo,
        currency: "NGN",
      };
    } catch (err: any) {
      // Mark transaction failed
      await this.updateTransactionStatus(reference, "failed", err.message);
      return {
        success: false,
        error: err.message,
      };
    }
  }

  /**
   * Server-side verified callback: verifies transaction status directly with Paystack,
   * validating exact amount (kobo), currency (NGN), and optional caller ownership.
   */
  async verifyTransaction(
    reference: string,
    ownership?: {
      userId?: string;
      bookingId?: string;
      professionalId?: string;
      revenueStream?: string;
    }
  ): Promise<VerifyPaymentResult> {
    if (!this.isPaymentEnabled()) {
      return {
        success: false,
        status: "failed",
        reference,
        amountKobo: 0,
        channel: "paystack",
        error: "Payments are disabled pending commercial compliance.",
      };
    }

    const secretKey = this.getSecretKey();
    if (!secretKey) {
      return {
        success: false,
        status: "failed",
        reference,
        amountKobo: 0,
        channel: "paystack",
        error: "Paystack secret key is missing.",
      };
    }

    try {
      // Check existing transaction & enforce ownership + in-flight validity rule
      const existingRes = await supabaseAdminFetch<PaymentTransactionRecord[]>(
        `/rest/v1/payment_transactions?select=*&reference=eq.${encodeURIComponent(reference)}&limit=1`
      );
      const existingTx = existingRes.ok ? existingRes.data?.[0] : undefined;
      if (!existingTx) {
        return {
          success: false,
          status: "failed",
          reference,
          amountKobo: 0,
          channel: "paystack",
          error: "Payment transaction reference was not found.",
        };
      }

      if (ownership) {
        if (ownership.userId && existingTx.user_id !== ownership.userId) {
          return {
            success: false,
            status: "failed",
            reference,
            amountKobo: 0,
            channel: "paystack",
            error: "Forbidden: This payment reference does not belong to your account.",
          };
        }
        if (ownership.bookingId && existingTx.booking_id !== ownership.bookingId) {
          return {
            success: false,
            status: "failed",
            reference,
            amountKobo: 0,
            channel: "paystack",
            error: "Forbidden: This payment reference does not match the requested booking.",
          };
        }
        if (ownership.professionalId && existingTx.professional_id !== ownership.professionalId) {
          return {
            success: false,
            status: "failed",
            reference,
            amountKobo: 0,
            channel: "paystack",
            error: "Forbidden: This payment reference does not belong to your professional wallet.",
          };
        }
        if (ownership.revenueStream && existingTx.revenue_stream !== ownership.revenueStream) {
          return {
            success: false,
            status: "failed",
            reference,
            amountKobo: 0,
            channel: "paystack",
            error: "Invalid payment reference type for this endpoint.",
          };
        }
      }

      const wasAlreadySuccessful = existingTx.status === "successful";

      if (!wasAlreadySuccessful && existingTx.revenue_stream !== "wallet_top_up") {
        const streamKey: ControlledRevenueStreamKey =
          (existingTx.revenue_stream as ControlledRevenueStreamKey) || "booking_commission";
        const validity = await evaluateInFlightPaymentValidity({
          streamKey,
          createdAt: existingTx.created_at,
          initiatedBeforeStreamDisable: existingTx.initiated_before_stream_disable,
          expiresAt: existingTx.expires_at,
        });
        if (!validity.allowed) {
          return {
            success: false,
            status: "failed",
            reference,
            amountKobo: 0,
            channel: "paystack",
            error: `Payment verification blocked (${validity.reason}).`,
          };
        }
      }

      const res = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: {
            Authorization: `Bearer ${secretKey}`,
          },
          cache: "no-store",
        }
      );

      if (!res.ok) {
        throw new Error(`Paystack verify HTTP ${res.status}`);
      }

      const json = await res.json();
      if (!json.status || !json.data) {
        throw new Error(json.message || "Failed to verify transaction.");
      }

      const data = json.data;
      const isSuccess = data.status === "success";
      const paidAmountKobo = Number(data.amount || 0);
      const paidCurrency = String(data.currency || "NGN").toUpperCase();

      // Strict server-side amount (kobo) & currency (NGN) integrity verification
      if (isSuccess && (paidAmountKobo !== Number(existingTx.amount_kobo) || paidCurrency !== "NGN")) {
        await supabaseAdminFetch(
          `/rest/v1/payment_transactions?reference=eq.${encodeURIComponent(reference)}`,
          {
            method: "PATCH",
            body: {
              reconciliation_status: "mismatch",
              gateway_response: `Amount/currency mismatch: Paystack ${paidCurrency} ${paidAmountKobo} vs expected NGN ${existingTx.amount_kobo}`,
              updated_at: new Date().toISOString(),
            },
          }
        );
        await supabaseAdminFetch("/rest/v1/audit_logs", {
          method: "POST",
          body: {
            actor_user_id: existingTx.user_id,
            action: "finance.paystack_amount_mismatch",
            entity_type: "payment_transaction",
            entity_id: existingTx.id,
            new_values: {
              reference,
              expected_kobo: existingTx.amount_kobo,
              paid_kobo: paidAmountKobo,
              paid_currency: paidCurrency,
            },
          },
        });
        return {
          success: false,
          status: "failed",
          reference,
          amountKobo: paidAmountKobo,
          channel: data.channel || "card",
          error: "Payment amount or currency did not match the authorized transaction total.",
        };
      }

      const rawGatewayStatus = String(data.status || "").toLowerCase();
      const status = isSuccess
        ? "successful"
        : rawGatewayStatus === "abandoned"
          ? "abandoned"
          : rawGatewayStatus === "reversed"
            ? "refunded"
            : rawGatewayStatus === "failed"
              ? "failed"
              : "pending";
      const gatewayFeeKobo = Number.isFinite(Number(data.fees)) ? Math.max(0, Math.round(Number(data.fees))) : 0;

      // Idempotently update database record
      await this.updateTransactionStatus(
        reference,
        status,
        data.gateway_response,
        data.paid_at,
        data.id?.toString(),
        gatewayFeeKobo
      );

      // Post verified booking/top-up/monetisation payment to unified financial ledger (idempotent)
      if (isSuccess) {
        await this.syncBookingPaymentToLedger(reference, gatewayFeeKobo);
        if (!wasAlreadySuccessful && existingTx.booking_id) {
          await notifyBookingPaymentConfirmed({
            reference,
            bookingId: existingTx.booking_id,
            amountKobo: existingTx.amount_kobo,
            payerUserId: existingTx.user_id,
          });
        }
      }

      return {
        success: isSuccess,
        status: status === "abandoned" || status === "refunded" ? "failed" : status,
        reference,
        amountKobo: paidAmountKobo,
        channel: data.channel || "card",
        paidAt: data.paid_at,
        gatewayResponse: data.gateway_response,
      };
    } catch (err: any) {
      return {
        success: false,
        status: "failed",
        reference,
        amountKobo: 0,
        channel: "paystack",
        error: err.message,
      };
    }
  }

  /**
   * Validates Paystack Webhook HMAC SHA512 Signature using timing-safe comparison
   */
  verifyWebhookSignature(rawBody: string, signature: string): boolean {
    const secretKey = this.getSecretKey();
    if (!secretKey || !signature) return false;
    try {
      const hash = crypto
        .createHmac("sha512", secretKey)
        .update(rawBody)
        .digest("hex");
      const hashBuffer = Buffer.from(hash, "utf8");
      const sigBuffer = Buffer.from(signature, "utf8");
      if (hashBuffer.length !== sigBuffer.length) return false;
      return crypto.timingSafeEqual(hashBuffer, sigBuffer);
    } catch {
      return false;
    }
  }

  /**
   * Idempotent Webhook Event Processor with amount/currency validation & audit trail in paystack_webhook_events
   */
  async processWebhookEvent(event: {
    event: string;
    data: {
      reference: string;
      amount: number;
      currency?: string;
      status: string;
      paid_at?: string;
      gateway_response?: string;
      id?: number;
      fees?: number;
    };
  }): Promise<{ processed: boolean; status: string; reason?: string }> {
    const { reference, status, paid_at, gateway_response, id } = event.data;
    const eventKey = `${event.event}:${reference || id || Date.now()}`;

    // Persist webhook event audit trail idempotently in paystack_webhook_events
    try {
      const existingEvt = await supabaseAdminFetch<Array<{ id: string }>>(
        `/rest/v1/paystack_webhook_events?event_key=eq.${encodeURIComponent(eventKey)}&select=id&limit=1`
      );
      if (!existingEvt.ok || !existingEvt.data?.length) {
        await supabaseAdminFetch("/rest/v1/paystack_webhook_events", {
          method: "POST",
          body: {
            event_key: eventKey,
            event_type: event.event,
            reference: reference || null,
            paystack_event_id: id !== undefined ? String(id) : null,
            signature_valid: true,
            processing_status: "received",
            payload: event as unknown as Record<string, unknown>,
          },
        });
      }
    } catch {
      // Non-blocking audit logging
    }

    const markEvt = async (processing_status: "processed" | "ignored" | "failed", error_message?: string) => {
      try {
        await supabaseAdminFetch(
          `/rest/v1/paystack_webhook_events?event_key=eq.${encodeURIComponent(eventKey)}`,
          {
            method: "PATCH",
            body: {
              processing_status,
              error_message: error_message || null,
              processed_at: new Date().toISOString(),
            },
          }
        );
      } catch {
        // Non-blocking
      }
    };

    // Check existing transaction
    const existingRes = await supabaseAdminFetch<PaymentTransactionRecord[]>(
      `/rest/v1/payment_transactions?select=*&reference=eq.${encodeURIComponent(reference)}`
    );

    const existing = existingRes.ok && existingRes.data?.[0];
    if (!existing) {
      await markEvt("ignored", "Transaction not found.");
      return { processed: false, status: "ignored", reason: "Transaction not found." };
    }

    // Idempotency: Ignore if already marked successful
    if (existing.status === "successful") {
      await markEvt("processed");
      return { processed: true, status: "already_processed" };
    }

    if (event.event === "charge.success" && status === "success") {
      const paidAmountKobo = Number(event.data.amount || 0);
      const paidCurrency = String(event.data.currency || "NGN").toUpperCase();
      if (paidAmountKobo !== Number(existing.amount_kobo) || paidCurrency !== "NGN") {
        await supabaseAdminFetch(
          `/rest/v1/payment_transactions?reference=eq.${encodeURIComponent(reference)}`,
          {
            method: "PATCH",
            body: {
              reconciliation_status: "mismatch",
              gateway_response: `Webhook mismatch: ${paidCurrency} ${paidAmountKobo} vs expected NGN ${existing.amount_kobo}`,
              updated_at: new Date().toISOString(),
            },
          }
        );
        await markEvt("failed", "Amount or currency mismatch");
        return {
          processed: false,
          status: "rejected_amount_mismatch",
          reason: "Paid amount or currency did not match expected transaction total.",
        };
      }

      // Enforce in-flight validity rule for monetisation streams (wallet_top_up is pro wallet funding)
      if (existing.revenue_stream !== "wallet_top_up") {
        const streamKey: ControlledRevenueStreamKey =
          (existing.revenue_stream as ControlledRevenueStreamKey) || "booking_commission";
        const validity = await evaluateInFlightPaymentValidity({
          streamKey,
          createdAt: existing.created_at,
          initiatedBeforeStreamDisable: existing.initiated_before_stream_disable,
          expiresAt: existing.expires_at,
        });
        if (!validity.allowed) {
          await markEvt("ignored", validity.reason);
          return {
            processed: false,
            status: "rejected_stream_disabled",
            reason: validity.reason,
          };
        }
      }

      const gatewayFeeKobo = Number.isFinite(Number(event.data.fees))
        ? Math.max(0, Math.round(Number(event.data.fees)))
        : 0;
      await this.updateTransactionStatus(
        reference,
        "successful",
        gateway_response || "Approved",
        paid_at || new Date().toISOString(),
        id?.toString(),
        gatewayFeeKobo
      );
      if (existing.revenue_stream === "wallet_top_up") {
        await creditProfessionalWalletTopUpToLedger({
          paymentTransactionId: existing.id,
          gatewayFeeKobo,
          actorUserId: existing.user_id,
        });
      } else if (existing.booking_id && existing.split_applied && existing.paystack_subaccount_code) {
        await recordOnlineSplitBookingPaymentToLedger({
          paymentTransactionId: existing.id,
          subaccountCode: existing.paystack_subaccount_code,
          gatewayFeeKobo,
          actorUserId: existing.user_id,
        });
      } else if (existing.booking_id) {
        await recordBookingPaymentToLedger({
          paymentTransactionId: existing.id,
          gatewayFeeKobo,
          actorUserId: existing.user_id,
        });
      } else if (existing.revenue_stream && existing.revenue_stream !== "booking_commission") {
        await settleMonetisationPaymentOnSuccess({
          paymentTransactionId: existing.id,
          reference,
          revenueStream: existing.revenue_stream as NonBookingRevenueStream,
          userId: existing.user_id,
          amountKobo: existing.amount_kobo,
          gatewayFeeKobo,
          metadata: existing.metadata || {},
        });
      }
      await notifyBookingPaymentConfirmed({
        reference,
        bookingId: existing.booking_id,
        amountKobo: existing.amount_kobo || event.data.amount || 0,
        payerUserId: existing.user_id,
      });
      await markEvt("processed");
      return { processed: true, status: "marked_successful" };
    }

    if (event.event === "charge.failed") {
      await this.updateTransactionStatus(
        reference,
        "failed",
        gateway_response || "Payment failed",
        undefined,
        id?.toString()
      );
      await markEvt("processed");
      return { processed: true, status: "marked_failed" };
    }

    await markEvt("ignored", `Unhandled event ${event.event}`);
    return { processed: true, status: "unhandled_event" };
  }

  /**
   * Records a payment refund through the unified financial ledger (reverses commission & pro liability)
   */
  async recordRefund(input: RecordRefundInput): Promise<boolean> {
    const refundKobo = Math.round(input.refundAmountNaira * 100);
    const txRes = await supabaseAdminFetch<PaymentTransactionRecord[]>(
      `/rest/v1/payment_transactions?select=*&reference=eq.${encodeURIComponent(input.reference)}&limit=1`
    );
    const tx = txRes.ok && txRes.data?.[0];
    if (!tx) return false;

    const adj = await recordRefundAndLedgerAdjustment({
      paymentTransactionId: tx.id,
      userId: tx.user_id,
      bookingId: tx.booking_id || null,
      amountKobo: refundKobo,
      reason: input.reason,
      idempotencyKey: `paystack_refund:${tx.id}:${refundKobo}`,
    });

    return adj.ok;
  }

  private async syncBookingPaymentToLedger(reference: string, gatewayFeeKobo: number) {
    const txRes = await supabaseAdminFetch<PaymentTransactionRecord[]>(
      `/rest/v1/payment_transactions?select=id,reference,booking_id,user_id,amount_kobo,revenue_stream,split_applied,paystack_subaccount_code,metadata,status&reference=eq.${encodeURIComponent(reference)}&limit=1`
    );
    const tx = txRes.ok && txRes.data?.[0];
    if (!tx || tx.status !== "successful") return;

    if (tx.revenue_stream === "wallet_top_up") {
      await creditProfessionalWalletTopUpToLedger({
        paymentTransactionId: tx.id,
        gatewayFeeKobo,
        actorUserId: tx.user_id,
      });
    } else if (tx.booking_id && tx.split_applied && tx.paystack_subaccount_code) {
      await recordOnlineSplitBookingPaymentToLedger({
        paymentTransactionId: tx.id,
        subaccountCode: tx.paystack_subaccount_code,
        gatewayFeeKobo,
        actorUserId: tx.user_id,
      });
    } else if (tx.booking_id) {
      await recordBookingPaymentToLedger({
        paymentTransactionId: tx.id,
        gatewayFeeKobo,
        actorUserId: tx.user_id,
      });
    } else if (tx.revenue_stream && tx.revenue_stream !== "booking_commission") {
      await settleMonetisationPaymentOnSuccess({
        paymentTransactionId: tx.id,
        reference: tx.reference,
        revenueStream: tx.revenue_stream as NonBookingRevenueStream,
        userId: tx.user_id,
        amountKobo: tx.amount_kobo,
        gatewayFeeKobo,
        metadata: tx.metadata || {},
      });
    }
  }

  /**
   * Updates transaction status in database
   */
  private async updateTransactionStatus(
    reference: string,
    status: string,
    gatewayResponse?: string,
    paidAt?: string,
    paystackRef?: string,
    gatewayFeeKobo?: number
  ) {
    const body: Record<string, unknown> = {
      status,
      gateway_response: gatewayResponse || null,
      paid_at: paidAt || null,
      paystack_reference: paystackRef || null,
      updated_at: new Date().toISOString(),
    };
    if (typeof gatewayFeeKobo === "number" && gatewayFeeKobo >= 0) {
      body.gateway_fee_kobo = gatewayFeeKobo;
    }

    await supabaseAdminFetch(
      `/rest/v1/payment_transactions?reference=eq.${encodeURIComponent(reference)}`,
      {
        method: "PATCH",
        body,
      }
    );
  }

  /**
   * Fetch Transaction History for a user
   */
  async getUserTransactions(userId: string): Promise<PaymentTransactionRecord[]> {
    const res = await supabaseAdminFetch<PaymentTransactionRecord[]>(
      `/rest/v1/payment_transactions?select=*&user_id=eq.${encodeURIComponent(
        userId
      )}&order=created_at.desc&limit=50`
    );

    return res.ok && Array.isArray(res.data) ? res.data : [];
  }
}

export const paystackService = new PaystackPaymentService();
