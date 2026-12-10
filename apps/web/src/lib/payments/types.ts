/**
 * EasyLife Paystack Payment Integration Types
 */

import type { ControlledRevenueStreamKey } from "@/lib/finance/revenue-stream-controls";

export interface InitializePaymentInput {
  bookingId?: string;
  professionalId?: string;
  userId: string;
  userEmail: string;
  amountNaira: number;
  revenueStream?: ControlledRevenueStreamKey | "wallet_top_up";
  paymentMode?: "online_paystack" | "wallet_top_up";
  splitSubaccountCode?: string | null;
  splitTransactionChargeKobo?: number | null;
  splitBearer?: "account" | "subaccount";
  metadata?: Record<string, any>;
  callbackUrl?: string;
}

export interface PaymentInitializationResult {
  success: boolean;
  reference?: string;
  authorizationUrl?: string;
  accessCode?: string;
  amountKobo?: number;
  currency?: "NGN";
  code?: string;
  is_disabled?: boolean;
  message?: string;
  error?: string;
}

export interface VerifyPaymentResult {
  success: boolean;
  status: "successful" | "failed" | "pending" | "abandoned";
  reference: string;
  amountKobo: number;
  channel: string;
  paidAt?: string;
  gatewayResponse?: string;
  error?: string;
}

export interface RecordRefundInput {
  reference: string;
  refundAmountNaira: number;
  reason: string;
}

export interface PaymentTransactionRecord {
  id: string;
  reference: string;
  booking_id: string | null;
  user_id: string;
  amount_kobo: number;
  currency: string;
  channel: string;
  status: "pending" | "processing" | "successful" | "failed" | "refunded" | "partially_refunded" | "abandoned";
  revenue_stream?: ControlledRevenueStreamKey | "wallet_top_up";
  payment_mode?: "online_paystack" | "wallet_top_up" | "direct_payment";
  professional_id?: string | null;
  split_applied?: boolean;
  paystack_subaccount_code?: string | null;
  split_platform_commission_kobo?: number;
  split_pro_settlement_kobo?: number;
  initiated_before_stream_disable?: boolean;
  expires_at?: string | null;
  paystack_reference: string | null;
  gateway_response: string | null;
  paid_at: string | null;
  refunded_at: string | null;
  refund_amount_kobo: number;
  refund_reason: string | null;
  metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
}
