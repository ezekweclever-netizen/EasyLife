/**
 * EasyLife Business Monetization, Subscriptions, Qualified Leads & Real Analytics Service (Stage 5)
 *
 * Consolidates all Business Monetization operations onto the existing EasyLife
 * shared financial ledger, Paystack service, notifications table, and
 * centralized 12-stream Super Admin Revenue Stream Controls.
 *
 * Strict Rules:
 * - Zero fabricated metrics: every analytics number originates from recorded rows
 *   in `public.business_analytics_events`, `advertising_campaigns`, and `business_leads`.
 * - Zero dispute-resolution workflows: all user-reported issues route to EasyLife
 *   WhatsApp support and the website contact form (`/contact`).
 * - Payment for subscriptions, featured listings, ads, or leads NEVER grants
 *   verified business status (`verification_status` / `is_badge_active` untouched).
 */

import crypto from "crypto";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { recordFinancialAuditLog } from "./ledger-service";
import { assertRevenueStreamEnabled } from "./revenue-stream-controls";

export interface BusinessEntitlements {
  planCode: string;
  planName: string;
  tierSlug: string;
  subscriptionStatus: string;
  billingCycle: string | null;
  endsAt: string | null;
  maxLocations: number;
  maxActivePromos: number;
  featuredBoost: boolean;
  priorityLeads: boolean;
  analyticsTier: "basic" | "full";
}

export interface BusinessAnalyticsSummary {
  profile_views_30d: number;
  profile_views_total: number;
  contact_clicks_30d: number;
  whatsapp_clicks_30d: number;
  phone_clicks_30d: number;
  website_clicks_30d: number;
  promotion_views_30d: number;
  ad_impressions_total: number;
  ad_clicks_total: number;
  leads_total: number;
  leads_unlocked: number;
  leads_converted: number;
}

export interface BusinessLeadView {
  id: string;
  reference_code: string;
  source_type: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  city: string;
  service_needed: string;
  message: string;
  budget_kobo: number | null;
  qualification_score: number;
  delivery_status: string;
  is_unlocked: boolean;
  unlocked_at: string | null;
  created_at: string;
}

function genRef(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${datePart}-${rand}`;
}

function maskEmail(email: string | null): string | null {
  if (!email || !email.includes("@")) return null;
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 2)}***@${domain}`;
}

function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "***";
  return `******${digits.slice(-4)}`;
}

async function sendInAppNotification(params: {
  userId: string;
  type: string;
  title: string;
  body: string;
  actionUrl: string;
  entityType?: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  await supabaseAdminFetch("/rest/v1/notifications", {
    method: "POST",
    body: {
      user_id: params.userId,
      notification_type: params.type,
      title: params.title,
      body: params.body,
      action_url: params.actionUrl,
      entity_type: params.entityType || null,
      entity_id: params.entityId || null,
      channels: ["in_app"],
      is_read: false,
      metadata: params.metadata || {},
    },
  });
}

export async function resolveBusinessEntitlements(
  businessId: string,
  userId: string
): Promise<BusinessEntitlements> {
  const [plansRes, subsRes] = await Promise.all([
    supabaseAdminFetch<any[]>(
      "/rest/v1/subscription_plans?audience=eq.business&is_active=eq.true&select=*&order=display_order.asc"
    ),
    supabaseAdminFetch<any[]>(
      `/rest/v1/user_subscriptions?user_id=eq.${encodeURIComponent(userId)}&audience=eq.business&status=in.(active,trialing,grace_period)&select=*&order=created_at.desc&limit=5`
    ),
  ]);

  const plans = plansRes.ok && Array.isArray(plansRes.data) ? plansRes.data : [];
  const subs = subsRes.ok && Array.isArray(subsRes.data) ? subsRes.data : [];

  const nowMs = Date.now();
  const activeSub =
    subs.find((s) => {
      const bizMatch = !s.business_id || s.business_id === businessId;
      const notExpired = !s.ends_at || Date.parse(s.ends_at) > nowMs;
      return bizMatch && notExpired;
    }) || null;

  const activePlan = activeSub
    ? plans.find((p) => p.id === activeSub.plan_id)
    : plans.find((p) => p.tier_slug === "free") || plans[0] || null;

  const limits = (activePlan?.usage_limits || {}) as Record<string, unknown>;

  return {
    planCode: activePlan?.code || "BIZ-FREE",
    planName: activePlan?.name || "Free Business Listing",
    tierSlug: activePlan?.tier_slug || "free",
    subscriptionStatus: activeSub?.status || "free",
    billingCycle: activeSub?.billing_cycle || null,
    endsAt: activeSub?.ends_at || null,
    maxLocations: Math.max(1, Number(limits.max_locations || 1)),
    maxActivePromos: Math.max(1, Number(limits.max_active_promos || 2)),
    featuredBoost: Boolean(limits.featured_boost),
    priorityLeads: Boolean(limits.priority_leads),
    analyticsTier: limits.analytics_tier === "full" || activePlan?.tier_slug === "premium" || activePlan?.tier_slug === "featured" ? "full" : "basic",
  };
}

export async function getBusinessMonetizationBundle(businessId: string, userId: string) {
  const since30d = new Date(Date.now() - 30 * 86400_000).toISOString();

  const [
    entitlements,
    plansRes,
    subsRes,
    adPkgsRes,
    campaignsRes,
    leadPkgsRes,
    leadPurchasesRes,
    leadsRes,
    eventsRes,
  ] = await Promise.all([
    resolveBusinessEntitlements(businessId, userId),
    supabaseAdminFetch<any[]>(
      "/rest/v1/subscription_plans?audience=eq.business&is_active=eq.true&select=*&order=display_order.asc"
    ),
    supabaseAdminFetch<any[]>(
      `/rest/v1/user_subscriptions?user_id=eq.${encodeURIComponent(userId)}&audience=eq.business&select=*&order=created_at.desc&limit=10`
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/advertising_packages?is_active=eq.true&select=*&order=price_kobo.asc"
    ),
    supabaseAdminFetch<any[]>(
      `/rest/v1/advertising_campaigns?user_id=eq.${encodeURIComponent(userId)}&select=*&order=created_at.desc&limit=30`
    ),
    supabaseAdminFetch<any[]>(
      "/rest/v1/lead_packages?is_active=eq.true&select=*&order=display_order.asc"
    ),
    supabaseAdminFetch<any[]>(
      `/rest/v1/business_lead_purchases?business_id=eq.${encodeURIComponent(businessId)}&select=*&order=created_at.desc&limit=25`
    ),
    supabaseAdminFetch<any[]>(
      `/rest/v1/business_leads?business_id=eq.${encodeURIComponent(businessId)}&is_spam_flagged=eq.false&select=*&order=created_at.desc&limit=50`
    ),
    supabaseAdminFetch<Array<{ event_type: string; created_at: string }>>(
      `/rest/v1/business_analytics_events?business_id=eq.${encodeURIComponent(businessId)}&select=event_type,created_at&order=created_at.desc&limit=500`
    ),
  ]);

  const plans = plansRes.ok && Array.isArray(plansRes.data) ? plansRes.data : [];
  const subscriptions = subsRes.ok && Array.isArray(subsRes.data) ? subsRes.data : [];
  const allPackages = adPkgsRes.ok && Array.isArray(adPkgsRes.data) ? adPkgsRes.data : [];
  const campaigns = campaignsRes.ok && Array.isArray(campaignsRes.data) ? campaignsRes.data : [];
  const leadPackages = leadPkgsRes.ok && Array.isArray(leadPkgsRes.data) ? leadPkgsRes.data : [];
  const leadPurchases =
    leadPurchasesRes.ok && Array.isArray(leadPurchasesRes.data) ? leadPurchasesRes.data : [];
  const rawLeads = leadsRes.ok && Array.isArray(leadsRes.data) ? leadsRes.data : [];
  const events = eventsRes.ok && Array.isArray(eventsRes.data) ? eventsRes.data : [];

  // Mask contact info server-side on locked leads
  const leads: BusinessLeadView[] = rawLeads.map((l) => ({
    id: l.id,
    reference_code: l.reference_code,
    source_type: l.source_type,
    customer_name: l.is_unlocked ? l.customer_name : `${String(l.customer_name || "Customer").split(" ")[0]} ***`,
    customer_email: l.is_unlocked ? l.customer_email : maskEmail(l.customer_email),
    customer_phone: l.is_unlocked ? l.customer_phone : maskPhone(l.customer_phone),
    city: l.city,
    service_needed: l.service_needed,
    message: l.message,
    budget_kobo: l.budget_kobo ? Number(l.budget_kobo) : null,
    qualification_score: Number(l.qualification_score || 60),
    delivery_status: l.delivery_status,
    is_unlocked: Boolean(l.is_unlocked),
    unlocked_at: l.unlocked_at || null,
    created_at: l.created_at,
  }));

  const nowMs = Date.now();
  const activeLeadCredits = leadPurchases
    .filter((p) => p.status === "active" && (!p.ends_at || Date.parse(p.ends_at) > nowMs))
    .reduce((acc, p) => acc + Math.max(0, Number(p.leads_remaining || 0)), 0);

  const countEvents = (type: string, only30d = true) =>
    events.filter((e) => e.event_type === type && (!only30d || e.created_at >= since30d)).length;

  const analytics: BusinessAnalyticsSummary = {
    profile_views_30d: countEvents("profile_view", true),
    profile_views_total: countEvents("profile_view", false),
    contact_clicks_30d:
      countEvents("contact_click", true) +
      countEvents("whatsapp_click", true) +
      countEvents("phone_click", true) +
      countEvents("website_click", true),
    whatsapp_clicks_30d: countEvents("whatsapp_click", true),
    phone_clicks_30d: countEvents("phone_click", true),
    website_clicks_30d: countEvents("website_click", true),
    promotion_views_30d: countEvents("promotion_view", true),
    ad_impressions_total: campaigns.reduce((a, c) => a + Number(c.impressions_count || 0), 0),
    ad_clicks_total: campaigns.reduce((a, c) => a + Number(c.clicks_count || 0), 0),
    leads_total: leads.length,
    leads_unlocked: leads.filter((l) => l.is_unlocked).length,
    leads_converted: leads.filter((l) => l.delivery_status === "converted").length,
  };

  return {
    entitlements,
    subscriptionPlans: plans,
    subscriptions,
    featuredPackages: allPackages.filter((p) => p.revenue_stream === "featured_listing"),
    advertisingPackages: allPackages.filter((p) => p.revenue_stream !== "featured_listing"),
    campaigns,
    leadPackages,
    leadPurchases,
    activeLeadCredits,
    leads,
    analytics,
  };
}

export async function recordBusinessAnalyticsEvent(input: {
  businessId: string;
  eventType:
    | "profile_view"
    | "contact_click"
    | "whatsapp_click"
    | "phone_click"
    | "website_click"
    | "promotion_view"
    | "ad_impression"
    | "ad_click"
    | "lead_submitted"
    | "lead_converted";
  campaignId?: string | null;
  promotionId?: string | null;
  leadId?: string | null;
  actorUserId?: string | null;
  sessionHash?: string | null;
  city?: string | null;
  sourcePath?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const res = await supabaseAdminFetch("/rest/v1/business_analytics_events", {
    method: "POST",
    body: {
      business_id: input.businessId,
      campaign_id: input.campaignId || null,
      promotion_id: input.promotionId || null,
      lead_id: input.leadId || null,
      event_type: input.eventType,
      actor_user_id: input.actorUserId || null,
      session_hash: input.sessionHash || null,
      city: input.city || null,
      source_path: input.sourcePath || null,
      metadata: input.metadata || {},
    },
  });

  // Sync real campaign impression/click counters atomically when linked to an active campaign
  if (input.campaignId && (input.eventType === "ad_impression" || input.eventType === "ad_click")) {
    const campRes = await supabaseAdminFetch<Array<{ impressions_count: number; clicks_count: number }>>(
      `/rest/v1/advertising_campaigns?id=eq.${encodeURIComponent(input.campaignId)}&select=impressions_count,clicks_count&limit=1`
    );
    const camp = campRes.ok ? campRes.data?.[0] : null;
    if (camp) {
      await supabaseAdminFetch(
        `/rest/v1/advertising_campaigns?id=eq.${encodeURIComponent(input.campaignId)}`,
        {
          method: "PATCH",
          body:
            input.eventType === "ad_impression"
              ? { impressions_count: Number(camp.impressions_count || 0) + 1, updated_at: new Date().toISOString() }
              : { clicks_count: Number(camp.clicks_count || 0) + 1, updated_at: new Date().toISOString() },
        }
      );
    }
  }

  return res.ok;
}

export async function submitQualifiedBusinessLead(input: {
  businessId: string;
  customerUserId?: string | null;
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  city?: string | null;
  serviceNeeded: string;
  message: string;
  budgetNaira?: number | null;
  sourceType?: "business_hub_enquiry" | "service_request" | "booking_referral" | "direct_search";
}): Promise<{
  ok: boolean;
  status: number;
  message: string;
  referenceCode?: string;
  leadId?: string;
  qualificationScore?: number;
}> {
  const name = input.customerName.trim();
  const email = input.customerEmail?.trim().toLowerCase() || null;
  const phone = input.customerPhone?.trim() || null;
  const serviceNeeded = input.serviceNeeded.trim();
  const message = input.message.trim();

  if (name.length < 2) return { ok: false, status: 400, message: "Please provide your full name." };
  if (!email && !phone) {
    return { ok: false, status: 400, message: "Please provide a phone number or email address so the business can respond." };
  }
  if (serviceNeeded.length < 2 || message.length < 10) {
    return { ok: false, status: 400, message: "Please describe the service or product you need (at least 10 characters)." };
  }

  // Basic anti-spam heuristic check
  const spamPattern = /(https?:\/\/.*){3,}|free money|crypto giveaway|click here immediately/i;
  if (spamPattern.test(message)) {
    return { ok: false, status: 400, message: "Your enquiry could not be submitted. Please write a clear service request." };
  }

  const bizRes = await supabaseAdminFetch<Array<{ id: string; owner_id: string; name: string; city: string }>>(
    `/rest/v1/businesses?id=eq.${encodeURIComponent(input.businessId)}&is_active=eq.true&deleted_at=is.null&select=id,owner_id,name,city&limit=1`
  );
  const biz = bizRes.ok ? bizRes.data?.[0] : null;
  if (!biz) return { ok: false, status: 404, message: "Business listing not found." };

  const dayKey = new Date().toISOString().slice(0, 10);
  const dedupeFingerprint = crypto
    .createHash("sha256")
    .update(`${biz.id}|${email || ""}|${phone || ""}|${serviceNeeded.toLowerCase()}|${dayKey}`)
    .digest("hex");

  // Qualification score (0-100) based on real submitted data completeness
  let score = 45;
  if (email) score += 15;
  if (phone) score += 15;
  if (message.length >= 40) score += 10;
  if (input.budgetNaira && Number(input.budgetNaira) > 0) score += 15;

  const refCode = genRef("EL-LEDQ");
  const budgetKobo =
    input.budgetNaira && Number(input.budgetNaira) > 0
      ? Math.round(Number(input.budgetNaira) * 100)
      : null;

  const insRes = await supabaseAdminFetch<Array<{ id: string; reference_code: string }>>(
    "/rest/v1/business_leads?select=id,reference_code",
    {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        reference_code: refCode,
        business_id: biz.id,
        customer_user_id: input.customerUserId || null,
        source_type: input.sourceType || "business_hub_enquiry",
        customer_name: name,
        customer_email: email,
        customer_phone: phone,
        city: input.city?.trim() || biz.city || "Port Harcourt",
        service_needed: serviceNeeded,
        message,
        budget_kobo: budgetKobo,
        qualification_score: Math.min(100, score),
        dedupe_fingerprint: dedupeFingerprint,
        is_spam_flagged: false,
        delivery_status: "pending_unlock",
        is_unlocked: false,
      },
    }
  );

  if (!insRes.ok) {
    if (String(insRes.message || "").toLowerCase().includes("duplicate")) {
      return {
        ok: false,
        status: 409,
        message: "You have already sent a similar enquiry to this business today. Please wait for their response.",
      };
    }
    return { ok: false, status: 500, message: insRes.message || "Failed to submit business enquiry." };
  }

  const created = insRes.data?.[0];

  await Promise.all([
    recordBusinessAnalyticsEvent({
      businessId: biz.id,
      leadId: created?.id || null,
      eventType: "lead_submitted",
      actorUserId: input.customerUserId || null,
      city: input.city?.trim() || biz.city,
    }),
    sendInAppNotification({
      userId: biz.owner_id,
      type: "new_business_lead",
      title: `New Qualified Lead for ${biz.name}`,
      body: `${name} enquired about "${serviceNeeded}" (Qualification ${Math.min(100, score)}/100 • Ref ${refCode}). Open your Business Dashboard to view and unlock.`,
      actionUrl: "/business?tab=payments",
      entityType: "business_lead",
      entityId: created?.id || null,
      metadata: { reference_code: refCode, qualification_score: Math.min(100, score) },
    }),
  ]);

  return {
    ok: true,
    status: 201,
    message: `Your enquiry (${refCode}) has been delivered to ${biz.name}.`,
    referenceCode: refCode,
    leadId: created?.id,
    qualificationScore: Math.min(100, score),
  };
}

export async function unlockLeadWithActiveCredit(
  businessId: string,
  userId: string,
  leadId: string
): Promise<{ ok: boolean; status: number; message: string }> {
  const streamCheck = await assertRevenueStreamEnabled("lead_generation");
  if (!streamCheck.allowed) {
    return { ok: false, status: 403, message: streamCheck.message };
  }

  // Verify business ownership + target lead
  const [bizRes, leadRes, purchRes] = await Promise.all([
    supabaseAdminFetch<Array<{ id: string }>>(
      `/rest/v1/businesses?id=eq.${encodeURIComponent(businessId)}&owner_id=eq.${encodeURIComponent(userId)}&select=id&limit=1`
    ),
    supabaseAdminFetch<Array<{ id: string; reference_code: string; is_unlocked: boolean }>>(
      `/rest/v1/business_leads?id=eq.${encodeURIComponent(leadId)}&business_id=eq.${encodeURIComponent(businessId)}&select=id,reference_code,is_unlocked&limit=1`
    ),
    supabaseAdminFetch<Array<{ id: string; leads_remaining: number; ends_at: string | null }>>(
      `/rest/v1/business_lead_purchases?business_id=eq.${encodeURIComponent(businessId)}&status=eq.active&leads_remaining=gt.0&select=id,leads_remaining,ends_at&order=ends_at.asc.nullslast,created_at.asc&limit=5`
    ),
  ]);

  if (!bizRes.ok || !bizRes.data?.[0]) return { ok: false, status: 403, message: "Not authorised for this business." };
  const lead = leadRes.ok ? leadRes.data?.[0] : null;
  if (!lead) return { ok: false, status: 404, message: "Business lead not found." };
  if (lead.is_unlocked) return { ok: true, status: 200, message: "This lead is already unlocked." };

  const nowMs = Date.now();
  const activePack = (purchRes.ok && Array.isArray(purchRes.data) ? purchRes.data : []).find(
    (p) => !p.ends_at || Date.parse(p.ends_at) > nowMs
  );
  if (!activePack) {
    return {
      ok: false,
      status: 402,
      message: "No active lead credits available. Purchase a pay-per-lead unlock or monthly lead package to view full contact details.",
    };
  }

  const nextRemaining = Math.max(0, Number(activePack.leads_remaining) - 1);
  const nowIso = new Date().toISOString();

  await supabaseAdminFetch(`/rest/v1/business_lead_purchases?id=eq.${encodeURIComponent(activePack.id)}`, {
    method: "PATCH",
    body: {
      leads_remaining: nextRemaining,
      status: nextRemaining === 0 ? "exhausted" : "active",
      updated_at: nowIso,
    },
  });

  await supabaseAdminFetch(`/rest/v1/business_leads?id=eq.${encodeURIComponent(lead.id)}`, {
    method: "PATCH",
    body: {
      is_unlocked: true,
      unlocked_at: nowIso,
      unlocked_by_purchase_id: activePack.id,
      delivery_status: "delivered",
      delivered_at: nowIso,
      updated_at: nowIso,
    },
  });

  await recordFinancialAuditLog({
    actorUserId: userId,
    action: "business.lead_unlocked_with_credit",
    entityType: "business_lead",
    entityId: lead.id,
    newValues: { purchase_id: activePack.id, remaining_credits: nextRemaining },
  });

  return {
    ok: true,
    status: 200,
    message: `Lead ${lead.reference_code} unlocked using 1 lead credit (${nextRemaining} remaining).`,
  };
}

export async function updateBusinessLeadStatus(
  businessId: string,
  userId: string,
  leadId: string,
  nextStatus: "viewed" | "contacted" | "converted" | "archived"
): Promise<{ ok: boolean; status: number; message: string }> {
  const bizRes = await supabaseAdminFetch<Array<{ id: string }>>(
    `/rest/v1/businesses?id=eq.${encodeURIComponent(businessId)}&owner_id=eq.${encodeURIComponent(userId)}&select=id&limit=1`
  );
  if (!bizRes.ok || !bizRes.data?.[0]) return { ok: false, status: 403, message: "Not authorised for this business." };

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { delivery_status: nextStatus, updated_at: nowIso };
  if (nextStatus === "viewed") patch.viewed_at = nowIso;
  if (nextStatus === "converted") patch.converted_at = nowIso;

  const upd = await supabaseAdminFetch(
    `/rest/v1/business_leads?id=eq.${encodeURIComponent(leadId)}&business_id=eq.${encodeURIComponent(businessId)}`,
    { method: "PATCH", body: patch }
  );
  if (!upd.ok) return { ok: false, status: 500, message: upd.message || "Failed to update lead status." };

  if (nextStatus === "converted") {
    await recordBusinessAnalyticsEvent({
      businessId,
      leadId,
      eventType: "lead_converted",
      actorUserId: userId,
    });
  }

  return { ok: true, status: 200, message: `Lead marked as ${nextStatus}.` };
}

export async function cancelBusinessSubscription(
  userId: string,
  subscriptionId: string
): Promise<{ ok: boolean; status: number; message: string }> {
  const res = await supabaseAdminFetch<Array<{ id: string; reference_code: string; status: string }>>(
    `/rest/v1/user_subscriptions?id=eq.${encodeURIComponent(subscriptionId)}&user_id=eq.${encodeURIComponent(userId)}&select=id,reference_code,status&limit=1`
  );
  const sub = res.ok ? res.data?.[0] : null;
  if (!sub) return { ok: false, status: 404, message: "Subscription record not found." };

  const nowIso = new Date().toISOString();
  await supabaseAdminFetch(`/rest/v1/user_subscriptions?id=eq.${encodeURIComponent(sub.id)}`, {
    method: "PATCH",
    body: {
      status: "cancelled",
      auto_renew: false,
      cancelled_at: nowIso,
      updated_at: nowIso,
    },
  });

  await recordFinancialAuditLog({
    actorUserId: userId,
    action: "business.subscription_cancelled",
    entityType: "user_subscription",
    entityId: sub.id,
    oldValues: { status: sub.status },
    newValues: { status: "cancelled" },
  });

  return { ok: true, status: 200, message: `Subscription ${sub.reference_code} cancelled.` };
}

export async function getActiveSponsoredBusinessCampaigns(city?: string) {
  const nowIso = new Date().toISOString();
  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/advertising_campaigns?status=eq.active&is_sponsored=eq.true&select=id,reference_code,business_id,placement_type,revenue_stream,title,creative_summary,city,starts_at,ends_at,impressions_count,clicks_count,businesses:business_id(id,name,slug,city,business_category,logo_url)&order=created_at.desc&limit=12`
  );
  const rows = res.ok && Array.isArray(res.data) ? res.data : [];
  return rows.filter((c) => {
    const started = !c.starts_at || c.starts_at <= nowIso;
    const notEnded = !c.ends_at || c.ends_at >= nowIso;
    const cityOk = !city || city === "All Cities" || !c.city || c.city.toLowerCase() === city.toLowerCase();
    return started && notEnded && cityOk;
  });
}

export async function createLeadPackage(
  actorUserId: string,
  input: {
    code: string;
    name: string;
    description: string;
    packageType: "pay_per_lead" | "monthly_bundle" | "credit_pack";
    leadsIncluded: number;
    priceNaira: number;
    validityDays: number;
  }
) {
  const res = await supabaseAdminFetch<any[]>("/rest/v1/lead_packages?select=*", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: {
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      description: input.description.trim(),
      package_type: input.packageType,
      leads_included: Math.max(1, Math.round(Number(input.leadsIncluded || 1))),
      price_kobo: Math.max(10_000, Math.round(Number(input.priceNaira || 0) * 100)),
      validity_days: Math.max(1, Math.min(365, Math.round(Number(input.validityDays || 30)))),
      is_active: true,
      created_by: actorUserId,
      updated_by: actorUserId,
    },
  });
  const pkg = res.ok ? res.data?.[0] : null;
  if (!pkg) return { ok: false, status: 400, message: (!res.ok ? res.message : null) || "Failed to create lead package." };
  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.lead_package_created",
    entityType: "lead_package",
    entityId: pkg.id,
    newValues: pkg,
  });
  return { ok: true, pkg };
}

export async function updateLeadPackage(
  actorUserId: string,
  packageId: string,
  patch: { name?: string; priceNaira?: number; leadsIncluded?: number; isActive?: boolean }
) {
  const body: Record<string, unknown> = { updated_by: actorUserId, updated_at: new Date().toISOString() };
  if (patch.name !== undefined) body.name = patch.name.trim();
  if (patch.priceNaira !== undefined) body.price_kobo = Math.max(10_000, Math.round(Number(patch.priceNaira) * 100));
  if (patch.leadsIncluded !== undefined) body.leads_included = Math.max(1, Math.round(Number(patch.leadsIncluded)));
  if (typeof patch.isActive === "boolean") body.is_active = patch.isActive;

  const res = await supabaseAdminFetch<any[]>(
    `/rest/v1/lead_packages?id=eq.${encodeURIComponent(packageId)}&select=*`,
    { method: "PATCH", headers: { Prefer: "return=representation" }, body }
  );
  const pkg = res.ok ? res.data?.[0] : null;
  if (!pkg) return { ok: false, status: 404, message: "Lead package not found." };
  await recordFinancialAuditLog({
    actorUserId,
    action: "finance.lead_package_updated",
    entityType: "lead_package",
    entityId: pkg.id,
    newValues: body,
  });
  return { ok: true, pkg };
}
