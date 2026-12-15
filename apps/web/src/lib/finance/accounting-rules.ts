/**
 * EasyLife Authoritative Accounting Rules & Revenue Classification (Stage 2)
 *
 * Guarantees strict separation of:
 * - Cash collected (platform_cash_clearing)
 * - Booking GMV (platform_booking_gmv — memo only, NEVER platform revenue)
 * - Recognised Platform Revenue (commission + subscriptions + verification + ads + jobs + premium tools)
 * - Professional Liabilities (pending + available + withdrawal reserve)
 * - Provider Payouts Disbursed (liability settlement, NEVER double-counted as an operating expense)
 * - Payment Processing Fees (recorded once from verified Paystack data)
 * - Refunds & Commission Reversals (contra-revenue without double-counting full GMV)
 * - Operating Expenses & Operating Profit
 */

import type {
  LedgerAccountBucket,
  LedgerEntryType,
  NonBookingRevenueStream,
  PlatformFinancialSummary,
} from "./types";

export const ACCOUNTING_FORMULAS = {
  bookingGmv: "SUM(platform_booking_gmv credits - debits)",
  bookingCommissionRevenue: "SUM(platform_commission_revenue credits - debits)",
  grossPlatformRevenue:
    "bookingCommissionRevenue + subscriptionRevenue + verificationRevenue + advertisingRevenue + jobPostingRevenue + premiumToolsRevenue",
  netPlatformRevenue:
    "grossPlatformRevenue - platformRefundContra - platformCommissionReversals",
  professionalEarnings: "eligibleBookingGrossAmount - applicableEasyLifeCommission",
  professionalWalletLiability:
    "proPendingLiability + proAvailableLiability + proWithdrawalReserve",
  availableWalletBalance: "SUM(pro_available_liability credits - debits)",
  pendingWalletBalance: "SUM(pro_pending_liability credits - debits)",
  totalWithdrawn: "SUM(pro_payout_disbursed credits - debits)",
  operatingExpenses: "SUM(platform_operating_expense debits)",
  operatingProfit: "netPlatformRevenue - gatewayFees - operatingExpenses",
} as const;

export const REVENUE_STREAM_LEDGER_CLASSIFICATION: Record<
  NonBookingRevenueStream,
  { accountBucket: LedgerAccountBucket; entryType: LedgerEntryType; label: string }
> = {
  professional_subscription: {
    accountBucket: "platform_subscription_revenue",
    entryType: "subscription_revenue",
    label: "Professional Subscription",
  },
  business_subscription: {
    accountBucket: "platform_subscription_revenue",
    entryType: "subscription_revenue",
    label: "Business Subscription",
  },
  employer_subscription: {
    accountBucket: "platform_subscription_revenue",
    entryType: "subscription_revenue",
    label: "Employer Subscription",
  },
  verification_payment: {
    accountBucket: "platform_verification_revenue",
    entryType: "verification_revenue",
    label: "Verification Badge Payment",
  },
  featured_listing: {
    accountBucket: "platform_featured_listing_revenue",
    entryType: "featured_listing_revenue",
    label: "Featured Listing & Sponsored Placement",
  },
  advertising: {
    accountBucket: "platform_advertising_revenue",
    entryType: "advertising_revenue",
    label: "Advertising & Promotional Banner",
  },
  lead_generation: {
    accountBucket: "platform_lead_revenue",
    entryType: "lead_generation_revenue",
    label: "Qualified Business Lead Generation",
  },
  job_posting: {
    accountBucket: "platform_job_revenue",
    entryType: "job_posting_revenue",
    label: "Job Posting & Recruitment Payment",
  },
  premium_tools: {
    accountBucket: "platform_tools_revenue",
    entryType: "premium_tool_revenue",
    label: "Premium Tool & Digital Product",
  },
  marketplace_rental_commission: {
    accountBucket: "platform_rental_commission_revenue",
    entryType: "rental_commission_revenue",
    label: "Property & Equipment Rental / Marketplace Commission",
  },
};

export function validatePositiveKobo(amountKobo: number, fieldName = "amountKobo"): number {
  if (!Number.isFinite(amountKobo) || !Number.isInteger(amountKobo) || amountKobo <= 0) {
    throw new Error(`${fieldName} must be a positive integer in kobo.`);
  }
  return amountKobo;
}

export function validateNonNegativeKobo(amountKobo: number, fieldName = "amountKobo"): number {
  if (!Number.isFinite(amountKobo) || !Number.isInteger(amountKobo) || amountKobo < 0) {
    throw new Error(`${fieldName} must be a non-negative integer in kobo.`);
  }
  return amountKobo;
}

export function computeSummaryChecks(summary: PlatformFinancialSummary) {
  const expectedGross =
    summary.booking_commission_revenue_kobo +
    summary.subscription_revenue_kobo +
    summary.verification_revenue_kobo +
    (summary.featured_listing_revenue_kobo || 0) +
    summary.advertising_revenue_kobo +
    (summary.lead_generation_revenue_kobo || 0) +
    summary.job_posting_revenue_kobo +
    summary.premium_tools_revenue_kobo +
    (summary.marketplace_rental_commission_revenue_kobo || 0);

  const expectedNet = expectedGross - summary.refunds_and_reversals_kobo;
  const expectedOperatingProfit =
    expectedNet - summary.gateway_fees_kobo - summary.operating_expenses_kobo;
  const expectedTotalProLiability =
    summary.pro_pending_liability_kobo +
    summary.pro_available_liability_kobo +
    summary.pro_withdrawal_reserve_kobo;

  return {
    grossMatches: summary.gross_platform_revenue_kobo === expectedGross,
    netMatches: summary.net_platform_revenue_kobo === expectedNet,
    operatingProfitMatches: summary.operating_profit_kobo === expectedOperatingProfit,
    proLiabilityMatches: summary.total_pro_wallet_liability_kobo === expectedTotalProLiability,
  };
}

export function formatNairaFromKobo(kobo: number): string {
  const naira = (Number(kobo) || 0) / 100;
  return `₦${naira.toLocaleString("en-NG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}
