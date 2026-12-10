import { NextRequest, NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import {
  approveOperatingExpense,
  createAdvertisingPackage,
  createOperatingExpense,
  createPremiumToolProduct,
  createSubscriptionPlan,
  getFinanceHubSnapshot,
  moderateAdvertisingCampaign,
  processAdminRefund,
  saveCommissionRule,
  toggleJobFeaturedPromotion,
  updateAdvertisingPackage,
  updateJobPostingPackage,
  updatePremiumToolProduct,
  updateSubscriptionPlan,
} from "@/lib/finance";

export async function GET(req: NextRequest) {
  const perm = await requireAdminPermission("finance_transactions", "read");
  if (!perm.ok) {
    const reportPerm = await requireAdminPermission("financial_reports", "read");
    if (!reportPerm.ok) {
      return NextResponse.json({ error: perm.message }, { status: perm.status });
    }
  }

  const { searchParams } = new URL(req.url);
  const startAt = searchParams.get("startAt") || null;
  const endAt = searchParams.get("endAt") || null;

  const snapshot = await getFinanceHubSnapshot({ startAt, endAt });
  return NextResponse.json({ ok: true, ...snapshot }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const action = String(body.action || "");

  if (action === "save_commission_rule") {
    const perm = await requireAdminPermission("finance_transactions", "edit");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await saveCommissionRule(perm.admin.user.id, {
      professionalId: typeof body.professionalId === "string" ? body.professionalId : null,
      serviceId: typeof body.serviceId === "string" ? body.serviceId : null,
      categoryId: typeof body.categoryId === "string" ? body.categoryId : null,
      city: typeof body.city === "string" ? body.city : null,
      ruleLabel: typeof body.ruleLabel === "string" ? body.ruleLabel : null,
      commissionBps: Number(body.commissionBps),
      flatFeeKobo: Number(body.flatFeeKobo || 0),
      isActive: body.isActive !== false,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : res.status || 400 });
  }

  if (action === "create_subscription_plan") {
    const perm = await requireAdminPermission("subscriptions", "create");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await createSubscriptionPlan(perm.admin.user.id, {
      code: String(body.code || ""),
      audience: String(body.audience || "") as any,
      tierSlug: String(body.tierSlug || "starter") as any,
      name: String(body.name || ""),
      description: String(body.description || ""),
      monthlyPriceNaira: Number(body.monthlyPriceNaira || 0),
      annualPriceNaira: Number(body.annualPriceNaira || 0),
      benefits: Array.isArray(body.benefits) ? body.benefits.map(String) : [],
    });
    return NextResponse.json(res, { status: res.ok ? 201 : res.status || 400 });
  }

  if (action === "update_subscription_plan") {
    const perm = await requireAdminPermission("subscriptions", "edit");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await updateSubscriptionPlan(perm.admin.user.id, String(body.planId || ""), {
      name: typeof body.name === "string" ? body.name : undefined,
      description: typeof body.description === "string" ? body.description : undefined,
      monthlyPriceNaira: body.monthlyPriceNaira !== undefined ? Number(body.monthlyPriceNaira) : undefined,
      annualPriceNaira: body.annualPriceNaira !== undefined ? Number(body.annualPriceNaira) : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : res.status || 400 });
  }

  if (action === "create_ad_package") {
    const perm = await requireAdminPermission("content_marketing", "create");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await createAdvertisingPackage(perm.admin.user.id, {
      code: String(body.code || ""),
      placementType: String(body.placementType || "featured_professional"),
      name: String(body.name || ""),
      description: String(body.description || ""),
      priceNaira: Number(body.priceNaira || 0),
      durationDays: Number(body.durationDays || 7),
    });
    return NextResponse.json(res, { status: res.ok ? 201 : res.status || 400 });
  }

  if (action === "update_ad_package") {
    const perm = await requireAdminPermission("content_marketing", "edit");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await updateAdvertisingPackage(perm.admin.user.id, String(body.packageId || ""), {
      name: typeof body.name === "string" ? body.name : undefined,
      priceNaira: body.priceNaira !== undefined ? Number(body.priceNaira) : undefined,
      durationDays: body.durationDays !== undefined ? Number(body.durationDays) : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : res.status || 400 });
  }

  if (action === "moderate_ad_campaign") {
    const perm = await requireAdminPermission("content_marketing", "approve");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await moderateAdvertisingCampaign(perm.admin.user.id, String(body.campaignId || ""), {
      status: String(body.status || "active") as any,
      reason: typeof body.reason === "string" ? body.reason : undefined,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : res.status || 400 });
  }

  if (action === "update_job_package") {
    const perm = await requireAdminPermission("jobs", "edit");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await updateJobPostingPackage(perm.admin.user.id, String(body.packageId || ""), {
      name: typeof body.name === "string" ? body.name : undefined,
      priceNaira: body.priceNaira !== undefined ? Number(body.priceNaira) : undefined,
      durationDays: body.durationDays !== undefined ? Number(body.durationDays) : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : res.status || 400 });
  }

  if (action === "toggle_job_featured") {
    const perm = await requireAdminPermission("jobs", "approve");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await toggleJobFeaturedPromotion(
      perm.admin.user.id,
      String(body.vacancyId || ""),
      Boolean(body.isFeatured),
      Number(body.durationDays || 30)
    );
    return NextResponse.json(res, { status: res.ok ? 200 : res.status || 400 });
  }

  if (action === "create_tool_product") {
    const perm = await requireAdminPermission("finance_transactions", "edit");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await createPremiumToolProduct(perm.admin.user.id, {
      code: String(body.code || ""),
      toolSlug: String(body.toolSlug || "invoice_templates"),
      name: String(body.name || ""),
      description: String(body.description || ""),
      pricingModel: String(body.pricingModel || "one_time") as any,
      priceNaira: Number(body.priceNaira || 0),
      creditsIncluded: Number(body.creditsIncluded || 0),
    });
    return NextResponse.json(res, { status: res.ok ? 201 : res.status || 400 });
  }

  if (action === "update_tool_product") {
    const perm = await requireAdminPermission("finance_transactions", "edit");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await updatePremiumToolProduct(perm.admin.user.id, String(body.productId || ""), {
      name: typeof body.name === "string" ? body.name : undefined,
      priceNaira: body.priceNaira !== undefined ? Number(body.priceNaira) : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : res.status || 400 });
  }

  if (action === "create_expense") {
    const perm = await requireAdminPermission("expenses", "create");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const canApprove = Boolean(perm.admin.permissions.expenses?.approve);
    const res = await createOperatingExpense(perm.admin.user.id, {
      title: String(body.title || ""),
      category: String(body.category || "operations"),
      vendorName: typeof body.vendorName === "string" ? body.vendorName : undefined,
      amountNaira: Number(body.amountNaira || 0),
      expenseDate: typeof body.expenseDate === "string" ? body.expenseDate : undefined,
      receiptUrl: typeof body.receiptUrl === "string" ? body.receiptUrl : undefined,
      notes: typeof body.notes === "string" ? body.notes : undefined,
      autoApprove: Boolean(body.autoApprove && canApprove),
    });
    return NextResponse.json(res, { status: res.ok ? 201 : res.status || 400 });
  }

  if (action === "approve_expense") {
    const perm = await requireAdminPermission("expenses", "approve");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await approveOperatingExpense(perm.admin.user.id, String(body.expenseId || ""));
    return NextResponse.json(res, { status: res.ok ? 200 : res.status || 400 });
  }

  if (action === "process_refund") {
    const perm = await requireAdminPermission("refunds", "approve");
    if (!perm.ok) return NextResponse.json({ error: perm.message }, { status: perm.status });
    const res = await processAdminRefund(perm.admin.user.id, {
      paymentTransactionId: String(body.paymentTransactionId || ""),
      amountNaira: Number(body.amountNaira || 0),
      reason: String(body.reason || ""),
      disputeId: typeof body.disputeId === "string" ? body.disputeId : null,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : res.status || 400 });
  }

  return NextResponse.json({ error: `Unsupported finance action: ${action}` }, { status: 400 });
}
