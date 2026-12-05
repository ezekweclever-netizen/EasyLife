import { NextRequest, NextResponse } from "next/server";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { getVerificationPricingConfigs } from "@/lib/verification/verification-service";
import type {
  VerificationApplicationRecord,
  VerificationPaymentRecord,
  VerificationStatusHistoryRecord,
} from "@easylife/shared-types";

export async function GET(req: NextRequest) {
  const adminCheck = await verifyAdminSession();
  if (!adminCheck.ok) {
    return NextResponse.json(
      {
        ok: false,
        error:
          adminCheck.reason === "unauthenticated"
            ? "Authentication required."
            : "Administrator access required.",
      },
      { status: adminCheck.reason === "unauthenticated" ? 401 : 403 }
    );
  }

  const sp = req.nextUrl.searchParams;
  const category = sp.get("category")?.trim();
  const status = sp.get("status")?.trim();
  const paymentStatus = sp.get("paymentStatus")?.trim();
  const search = sp.get("search")?.trim().toLowerCase() || "";
  const dateFrom = sp.get("dateFrom")?.trim() || "";
  const dateTo = sp.get("dateTo")?.trim() || "";
  const limit = Math.min(Math.max(parseInt(sp.get("limit") || "150", 10) || 150, 1), 300);

  const filters = ["order=created_at.desc", `limit=${limit}`];
  if (category && ["professional", "business", "employer"].includes(category)) {
    filters.push(`category=eq.${encodeURIComponent(category)}`);
  }
  if (
    status &&
    [
      "not_applied",
      "awaiting_payment",
      "payment_failed",
      "under_review",
      "additional_info_required",
      "approved",
      "rejected",
      "expired",
      "suspended",
      "revoked",
    ].includes(status)
  ) {
    filters.push(`status=eq.${encodeURIComponent(status)}`);
  }
  if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    filters.push(`created_at=gte.${encodeURIComponent(`${dateFrom}T00:00:00Z`)}`);
  }
  if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    filters.push(`created_at=lte.${encodeURIComponent(`${dateTo}T23:59:59.999Z`)}`);
  }

  const [appsRes, paymentsRes, historyRes, pricingConfigs] = await Promise.all([
    supabaseAdminFetch<
      Array<
        VerificationApplicationRecord & {
          applicant?: {
            id: string;
            email: string;
            full_name: string | null;
            primary_role: string;
            city?: string | null;
          } | null;
        }
      >
    >(
      `/rest/v1/verification_applications?${filters.join("&")}&select=*,applicant:profiles!verification_applications_user_id_fkey(id,email,full_name,primary_role,city)`
    ),
    supabaseAdminFetch<VerificationPaymentRecord[]>(
      "/rest/v1/verification_payments?order=created_at.desc&limit=500&select=*"
    ),
    supabaseAdminFetch<VerificationStatusHistoryRecord[]>(
      "/rest/v1/verification_status_history?order=created_at.desc&limit=500&select=*"
    ),
    getVerificationPricingConfigs(),
  ]);

  let applications = appsRes.ok && Array.isArray(appsRes.data) ? appsRes.data : [];
  const allPayments = paymentsRes.ok && Array.isArray(paymentsRes.data) ? paymentsRes.data : [];
  const allHistory = historyRes.ok && Array.isArray(historyRes.data) ? historyRes.data : [];

  const paymentsByApp = new Map<string, VerificationPaymentRecord[]>();
  for (const p of allPayments) {
    const list = paymentsByApp.get(p.application_id) || [];
    list.push(p);
    paymentsByApp.set(p.application_id, list);
  }

  const historyByApp = new Map<string, VerificationStatusHistoryRecord[]>();
  for (const h of allHistory) {
    const list = historyByApp.get(h.application_id) || [];
    list.push(h);
    historyByApp.set(h.application_id, list);
  }

  const enriched = applications
    .map((app) => {
      const appPayments = paymentsByApp.get(app.id) || [];
      const appHistory = historyByApp.get(app.id) || [];
      const latestPayment = appPayments[0] || null;
      return {
        ...app,
        latest_payment: latestPayment,
        payments: appPayments,
        history: appHistory,
      };
    })
    .filter((app) => {
      if (paymentStatus && paymentStatus !== "all") {
        const latestStatus = app.latest_payment?.status || "none";
        if (latestStatus !== paymentStatus) return false;
      }
      if (search) {
        const hay = [
          app.reference_code,
          app.applicant?.full_name || "",
          app.applicant?.email || "",
          app.applicant?.city || "",
          app.category,
          app.latest_payment?.reference || "",
          ...app.payments.map((p) => p.reference),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

  const successfulPayments = allPayments.filter(
    (p) => p.status === "success" && typeof p.paid_amount_kobo === "number"
  );
  const totalRevenueKobo = successfulPayments.reduce(
    (sum, p) => sum + Number(p.paid_amount_kobo || 0),
    0
  );
  const revenueByCategoryKobo = {
    professional: successfulPayments
      .filter((p) => p.category === "professional")
      .reduce((s, p) => s + Number(p.paid_amount_kobo || 0), 0),
    business: successfulPayments
      .filter((p) => p.category === "business")
      .reduce((s, p) => s + Number(p.paid_amount_kobo || 0), 0),
    employer: successfulPayments
      .filter((p) => p.category === "employer")
      .reduce((s, p) => s + Number(p.paid_amount_kobo || 0), 0),
  };

  return NextResponse.json(
    {
      ok: true,
      applications: enriched,
      payments: allPayments,
      pricingConfigs,
      summary: {
        totalApplications: enriched.length,
        awaitingReview: enriched.filter((a) => a.status === "under_review").length,
        additionalInfoRequired: enriched.filter((a) => a.status === "additional_info_required")
          .length,
        approvedActive: enriched.filter((a) => a.status === "approved" && a.is_badge_active)
          .length,
        renewalsCount: enriched.filter((a) => a.is_renewal).length,
        totalRevenueKobo,
        totalRevenueNaira: Math.round(totalRevenueKobo / 100),
        revenueByCategoryNaira: {
          professional: Math.round(revenueByCategoryKobo.professional / 100),
          business: Math.round(revenueByCategoryKobo.business / 100),
          employer: Math.round(revenueByCategoryKobo.employer / 100),
        },
      },
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
