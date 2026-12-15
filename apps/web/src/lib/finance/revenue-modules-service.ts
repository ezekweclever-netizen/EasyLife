/**
 * EasyLife Unified Revenue Modules Service (Stage 5)
 *
 * Powers ALL approved EasyLife revenue modules through ONE shared financial
 * ledger (Stage 2), ONE commission engine (Stage 2), ONE multi-admin RBAC
 * system (Stage 3), and ONE Super Admin Revenue Stream Control layer (Stage 4).
 *
 * Corporate Contract Revenue Management is explicitly excluded.
 */

import crypto from "crypto";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import {
  getPlatformFinancialSummary,
  queryFinancialLedgerEntries,
  recordFinancialAuditLog,
  recordPlatformRevenueToLedger,
  recordRefundAndLedgerAdjustment,
} from "./ledger-service";
import { assertRevenueStreamEnabled, getRevenueStreamControlsWithHistory } from "./revenue-stream-controls";
import { getAdminHybridCommissionSnapshot } from "./hybrid-payments-service";
import type { ControlledRevenueStreamKey } from "./revenue-stream-controls";
import type { NonBookingRevenueStream, PlatformFinancialSummary } from "./types";

function genRef(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${datePart}-${rand}`;
}

export async function getFinanceHubSnapshot(params?: {
  startAt?: string | null;
  endAt?: string | null;
}) {
  const [
    summary,
    streamData,
    ledgerEntries,
    payTxRes,
    commRulesRes,
    paidBookingsRes,
    prosRes,
    subPlansRes,
    userSubsRes,
    verAppsRes,
    verPaysRes,
    verPricingRes,
    adPackagesRes,
    adCampaignsRes,
    jobPackagesRes,
    jobVacanciesRes,
    toolProductsRes,
    toolPurchasesRes,
    refundsRes,
    expensesRes,
    hybridCommissions,
    leadPackagesRes,
    businessLeadsRes,
    leadPurchasesRes,
  ] = await Promise.all([
    getPlatformFinancialSummary({ startAt: params?.startAt, endAt: params?.endAt }),
    getRevenueStreamControlsWithHistory(),
    queryFinancialLedgerEntries({ limit: 150 }),
    supabaseAdminFetch<any[]>(
      "/rest/v1/payment_transactions?select=*&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/commission_settings?select=*&order=is_active.desc,created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/bookings?or=(payment_status.neq.unpaid,earnings_status.neq.none)&select=id,reference_code,title,status,payment_status,earnings_status,agreed_amount_kobo,commission_bps_applied,commission_flat_fee_kobo_applied,platform_commission_kobo,professional_net_earnings_kobo,professional_id,customer_id,city,created_at&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/professional_profiles?deleted_at=is.null&select=id,business_name,primary_city&order=business_name.asc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/subscription_plans?select=*&order=audience.asc,display_order.asc"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/user_subscriptions?select=*&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/verification_applications?select=id,reference_code,user_id,category,status,fee_kobo,is_renewal,is_badge_active,created_at,expires_at&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/verification_payments?select=id,application_id,user_id,category,reference,expected_amount_kobo,paid_amount_kobo,status,paid_at,created_at&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/verification_pricing_configs?select=*&order=category.asc"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/advertising_packages?select=*&order=created_at.desc"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/advertising_campaigns?select=*&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/job_posting_packages?select=*&order=price_kobo.asc"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/job_vacancies?deleted_at=is.null&select=id,reference_code,title,city,status,moderation_status,posting_tier,payment_status,is_featured_job,featured_until,views_count,applications_count,created_at&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/premium_tool_products?select=*&order=price_kobo.asc"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/premium_tool_purchases?select=*&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/financial_refunds?select=*&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/financial_expenses?select=*&order=expense_date.desc,created_at.desc&limit=100"
    ),
    getAdminHybridCommissionSnapshot(),
    supabaseAdminFetch<any[]>(
      "/rest/v1/lead_packages?select=*&order=display_order.asc,price_kobo.asc"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/business_leads?select=id,reference_code,business_id,customer_name,service_needed,city,budget_kobo,qualification_score,is_unlocked,delivery_status,created_at&order=created_at.desc&limit=100"
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/business_lead_purchases?select=*&order=created_at.desc&limit=100"
    ),
  ]);

  return {
    summary,
    revenueControls: streamData.controls,
    revenueControlHistory: streamData.history,
    ledgerEntries,
    transactions: payTxRes.ok && Array.isArray(payTxRes.data) ? payTxRes.data : [],
    commissionRules: commRulesRes.ok && Array.isArray(commRulesRes.data) ? commRulesRes.data : [],
    paidBookings: paidBookingsRes.ok && Array.isArray(paidBookingsRes.data) ? paidBookingsRes.data : [],
    professionals: prosRes.ok && Array.isArray(prosRes.data) ? prosRes.data : [],
    subscriptionPlans: subPlansRes.ok && Array.isArray(subPlansRes.data) ? subPlansRes.data : [],
    userSubscriptions: userSubsRes.ok && Array.isArray(userSubsRes.data) ? userSubsRes.data : [],
    verificationApplications: verAppsRes.ok && Array.isArray(verAppsRes.data) ? verAppsRes.data : [],
    verificationPayments: verPaysRes.ok && Array.isArray(verPaysRes.data) ? verPaysRes.data : [],
    verificationPricing: verPricingRes.ok && Array.isArray(verPricingRes.data) ? verPricingRes.data : [],
    advertisingPackages: adPackagesRes.ok && Array.isArray(adPackagesRes.data) ? adPackagesRes.data : [],
    advertisingCampaigns: adCampaignsRes.ok && Array.isArray(adCampaignsRes.data) ? adCampaignsRes.data : [],
    jobPackages: jobPackagesRes.ok && Array.isArray(jobPackagesRes.data) ? jobPackagesRes.data : [],
    jobVacancies: jobVacanciesRes.ok && Array.isArray(jobVacanciesRes.data) ? jobVacanciesRes.data : [],
    toolProducts: toolProductsRes.ok && Array.isArray(toolProductsRes.data) ? toolProductsRes.data : [],
    toolPurchases: toolPurchasesRes.ok && Array.isArray(toolPurchasesRes.data) ? toolPurchasesRes.data : [],
    refunds: refundsRes.ok && Array.isArray(refundsRes.data) ? refundsRes.data : [],
    expenses: expensesRes.ok && Array.isArray(expensesRes.data) ? expensesRes.data : [],
    hybridCommissions,
    leadPackages: leadPackagesRes.ok && Array.isArray(leadPackagesRes.data) ? leadPackagesRes.data : [],
    businessLeads: businessLeadsRes.ok && Array.isArray(businessLeadsRes.data) ? businessLeadsRes.data : [],
    leadPurchases: leadPurchasesRes.ok && Array.isArray(leadPurchasesRes.data) ? leadPurchasesRes.data : [],
  };
}

// ----------------------------------------------------------------------------
// SECTION A: BOOKING COMMISSION RULE MANAGEMENT (Supports Pro Overrides!)
// ----------------------------------------------------------------------------

export async function saveCommissionRule(
  actorUserId: string,
  input: {
    professionalId?: string | null;
    serviceId?: string | null;
    categoryId?: string | null;
    city?: string | null;
    ruleLabel?: string | null;
    commissionBps: number;
    flatFeeKobo?: number;
    isActive?: boolean;
  }
) {
  const bps = Math.round(Number(input.commissionBps));
  const flatKobo = Math.max(0, Math.round(Number(input.flatFeeKobo || 0)));
  if (!Number.isFinite(bps) || bps < 0 || bps > 5000) {
    return { ok: false, status: 400, message: "Commission rate must be between 0% (0 bps) and 50% (5000 bps)." };
  }

  const proId = input.professionalId?.trim() || null;
  const svcId = input.serviceId?.trim() || null;
  const catId = input.categoryId?.trim() || null;
  const city = input.city?.trim() || null;
  const isActive = input.isActive !== false;
  const nowIso = new Date().toISOString();

  // Deactivate any previous active rule matching this exact scope so unique index stays clean
  const filters: string[] = ["is_active=eq.true"];
  filters.push(proId ? `professional_id=eq.${encodeURIComponent(proId)}` : "professional_id=is.null");
  filters.push(svcId ? `service_id=eq.${encodeURIComponent(svcId)}` : "service_id=is.null");
  filters.push(catId ? `category_id=eq.${encodeURIComponent(catId)}` : "category_id=is.null");
  filters.push(city ? `city=eq.${encodeURIComponent(city)}` : "city=is.null");

  await supabaseAdminFetch(`/rest/v1/commission_settings?${filters.join("&")}`, {
    method: "PATCH",
    body: { is_active: false, effective_to: nowIso, updated_by: actorUserId, updated_at: nowIso },
  });

  const insRes = await supabaseAdminFetch<any[]>("/rest/v1/commission_settings?select=*", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: {
      professional_id: proId,
      service_id: svcId,
      category_id: catId,
      city,
      rule_label: input.ruleLabel?.trim() || null,
      commission_bps: bps,
      flat_fee_kobo: flatKobo,
      currency_code: "NGN",
      is_active: isActive,
      effective_from: nowIso,
      effective_to: isActive ? null : nowIso,
      created_by: actorUserId,
      updated_by: actorUserId,
    },
  });

  const created = insRes.ok ? insRes.data?.[0] : null;
  if (!created) {
    return {
      ok: false,
      status: 500,
      message: (!insRes.ok ? insRes.message : null) || "Failed to save commission rule.",
    };
  }

  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.commission_rule_saved",
    entityType: "commission_setting",
    entityId: created.id,
    newValues: {
      professional_id: proId,
      service_id: svcId,
      category_id: catId,
      city,
      commission_bps: bps,
      flat_fee_kobo: flatKobo,
      is_active: isActive,
    },
  });

  return { ok: true, rule: created };
}

// ----------------------------------------------------------------------------
// SECTIONS B, C, D: SUBSCRIPTION PLANS (PRO / BUSINESS / EMPLOYER)
// ----------------------------------------------------------------------------

export async function createSubscriptionPlan(
  actorUserId: string,
  input: {
    code: string;
    audience: "professional" | "business" | "employer";
    tierSlug: "free" | "starter" | "professional" | "premium" | "enterprise";
    name: string;
    description: string;
    monthlyPriceNaira: number;
    annualPriceNaira: number;
    benefits: string[];
    usageLimits?: Record<string, unknown>;
  }
) {
  if (!["professional", "business", "employer"].includes(input.audience)) {
    return { ok: false, status: 400, message: "Audience must be professional, business, or employer." };
  }
  const res = await supabaseAdminFetch<any[]>("/rest/v1/subscription_plans?select=*", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: {
      code: input.code.trim().toUpperCase(),
      audience: input.audience,
      tier_slug: input.tierSlug,
      name: input.name.trim(),
      description: input.description.trim(),
      monthly_price_kobo: Math.max(0, Math.round(Number(input.monthlyPriceNaira || 0) * 100)),
      annual_price_kobo: Math.max(0, Math.round(Number(input.annualPriceNaira || 0) * 100)),
      benefits: input.benefits || [],
      usage_limits: input.usageLimits || {},
      is_active: true,
      created_by: actorUserId,
      updated_by: actorUserId,
    },
  });
  const plan = res.ok ? res.data?.[0] : null;
  if (!plan) {
    return { ok: false, status: 400, message: (!res.ok ? res.message : null) || "Failed to create plan." };
  }
  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.subscription_plan_created",
    entityType: "subscription_plan",
    entityId: plan.id,
    newValues: plan,
  });
  return { ok: true, plan };
}

export async function updateSubscriptionPlan(
  actorUserId: string,
  planId: string,
  patch: {
    name?: string;
    description?: string;
    monthlyPriceNaira?: number;
    annualPriceNaira?: number;
    isActive?: boolean;
    benefits?: string[];
  }
) {
  const body: Record<string, unknown> = {
    updated_by: actorUserId,
    updated_at: new Date().toISOString(),
  };
  if (patch.name !== undefined) body.name = patch.name.trim();
  if (patch.description !== undefined) body.description = patch.description.trim();
  if (patch.monthlyPriceNaira !== undefined) {
    body.monthly_price_kobo = Math.max(0, Math.round(Number(patch.monthlyPriceNaira) * 100));
  }
  if (patch.annualPriceNaira !== undefined) {
    body.annual_price_kobo = Math.max(0, Math.round(Number(patch.annualPriceNaira) * 100));
  }
  if (typeof patch.isActive === "boolean") body.is_active = patch.isActive;
  if (Array.isArray(patch.benefits)) body.benefits = patch.benefits;

  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/subscription_plans?id=eq.${encodeURIComponent(planId)}&select=*`,
    { method: "PATCH", headers: { Prefer: "return=representation" }, body }
  );
  const plan = res.ok ? res.data?.[0] : null;
  if (!plan) return { ok: false, status: 404, message: "Subscription plan not found." };

  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.subscription_plan_updated",
    entityType: "subscription_plan",
    entityId: planId,
    newValues: body,
  });
  return { ok: true, plan };
}

// ----------------------------------------------------------------------------
// SECTION F: ADVERTISING PACKAGES & CAMPAIGN MODERATION
// ----------------------------------------------------------------------------

export async function createAdvertisingPackage(
  actorUserId: string,
  input: {
    code: string;
    placementType: string;
    name: string;
    description: string;
    priceNaira: number;
    durationDays: number;
  }
) {
  const priceKobo = Math.round(Number(input.priceNaira) * 100);
  if (priceKobo <= 0) return { ok: false, status: 400, message: "Package price must be greater than zero." };
  const res = await supabaseAdminFetch<any[]>("/rest/v1/advertising_packages?select=*", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: {
      code: input.code.trim().toUpperCase(),
      placement_type: input.placementType,
      name: input.name.trim(),
      description: input.description.trim(),
      price_kobo: priceKobo,
      duration_days: Math.max(1, Math.min(365, Math.round(Number(input.durationDays || 7)))),
      is_active: true,
      created_by: actorUserId,
    },
  });
  const pkg = res.ok ? res.data?.[0] : null;
  if (!pkg) return { ok: false, status: 400, message: (!res.ok ? res.message : null) || "Failed to create ad package." };
  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.ad_package_created",
    entityType: "advertising_package",
    entityId: pkg.id,
    newValues: pkg,
  });
  return { ok: true, package: pkg };
}

export async function updateAdvertisingPackage(
  actorUserId: string,
  packageId: string,
  patch: { name?: string; priceNaira?: number; durationDays?: number; isActive?: boolean }
) {
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.name !== undefined) body.name = patch.name.trim();
  if (patch.priceNaira !== undefined) body.price_kobo = Math.max(100, Math.round(Number(patch.priceNaira) * 100));
  if (patch.durationDays !== undefined) body.duration_days = Math.max(1, Math.min(365, Math.round(Number(patch.durationDays))));
  if (typeof patch.isActive === "boolean") body.is_active = patch.isActive;

  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/advertising_packages?id=eq.${encodeURIComponent(packageId)}&select=*`,
    { method: "PATCH", headers: { Prefer: "return=representation" }, body }
  );
  const pkg = res.ok ? res.data?.[0] : null;
  if (!pkg) return { ok: false, status: 404, message: "Advertising package not found." };
  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.ad_package_updated",
    entityType: "advertising_package",
    entityId: packageId,
    newValues: body,
  });
  return { ok: true, package: pkg };
}

export async function moderateAdvertisingCampaign(
  actorUserId: string,
  campaignId: string,
  input: { status: "scheduled" | "active" | "paused" | "rejected" | "terminated"; reason?: string }
) {
  const nowIso = new Date().toISOString();
  const body: Record<string, unknown> = {
    status: input.status,
    reviewed_by: actorUserId,
    reviewed_at: nowIso,
    updated_at: nowIso,
  };
  if (input.status === "active") body.starts_at = nowIso;
  if (input.status === "paused") {
    body.paused_at = nowIso;
    body.paused_by = actorUserId;
  }
  if (input.reason) body.rejection_reason = input.reason.trim();

  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/advertising_campaigns?id=eq.${encodeURIComponent(campaignId)}&select=*`,
    { method: "PATCH", headers: { Prefer: "return=representation" }, body }
  );
  const campaign = res.ok ? res.data?.[0] : null;
  if (!campaign) return { ok: false, status: 404, message: "Advertising campaign not found." };

  const targetUserId = campaign.user_id || campaign.advertiser_user_id;
  if (targetUserId) {
    const labelMap: Record<string, { title: string; body: string }> = {
      active: {
        title: "Sponsored Campaign Approved & Live",
        body: `Your campaign "${campaign.title}" (${campaign.reference_code}) is now live with a Sponsored placement.`,
      },
      paused: {
        title: "Sponsored Campaign Paused",
        body: `Your campaign "${campaign.title}" (${campaign.reference_code}) has been paused by EasyLife moderation.${input.reason ? ` Note: ${input.reason}` : ""}`,
      },
      rejected: {
        title: "Sponsored Campaign Requires Changes",
        body: `Your campaign "${campaign.title}" (${campaign.reference_code}) was not approved.${input.reason ? ` Reason: ${input.reason}` : " Please contact EasyLife Support for assistance."}`,
      },
      terminated: {
        title: "Sponsored Campaign Ended",
        body: `Your campaign "${campaign.title}" (${campaign.reference_code}) has been ended.${input.reason ? ` Note: ${input.reason}` : ""}`,
      },
      scheduled: {
        title: "Sponsored Campaign Scheduled",
        body: `Your campaign "${campaign.title}" (${campaign.reference_code}) has been scheduled.`,
      },
    };
    const msg = labelMap[input.status];
    if (msg) {
      await supabaseAdminFetch("/rest/v1/notifications", {
        method: "POST",
        body: {
          user_id: targetUserId,
          notification_type: "system",
          title: msg.title,
          body: msg.body,
          action_url: "/business?tab=payments",
          entity_type: "advertising_campaign",
          entity_id: campaign.id,
          channels: ["in_app"],
          is_read: false,
          metadata: { campaign_id: campaign.id, reference_code: campaign.reference_code, status: input.status },
        },
      }).catch(() => undefined);
    }
  }

  await recordFinancialAuditLog({
    actorUserId,
    action: `finance.ad_campaign_${input.status}`,
    entityType: "advertising_campaign",
    entityId: campaignId,
    newValues: { status: input.status, reason: input.reason || null },
  });
  return { ok: true, campaign };
}

// ----------------------------------------------------------------------------
// SECTION G: JOB POSTING PACKAGES & FEATURED PROMOTION
// ----------------------------------------------------------------------------

export async function updateJobPostingPackage(
  actorUserId: string,
  packageId: string,
  patch: { name?: string; priceNaira?: number; durationDays?: number; isActive?: boolean }
) {
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.name !== undefined) body.name = patch.name.trim();
  if (patch.priceNaira !== undefined) body.price_kobo = Math.max(0, Math.round(Number(patch.priceNaira) * 100));
  if (patch.durationDays !== undefined) body.duration_days = Math.max(1, Math.min(365, Math.round(Number(patch.durationDays))));
  if (typeof patch.isActive === "boolean") body.is_active = patch.isActive;

  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/job_posting_packages?id=eq.${encodeURIComponent(packageId)}&select=*`,
    { method: "PATCH", headers: { Prefer: "return=representation" }, body }
  );
  const pkg = res.ok ? res.data?.[0] : null;
  if (!pkg) return { ok: false, status: 404, message: "Job posting package not found." };
  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.job_package_updated",
    entityType: "job_posting_package",
    entityId: packageId,
    newValues: body,
  });
  return { ok: true, package: pkg };
}

export async function toggleJobFeaturedPromotion(
  actorUserId: string,
  vacancyId: string,
  isFeatured: boolean,
  durationDays = 30
) {
  const nowIso = new Date().toISOString();
  const featuredUntil = isFeatured
    ? new Date(Date.now() + Math.max(1, durationDays) * 86400_000).toISOString()
    : null;
  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/job_vacancies?id=eq.${encodeURIComponent(vacancyId)}&select=id,reference_code,title,is_featured_job,featured_until`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: { is_featured_job: isFeatured, featured_until: featuredUntil, updated_at: nowIso },
    }
  );
  const job = res.ok ? res.data?.[0] : null;
  if (!job) return { ok: false, status: 404, message: "Job vacancy not found." };
  await recordFinancialAuditLog({
    actorUserId,
    action: isFeatured ? "finance.job_featured_enabled" : "finance.job_featured_disabled",
    entityType: "job_vacancy",
    entityId: vacancyId,
    newValues: { is_featured_job: isFeatured, featured_until: featuredUntil },
  });
  return { ok: true, job };
}

// ----------------------------------------------------------------------------
// SECTION H: PREMIUM TOOLS & DIGITAL PRODUCTS
// ----------------------------------------------------------------------------

export async function createPremiumToolProduct(
  actorUserId: string,
  input: {
    code: string;
    toolSlug: string;
    name: string;
    description: string;
    pricingModel: "one_time" | "subscription" | "credits";
    priceNaira: number;
    creditsIncluded?: number;
  }
) {
  const priceKobo = Math.round(Number(input.priceNaira) * 100);
  if (priceKobo <= 0) return { ok: false, status: 400, message: "Price must be greater than zero." };
  const res = await supabaseAdminFetch<any[]>("/rest/v1/premium_tool_products?select=*", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: {
      code: input.code.trim().toUpperCase(),
      tool_slug: input.toolSlug,
      name: input.name.trim(),
      description: input.description.trim(),
      pricing_model: input.pricingModel,
      price_kobo: priceKobo,
      credits_included: Math.max(0, Math.round(Number(input.creditsIncluded || 0))),
      is_active: true,
      created_by: actorUserId,
    },
  });
  const product = res.ok ? res.data?.[0] : null;
  if (!product) return { ok: false, status: 400, message: (!res.ok ? res.message : null) || "Failed to create tool product." };
  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.premium_tool_created",
    entityType: "premium_tool_product",
    entityId: product.id,
    newValues: product,
  });
  return { ok: true, product };
}

export async function updatePremiumToolProduct(
  actorUserId: string,
  productId: string,
  patch: { name?: string; priceNaira?: number; isActive?: boolean; creditsIncluded?: number }
) {
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.name !== undefined) body.name = patch.name.trim();
  if (patch.priceNaira !== undefined) body.price_kobo = Math.max(100, Math.round(Number(patch.priceNaira) * 100));
  if (typeof patch.isActive === "boolean") body.is_active = patch.isActive;
  if (patch.creditsIncluded !== undefined) body.credits_included = Math.max(0, Math.round(Number(patch.creditsIncluded)));

  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/premium_tool_products?id=eq.${encodeURIComponent(productId)}&select=*`,
    { method: "PATCH", headers: { Prefer: "return=representation" }, body }
  );
  const product = res.ok ? res.data?.[0] : null;
  if (!product) return { ok: false, status: 404, message: "Premium tool product not found." };
  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.premium_tool_updated",
    entityType: "premium_tool_product",
    entityId: productId,
    newValues: body,
  });
  return { ok: true, product };
}

// ----------------------------------------------------------------------------
// OPERATING EXPENSES (POSTS TO CENTRAL FINANCIAL LEDGER ON APPROVAL)
// ----------------------------------------------------------------------------

export async function createOperatingExpense(
  actorUserId: string,
  input: {
    title: string;
    category: string;
    vendorName?: string;
    amountNaira: number;
    expenseDate?: string;
    receiptUrl?: string;
    notes?: string;
    autoApprove?: boolean;
  }
) {
  const amountKobo = Math.round(Number(input.amountNaira) * 100);
  if (!input.title.trim() || amountKobo <= 0) {
    return { ok: false, status: 400, message: "Expense title and positive amount are required." };
  }

  const refCode = genRef("EL-EXP");
  const res = await supabaseAdminFetch<any[]>("/rest/v1/financial_expenses?select=*", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: {
      reference_code: refCode,
      title: input.title.trim(),
      category: input.category || "operations",
      vendor_name: input.vendorName?.trim() || null,
      amount_kobo: amountKobo,
      currency_code: "NGN",
      expense_date: input.expenseDate || new Date().toISOString().slice(0, 10),
      status: "draft",
      receipt_url: input.receiptUrl?.trim() || null,
      notes: input.notes?.trim() || null,
      recorded_by: actorUserId,
    },
  });

  const expense = res.ok ? res.data?.[0] : null;
  if (!expense) {
    return { ok: false, status: 400, message: (!res.ok ? res.message : null) || "Failed to record expense." };
  }

  if (input.autoApprove) {
    await approveOperatingExpense(actorUserId, expense.id);
  }

  return { ok: true, expense };
}

export async function approveOperatingExpense(actorUserId: string, expenseId: string) {
  const res = await supabaseAdminFetch<Record<string, unknown>>(
    "/rest/v1/rpc/finance_approve_operating_expense",
    {
      method: "POST",
      body: { p_expense_id: expenseId, p_actor_user_id: actorUserId },
    }
  );
  if (!res.ok || !res.data) {
    return {
      ok: false,
      status: 400,
      message: (!res.ok ? res.message : null) || "Failed to approve operating expense.",
    };
  }
  return { ok: true, result: res.data };
}

// ----------------------------------------------------------------------------
// UNIFIED REFUNDS EXECUTION (REVERSES COMMISSION & CLAWS BACK PRO LIABILITY)
// ----------------------------------------------------------------------------

export async function processAdminRefund(
  actorUserId: string,
  input: {
    paymentTransactionId: string;
    amountNaira: number;
    reason: string;
  }
) {
  const amountKobo = Math.round(Number(input.amountNaira) * 100);
  if (amountKobo <= 0 || !input.reason.trim()) {
    return { ok: false, status: 400, message: "Positive refund amount and reason are required." };
  }

  const txRes = await supabaseAdminFetch<any[]>(
    `/rest/v1/payment_transactions?id=eq.${encodeURIComponent(input.paymentTransactionId)}&select=*&limit=1`
  );
  const tx = txRes.ok ? txRes.data?.[0] : null;
  if (!tx) return { ok: false, status: 404, message: "Payment transaction not found." };

  const result = await recordRefundAndLedgerAdjustment({
    paymentTransactionId: tx.id,
    userId: tx.user_id,
    bookingId: tx.booking_id || null,
    amountKobo,
    reason: input.reason.trim(),
    actorUserId,
  });

  if (!result.ok) {
    return { ok: false, status: 400, message: result.error || "Failed to process refund adjustment." };
  }

  return { ...result, ok: true };
}

// ----------------------------------------------------------------------------
// SHARED MONETISATION SETTLEMENT HOOK (ON VERIFIED PAYSTACK PAYMENT)
// ----------------------------------------------------------------------------

export async function settleMonetisationPaymentOnSuccess(params: {
  paymentTransactionId: string;
  reference: string;
  revenueStream: NonBookingRevenueStream;
  userId: string;
  amountKobo: number;
  gatewayFeeKobo?: number;
  metadata?: Record<string, unknown>;
}) {
  const entityId =
    typeof params.metadata?.source_entity_id === "string"
      ? params.metadata.source_entity_id
      : null;
  const entityType =
    typeof params.metadata?.source_entity_type === "string"
      ? params.metadata.source_entity_type
      : params.revenueStream;

  // 1. Post revenue into the ONE central financial ledger (idempotent!)
  const ledgerRes = await recordPlatformRevenueToLedger({
    paymentTransactionId: params.paymentTransactionId,
    revenueStream: params.revenueStream,
    sourceEntityType: entityType,
    sourceEntityId: entityId,
    description: `Verified ${params.revenueStream.replace(/_/g, " ")} payment (${params.reference})`,
    gatewayFeeKobo: params.gatewayFeeKobo || 0,
    actorUserId: params.userId,
  });

  const nowIso = new Date().toISOString();

  // 2. Activate domain entitlement based on verified payment
  if (entityId) {
    if (
      params.revenueStream === "professional_subscription" ||
      params.revenueStream === "business_subscription" ||
      params.revenueStream === "employer_subscription"
    ) {
      const cycleDays =
        params.metadata?.billing_cycle === "annual"
          ? 365
          : params.metadata?.billing_cycle === "quarterly"
            ? 90
            : 30;
      const endsAt = new Date(Date.now() + cycleDays * 86400_000).toISOString();
      await supabaseAdminFetch(`/rest/v1/user_subscriptions?id=eq.${encodeURIComponent(entityId)}`, {
        method: "PATCH",
        body: {
          status: "active",
          payment_transaction_id: params.paymentTransactionId,
          starts_at: nowIso,
          ends_at: endsAt,
          updated_at: nowIso,
        },
      });
      await supabaseAdminFetch("/rest/v1/notifications", {
        method: "POST",
        body: {
          user_id: params.userId,
          notification_type: "payment_received",
          title: "Subscription Activated",
          body: `Your EasyLife subscription (${params.reference}) is now active through ${endsAt.slice(0, 10)}.`,
          action_url: "/business?tab=payments",
          entity_type: "user_subscription",
          entity_id: entityId,
          channels: ["in_app"],
          is_read: false,
          metadata: { subscription_id: entityId, reference: params.reference, revenue_stream: params.revenueStream },
        },
      }).catch(() => undefined);
    } else if (
      params.revenueStream === "advertising" ||
      params.revenueStream === "featured_listing"
    ) {
      // Paid ad & featured campaigns move to pending_approval (admin still approves sponsored content!)
      await supabaseAdminFetch(`/rest/v1/advertising_campaigns?id=eq.${encodeURIComponent(entityId)}`, {
        method: "PATCH",
        body: {
          status: "pending_approval",
          payment_transaction_id: params.paymentTransactionId,
          updated_at: nowIso,
        },
      });
      await supabaseAdminFetch("/rest/v1/notifications", {
        method: "POST",
        body: {
          user_id: params.userId,
          notification_type: "payment_received",
          title: "Promotion Payment Confirmed — Pending Review",
          body: `Payment (${params.reference}) was confirmed. Your sponsored campaign is queued for EasyLife moderation approval.`,
          action_url: "/business?tab=payments",
          entity_type: "advertising_campaign",
          entity_id: entityId,
          channels: ["in_app"],
          is_read: false,
          metadata: { campaign_id: entityId, reference: params.reference, revenue_stream: params.revenueStream },
        },
      }).catch(() => undefined);
    } else if (params.revenueStream === "lead_generation") {
      const validityDays = Math.max(1, Number(params.metadata?.validity_days || 30));
      const endsAt = new Date(Date.now() + validityDays * 86400_000).toISOString();
      const targetLeadId =
        typeof params.metadata?.lead_id === "string" && params.metadata.lead_id
          ? params.metadata.lead_id
          : null;

      await supabaseAdminFetch(
        `/rest/v1/business_lead_purchases?id=eq.${encodeURIComponent(entityId)}`,
        {
          method: "PATCH",
          body: {
            status: targetLeadId ? "exhausted" : "active",
            leads_remaining: targetLeadId ? 0 : undefined,
            payment_transaction_id: params.paymentTransactionId,
            starts_at: nowIso,
            ends_at: endsAt,
            updated_at: nowIso,
          },
        }
      );

      if (targetLeadId) {
        await supabaseAdminFetch(`/rest/v1/business_leads?id=eq.${encodeURIComponent(targetLeadId)}`, {
          method: "PATCH",
          body: {
            is_unlocked: true,
            unlocked_at: nowIso,
            unlocked_by_purchase_id: entityId,
            delivery_status: "delivered",
            delivered_at: nowIso,
            updated_at: nowIso,
          },
        });
      }
      await supabaseAdminFetch("/rest/v1/notifications", {
        method: "POST",
        body: {
          user_id: params.userId,
          notification_type: "payment_received",
          title: targetLeadId ? "Customer Lead Unlocked" : "Lead Credits Activated",
          body: targetLeadId
            ? `Your payment (${params.reference}) succeeded and full customer enquiry contact details are now unlocked.`
            : `Your payment (${params.reference}) succeeded and your EasyLife lead credits are ready to use.`,
          action_url: "/business?tab=payments",
          entity_type: "business_lead_purchase",
          entity_id: entityId,
          channels: ["in_app"],
          is_read: false,
          metadata: { purchase_id: entityId, lead_id: targetLeadId, reference: params.reference },
        },
      }).catch(() => undefined);
    } else if (params.revenueStream === "job_posting") {
      const durationDays = Number(params.metadata?.duration_days || 30);
      const isFeatured = Boolean(params.metadata?.featured_boost);
      await supabaseAdminFetch(`/rest/v1/job_vacancies?id=eq.${encodeURIComponent(entityId)}`, {
        method: "PATCH",
        body: {
          payment_status: "paid",
          payment_transaction_id: params.paymentTransactionId,
          is_featured_job: isFeatured,
          featured_until: isFeatured
            ? new Date(Date.now() + durationDays * 86400_000).toISOString()
            : null,
          updated_at: nowIso,
        },
      });
    } else if (params.revenueStream === "premium_tools") {
      await supabaseAdminFetch(`/rest/v1/premium_tool_purchases?id=eq.${encodeURIComponent(entityId)}`, {
        method: "PATCH",
        body: {
          status: "active",
          payment_transaction_id: params.paymentTransactionId,
          purchased_at: nowIso,
          updated_at: nowIso,
        },
      });
    }
  }

  return ledgerRes;
}

export async function assertStreamForMonetisationCheckout(streamKey: ControlledRevenueStreamKey) {
  return assertRevenueStreamEnabled(streamKey);
}

// ----------------------------------------------------------------------------
// FINANCIAL REPORT CSV BUILDER
// ----------------------------------------------------------------------------

export function buildFinancialReportCsv(
  summary: PlatformFinancialSummary,
  ledgerEntries: Array<{
    entry_code: string;
    created_at: string;
    transaction_reference: string;
    account_bucket: string;
    revenue_stream: string | null;
    entry_type: string;
    direction: string;
    amount_kobo: number;
    status: string;
    description: string;
  }>
): string {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines: string[] = [
    "SECTION,METRIC_OR_CODE,STREAM_OR_BUCKET,DIRECTION,AMOUNT_NGN,STATUS,TIMESTAMP,DESCRIPTION",
    ["SUMMARY", "Cash Collected", "platform_cash_clearing", "net", (summary.cash_collected_kobo / 100).toFixed(2), "posted", "", "Customer payments collected less cash refunds"].map(esc).join(","),
    ["SUMMARY", "Booking GMV (Memo)", "platform_booking_gmv", "memo", (summary.booking_gmv_kobo / 100).toFixed(2), "posted", "", "Total eligible booking volume (NOT platform revenue)"].map(esc).join(","),
    ["SUMMARY", "Booking Commission Revenue", "booking_commission", "credit", (summary.booking_commission_revenue_kobo / 100).toFixed(2), "posted", "", "Recognised EasyLife commission"].map(esc).join(","),
    ["SUMMARY", "Subscription Revenue (All)", "subscriptions", "credit", (summary.subscription_revenue_kobo / 100).toFixed(2), "posted", "", "Pro/Business/Employer subscriptions"].map(esc).join(","),
    ["SUMMARY", "Business Subscription Revenue", "business_subscription", "credit", ((summary.business_subscription_revenue_kobo || 0) / 100).toFixed(2), "posted", "", "Business Plus, Premium & Featured subscriptions"].map(esc).join(","),
    ["SUMMARY", "Verification Revenue", "verification_payment", "credit", (summary.verification_revenue_kobo / 100).toFixed(2), "posted", "", "Paid verification badge revenue"].map(esc).join(","),
    ["SUMMARY", "Featured Listing Revenue", "featured_listing", "credit", ((summary.featured_listing_revenue_kobo || 0) / 100).toFixed(2), "posted", "", "Featured & sponsored listing placements"].map(esc).join(","),
    ["SUMMARY", "Advertising Revenue", "advertising", "credit", (summary.advertising_revenue_kobo / 100).toFixed(2), "posted", "", "Banner & display advertising campaigns"].map(esc).join(","),
    ["SUMMARY", "Lead Generation Revenue", "lead_generation", "credit", ((summary.lead_generation_revenue_kobo || 0) / 100).toFixed(2), "posted", "", "Qualified business leads & lead packs"].map(esc).join(","),
    ["SUMMARY", "Job Posting Revenue", "job_posting", "credit", (summary.job_posting_revenue_kobo / 100).toFixed(2), "posted", "", "Paid job listings & recruitment packages"].map(esc).join(","),
    ["SUMMARY", "Premium Tools Revenue", "premium_tools", "credit", (summary.premium_tools_revenue_kobo / 100).toFixed(2), "posted", "", "Paid templates, bundles & credits"].map(esc).join(","),
    ["SUMMARY", "Gross Platform Revenue", "platform_total", "credit", (summary.gross_platform_revenue_kobo / 100).toFixed(2), "posted", "", "Total recognised platform revenue before refunds"].map(esc).join(","),
    ["SUMMARY", "Refunds & Commission Reversals", "contra", "debit", (summary.refunds_and_reversals_kobo / 100).toFixed(2), "posted", "", "Customer refunds and reversed commissions"].map(esc).join(","),
    ["SUMMARY", "Net Platform Revenue", "platform_net", "net", (summary.net_platform_revenue_kobo / 100).toFixed(2), "posted", "", "Gross revenue less refunds & reversals"].map(esc).join(","),
    ["SUMMARY", "Payment Gateway Fees", "platform_gateway_fee", "debit", (summary.gateway_fees_kobo / 100).toFixed(2), "posted", "", "Paystack processing fees"].map(esc).join(","),
    ["SUMMARY", "Operating Expenses", "platform_operating_expense", "debit", (summary.operating_expenses_kobo / 100).toFixed(2), "posted", "", "Approved business expenses"].map(esc).join(","),
    ["SUMMARY", "Operating Profit", "operating_profit", "net", (summary.operating_profit_kobo / 100).toFixed(2), "posted", "", "Net platform revenue less gateway fees and operating expenses"].map(esc).join(","),
    ["SUMMARY", "Total Pro Wallet Liability", "pro_liabilities", "liability", (summary.total_pro_wallet_liability_kobo / 100).toFixed(2), "posted", "", "Pending + available + reserved withdrawal obligations owed to professionals"].map(esc).join(","),
    ["SUMMARY", "Total Pro Payouts Disbursed", "pro_payout_disbursed", "disbursed", (summary.total_pro_payouts_disbursed_kobo / 100).toFixed(2), "posted", "", "Completed bank payouts (liability settlement, not operating expense)"].map(esc).join(","),
  ];

  for (const e of ledgerEntries) {
    lines.push(
      [
        "LEDGER",
        e.entry_code,
        e.account_bucket,
        e.direction,
        (Number(e.amount_kobo) / 100).toFixed(2),
        e.status,
        e.created_at,
        e.description,
      ]
        .map(esc)
        .join(",")
    );
  }

  return lines.join("\n");
}
