import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { paystackService } from "@/lib/payments/paystack-service";
import {
  assertStreamForMonetisationCheckout,
  type ControlledRevenueStreamKey,
} from "@/lib/finance";

/**
 * Shared server-side Monetisation Checkout Endpoint (Stage 5).
 * Handles: Subscriptions (Pro/Business/Employer), Advertising Campaigns,
 * Paid Job Posting Packages, and Premium Tools.
 *
 * Security:
 * - ALWAYS loads price strictly from DB (never trusts client-submitted amounts)
 * - ALWAYS checks Super Admin Revenue Stream Control (`assertStreamForMonetisationCheckout`)
 * - Routes through the ONE shared PaystackPaymentService + central financial ledger.
 */
export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const kind = String(body.kind || "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");

  if (kind === "subscription") {
    const planId = String(body.planId || "");
    const billingCycle = body.billingCycle === "annual" ? "annual" : "monthly";

    const planRes = await supabaseAdminFetch<any[]>(
      `/rest/v1/subscription_plans?id=eq.${encodeURIComponent(planId)}&is_active=eq.true&select=*&limit=1`
    );
    const plan = planRes.ok ? planRes.data?.[0] : null;
    if (!plan) return NextResponse.json({ error: "Active subscription plan not found." }, { status: 404 });

    const streamKey = `${plan.audience}_subscription` as ControlledRevenueStreamKey;
    const streamCheck = await assertStreamForMonetisationCheckout(streamKey);
    if (!streamCheck.allowed) {
      return NextResponse.json(
        { error: streamCheck.message, code: streamCheck.code },
        { status: 403 }
      );
    }

    const amountKobo = Number(
      billingCycle === "annual" ? plan.annual_price_kobo : plan.monthly_price_kobo
    );
    if (amountKobo <= 0) {
      return NextResponse.json({ error: "Free plans do not require Paystack checkout." }, { status: 400 });
    }

    const refCode = `EL-SUB-${datePart}-${rand}`;
    const subRes = await supabaseAdminFetch<any[]>("/rest/v1/user_subscriptions?select=id", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        reference_code: refCode,
        user_id: auth.user.id,
        audience: plan.audience,
        plan_id: plan.id,
        billing_cycle: billingCycle,
        status: "pending_payment",
        amount_kobo: amountKobo,
        currency_code: "NGN",
      },
    });
    const subId = subRes.ok ? subRes.data?.[0]?.id : null;
    if (!subId) return NextResponse.json({ error: "Failed to initialize subscription record." }, { status: 500 });

    const init = await paystackService.initializePayment({
      userId: auth.user.id,
      userEmail: auth.user.email || "user@easylife.ng",
      amountNaira: amountKobo / 100,
      revenueStream: streamKey,
      callbackUrl: typeof body.callbackUrl === "string" ? body.callbackUrl : undefined,
      metadata: {
        revenue_stream: streamKey,
        source_entity_type: "subscription",
        source_entity_id: subId,
        plan_id: plan.id,
        billing_cycle: billingCycle,
      },
    });

    return NextResponse.json(init, { status: init.success ? 200 : 400 });
  }

  if (kind === "advertising") {
    const streamCheck = await assertStreamForMonetisationCheckout("advertising");
    if (!streamCheck.allowed) {
      return NextResponse.json({ error: streamCheck.message, code: streamCheck.code }, { status: 403 });
    }

    const packageId = String(body.packageId || "");
    const title = String(body.title || "").trim();
    if (!title) return NextResponse.json({ error: "Campaign title is required." }, { status: 400 });

    const pkgRes = await supabaseAdminFetch<any[]>(
      `/rest/v1/advertising_packages?id=eq.${encodeURIComponent(packageId)}&is_active=eq.true&select=*&limit=1`
    );
    const pkg = pkgRes.ok ? pkgRes.data?.[0] : null;
    if (!pkg) return NextResponse.json({ error: "Active advertising package not found." }, { status: 404 });

    const refCode = `EL-ADV-${datePart}-${rand}`;
    const campRes = await supabaseAdminFetch<any[]>("/rest/v1/advertising_campaigns?select=id", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        reference_code: refCode,
        package_id: pkg.id,
        user_id: auth.user.id,
        placement_type: pkg.placement_type,
        entity_type: typeof body.entityType === "string" ? body.entityType : null,
        entity_id: typeof body.entityId === "string" ? body.entityId : null,
        title,
        creative_summary: typeof body.creativeSummary === "string" ? body.creativeSummary.trim() : null,
        status: "pending_payment",
        amount_kobo: Number(pkg.price_kobo),
        is_sponsored: true,
      },
    });
    const campId = campRes.ok ? campRes.data?.[0]?.id : null;
    if (!campId) return NextResponse.json({ error: "Failed to initialize advertising campaign." }, { status: 500 });

    const init = await paystackService.initializePayment({
      userId: auth.user.id,
      userEmail: auth.user.email || "user@easylife.ng",
      amountNaira: Number(pkg.price_kobo) / 100,
      revenueStream: "advertising",
      callbackUrl: typeof body.callbackUrl === "string" ? body.callbackUrl : undefined,
      metadata: {
        revenue_stream: "advertising",
        source_entity_type: "advertising_campaign",
        source_entity_id: campId,
        package_id: pkg.id,
      },
    });

    return NextResponse.json(init, { status: init.success ? 200 : 400 });
  }

  if (kind === "job_posting") {
    const streamCheck = await assertStreamForMonetisationCheckout("job_posting");
    if (!streamCheck.allowed) {
      return NextResponse.json({ error: streamCheck.message, code: streamCheck.code }, { status: 403 });
    }

    const packageId = String(body.packageId || "");
    const vacancyId = String(body.vacancyId || "");

    const [pkgRes, jobRes] = await Promise.all([
      supabaseAdminFetch<any[]>(
        `/rest/v1/job_posting_packages?id=eq.${encodeURIComponent(packageId)}&is_active=eq.true&select=*&limit=1`
      ),
      supabaseAdminFetch<any[]>(
        `/rest/v1/job_vacancies?id=eq.${encodeURIComponent(vacancyId)}&posted_by=eq.${encodeURIComponent(auth.user.id)}&select=id,title&limit=1`
      ),
    ]);

    const pkg = pkgRes.ok ? pkgRes.data?.[0] : null;
    const job = jobRes.ok ? jobRes.data?.[0] : null;
    if (!pkg) return NextResponse.json({ error: "Active job posting package not found." }, { status: 404 });
    if (!job) return NextResponse.json({ error: "Job vacancy not found or not owned by you." }, { status: 404 });

    await supabaseAdminFetch(`/rest/v1/job_vacancies?id=eq.${encodeURIComponent(job.id)}`, {
      method: "PATCH",
      body: {
        posting_tier: pkg.tier,
        package_id: pkg.id,
        payment_status: "pending",
        updated_at: new Date().toISOString(),
      },
    });

    const init = await paystackService.initializePayment({
      userId: auth.user.id,
      userEmail: auth.user.email || "user@easylife.ng",
      amountNaira: Number(pkg.price_kobo) / 100,
      revenueStream: "job_posting",
      callbackUrl: typeof body.callbackUrl === "string" ? body.callbackUrl : undefined,
      metadata: {
        revenue_stream: "job_posting",
        source_entity_type: "job_vacancy",
        source_entity_id: job.id,
        package_id: pkg.id,
        duration_days: pkg.duration_days,
        featured_boost: pkg.featured_boost,
      },
    });

    return NextResponse.json(init, { status: init.success ? 200 : 400 });
  }

  if (kind === "premium_tool") {
    const streamCheck = await assertStreamForMonetisationCheckout("premium_tools");
    if (!streamCheck.allowed) {
      return NextResponse.json({ error: streamCheck.message, code: streamCheck.code }, { status: 403 });
    }

    const productId = String(body.productId || "");
    const prodRes = await supabaseAdminFetch<any[]>(
      `/rest/v1/premium_tool_products?id=eq.${encodeURIComponent(productId)}&is_active=eq.true&select=*&limit=1`
    );
    const prod = prodRes.ok ? prodRes.data?.[0] : null;
    if (!prod) return NextResponse.json({ error: "Active premium tool product not found." }, { status: 404 });

    const refCode = `EL-TPL-${datePart}-${rand}`;
    const purchRes = await supabaseAdminFetch<any[]>("/rest/v1/premium_tool_purchases?select=id", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        reference_code: refCode,
        product_id: prod.id,
        user_id: auth.user.id,
        status: "pending_payment",
        amount_kobo: Number(prod.price_kobo),
        credits_remaining: Number(prod.credits_included || 0),
      },
    });
    const purchId = purchRes.ok ? purchRes.data?.[0]?.id : null;
    if (!purchId) return NextResponse.json({ error: "Failed to initialize premium tool purchase." }, { status: 500 });

    const init = await paystackService.initializePayment({
      userId: auth.user.id,
      userEmail: auth.user.email || "user@easylife.ng",
      amountNaira: Number(prod.price_kobo) / 100,
      revenueStream: "premium_tools",
      callbackUrl: typeof body.callbackUrl === "string" ? body.callbackUrl : undefined,
      metadata: {
        revenue_stream: "premium_tools",
        source_entity_type: "premium_tool_purchase",
        source_entity_id: purchId,
        product_id: prod.id,
      },
    });

    return NextResponse.json(init, { status: init.success ? 200 : 400 });
  }

  return NextResponse.json({ error: `Unsupported checkout kind: ${kind}` }, { status: 400 });
}
