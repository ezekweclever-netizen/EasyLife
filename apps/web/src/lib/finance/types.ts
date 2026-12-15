/**
 * EasyLife Unified Financial Architecture — Shared Types (Stage 2)
 *
 * Powers BOTH Revenue & Monetisation Management and Professional Wallet
 * through one central ledger, one commission engine, and one transaction system.
 * Corporate Contract Revenue Management is explicitly excluded.
 */

export type CurrencyCode = "NGN";

export type BookingPaymentMode = "unselected" | "online_paystack" | "direct_payment";

export type DirectPaymentMethod = "cash" | "bank_transfer" | "pos" | "other";

export type CommissionCollectionStatus =
  | "none"
  | "paystack_split"
  | "collected"
  | "partially_collected"
  | "outstanding"
  | "waived"
  | "reversed";

export type FinancialRevenueStream =
  | "booking_commission"
  | "direct_payment_commission"
  | "professional_subscription"
  | "business_subscription"
  | "employer_subscription"
  | "verification_payment"
  | "featured_listing"
  | "advertising"
  | "lead_generation"
  | "job_posting"
  | "premium_tools"
  | "marketplace_rental_commission"
  | "wallet_top_up"
  | "operating_expense"
  | "payout"
  | "adjustment";

export type NonBookingRevenueStream =
  | "professional_subscription"
  | "business_subscription"
  | "employer_subscription"
  | "verification_payment"
  | "featured_listing"
  | "advertising"
  | "lead_generation"
  | "job_posting"
  | "premium_tools"
  | "marketplace_rental_commission";

export type LedgerAccountBucket =
  | "platform_cash_clearing"
  | "platform_booking_gmv"
  | "platform_direct_booking_gmv"
  | "platform_commission_revenue"
  | "platform_subscription_revenue"
  | "platform_verification_revenue"
  | "platform_featured_listing_revenue"
  | "platform_advertising_revenue"
  | "platform_lead_revenue"
  | "platform_job_revenue"
  | "platform_tools_revenue"
  | "platform_rental_commission_revenue"
  | "platform_gateway_fee"
  | "platform_refund_contra"
  | "platform_commission_reversal"
  | "platform_operating_expense"
  | "pro_pending_liability"
  | "pro_available_liability"
  | "pro_withdrawal_reserve"
  | "pro_payout_disbursed"
  | "pro_commission_obligation"
  | "pro_wallet_top_up"
  | "pro_split_settled"
  | "platform_adjustment";

export type LedgerEntryType =
  | "customer_payment"
  | "booking_gmv_recorded"
  | "direct_booking_gmv_recorded"
  | "commission_earned"
  | "commission_obligation_created"
  | "commission_deducted_from_wallet"
  | "commission_recovered_from_earning"
  | "commission_recovered_from_top_up"
  | "commission_obligation_waived"
  | "commission_obligation_reversed"
  | "pro_earnings_pending"
  | "pro_earnings_released"
  | "online_split_pro_settled"
  | "wallet_top_up_credited"
  | "subscription_revenue"
  | "verification_revenue"
  | "featured_listing_revenue"
  | "advertising_revenue"
  | "lead_generation_revenue"
  | "job_posting_revenue"
  | "premium_tool_revenue"
  | "rental_commission_revenue"
  | "gateway_fee"
  | "withdrawal_reserved"
  | "withdrawal_completed"
  | "withdrawal_failed_reversal"
  | "withdrawal_reversed"
  | "refund_issued"
  | "commission_reversed"
  | "pro_earnings_clawback"
  | "operating_expense"
  | "admin_adjustment";

export type LedgerDirection = "debit" | "credit";

export type LedgerEntryStatus = "pending" | "posted" | "reversed" | "voided";

export interface FinancialLedgerEntry {
  id: string;
  entry_code: string;
  transaction_reference: string;
  payment_transaction_id: string | null;
  payment_reference: string | null;
  booking_id: string | null;
  wallet_id: string | null;
  withdrawal_id: string | null;
  user_id: string | null;
  professional_id: string | null;
  source_entity_type: string;
  source_entity_id: string | null;
  account_bucket: LedgerAccountBucket;
  revenue_stream: FinancialRevenueStream | null;
  entry_type: LedgerEntryType;
  direction: LedgerDirection;
  amount_kobo: number;
  currency_code: CurrencyCode;
  status: LedgerEntryStatus;
  source_event: string;
  description: string;
  related_entry_id: string | null;
  reversal_reference: string | null;
  idempotency_key: string;
  actor_user_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ProfessionalWalletRecord {
  id: string;
  professional_id: string;
  user_id: string;
  currency_code: CurrencyCode;
  pending_balance_kobo: number;
  available_balance_kobo: number;
  reserved_withdrawal_kobo: number;
  total_earned_kobo: number;
  total_commission_kobo: number;
  total_withdrawn_kobo: number;
  outstanding_commission_kobo?: number;
  total_commission_deducted_kobo?: number;
  total_top_ups_kobo?: number;
  total_direct_gmv_kobo?: number;
  total_online_earned_kobo?: number;
  total_split_settled_kobo?: number;
  status: "active" | "frozen" | "suspended";
  frozen_reason: string | null;
  last_reconciled_at: string | null;
  reconciliation_discrepancy_kobo: number;
  created_at: string;
  updated_at: string;
}

export interface CommissionCalculationInput {
  grossAmountKobo: number;
  professionalId?: string | null;
  serviceId?: string | null;
  categoryId?: string | null;
  city?: string | null;
}

export interface CommissionCalculationResult {
  commissionSettingId: string | null;
  commissionBps: number;
  flatFeeKobo: number;
  commissionKobo: number;
  professionalNetKobo: number;
  grossAmountKobo: number;
  ruleSource: string;
}

export interface PlatformFinancialSummary {
  currency_code: CurrencyCode;
  cash_collected_kobo: number;
  online_booking_gmv_kobo?: number;
  direct_booking_gmv_kobo?: number;
  booking_gmv_kobo: number;
  booking_commission_revenue_kobo: number;
  outstanding_commission_obligations_kobo?: number;
  wallet_top_ups_kobo?: number;
  pro_split_settled_kobo?: number;
  subscription_revenue_kobo: number;
  business_subscription_revenue_kobo?: number;
  professional_subscription_revenue_kobo?: number;
  employer_subscription_revenue_kobo?: number;
  verification_revenue_kobo: number;
  featured_listing_revenue_kobo?: number;
  advertising_revenue_kobo: number;
  lead_generation_revenue_kobo?: number;
  job_posting_revenue_kobo: number;
  premium_tools_revenue_kobo: number;
  marketplace_rental_commission_revenue_kobo?: number;
  gross_platform_revenue_kobo: number;
  refunds_and_reversals_kobo: number;
  net_platform_revenue_kobo: number;
  gateway_fees_kobo: number;
  operating_expenses_kobo: number;
  operating_profit_kobo: number;
  pro_pending_liability_kobo: number;
  pro_available_liability_kobo: number;
  pro_withdrawal_reserve_kobo: number;
  total_pro_wallet_liability_kobo: number;
  total_pro_payouts_disbursed_kobo: number;
}

export interface WalletReconciliationResult {
  ok: boolean;
  reconciliation_id: string;
  wallet_id: string;
  status: "matched" | "discrepancy";
  discrepancy_kobo: number;
  ledger: {
    pending_kobo: number;
    available_kobo: number;
    reserved_kobo: number;
    disbursed_kobo: number;
  };
  wallet: {
    pending_kobo: number;
    available_kobo: number;
    reserved_kobo: number;
    withdrawn_kobo: number;
  };
}
