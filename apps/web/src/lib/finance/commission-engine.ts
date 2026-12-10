/**
 * EasyLife Central Commission Calculation Engine (Stage 2)
 *
 * ONE single authoritative commission engine serving:
 * - Booking payment processing
 * - Professional earnings & wallet credits
 * - Admin Revenue & Monetisation reporting
 * - Refund & commission reversals
 *
 * Precedence (resolved server-side via PostgreSQL `resolve_applicable_commission`):
 *   1. Active professional-specific override
 *   2. Active service-specific rule (+ city match first)
 *   3. Active category-specific rule (+ city match first)
 *   4. Active city-level rule
 *   5. Active global commission_settings rule
 *   6. Service / Category default_commission_bps
 *   7. Configurable platform_settings (`marketplace.default_commission_bps`, initial 10%)
 *
 * Never hardcodes commission rates in application logic.
 * Completed bookings preserve their frozen commission snapshot permanently.
 */

import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { validatePositiveKobo } from "./accounting-rules";
import type { CommissionCalculationInput, CommissionCalculationResult } from "./types";

interface RpcCommissionRow {
  commission_setting_id: string | null;
  commission_bps: number;
  flat_fee_kobo: number | string;
  commission_kobo: number | string;
  professional_net_kobo: number | string;
  rule_source: string;
}

export async function resolveBookingCommission(
  input: CommissionCalculationInput
): Promise<CommissionCalculationResult> {
  const gross = validatePositiveKobo(input.grossAmountKobo, "grossAmountKobo");

  const res = await supabaseAdminFetch<RpcCommissionRow[]>(
    "/rest/v1/rpc/resolve_applicable_commission",
    {
      method: "POST",
      body: {
        p_gross_amount_kobo: gross,
        p_professional_id: input.professionalId || null,
        p_service_id: input.serviceId || null,
        p_category_id: input.categoryId || null,
        p_city: input.city || null,
      },
    }
  );

  if (!res.ok) {
    throw new Error(res.message || "Failed to resolve applicable booking commission.");
  }

  const row = Array.isArray(res.data) ? res.data[0] : undefined;
  if (!row) {
    throw new Error("Commission engine returned no applicable rule.");
  }

  return {
    commissionSettingId: row.commission_setting_id || null,
    commissionBps: Number(row.commission_bps),
    flatFeeKobo: Number(row.flat_fee_kobo || 0),
    commissionKobo: Number(row.commission_kobo),
    professionalNetKobo: Number(row.professional_net_kobo),
    grossAmountKobo: gross,
    ruleSource: row.rule_source,
  };
}

export interface CommissionRuleRecord {
  id: string;
  professional_id: string | null;
  service_id: string | null;
  category_id: string | null;
  city: string | null;
  rule_label: string | null;
  commission_bps: number;
  flat_fee_kobo: number;
  currency_code: string;
  effective_from: string;
  effective_to: string | null;
  is_active: boolean;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export async function listActiveCommissionRules(): Promise<CommissionRuleRecord[]> {
  const res = await supabaseAdminFetch<CommissionRuleRecord[]>(
    "/rest/v1/commission_settings?is_active=eq.true&order=created_at.desc&select=*"
  );

  if (!res.ok || !Array.isArray(res.data)) {
    return [];
  }

  return res.data.map((r) => ({
    ...r,
    commission_bps: Number(r.commission_bps),
    flat_fee_kobo: Number(r.flat_fee_kobo || 0),
  }));
}
