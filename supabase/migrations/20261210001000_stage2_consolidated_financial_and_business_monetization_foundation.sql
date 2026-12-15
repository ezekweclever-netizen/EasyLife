-- ============================================================================
-- EasyLife Stage 2: Shared Financial Foundation & Business Monetization DB Consolidation
--
-- Principles:
-- - REUSE first: extends existing `revenue_stream_controls`, `financial_ledger_entries`,
--   `payment_transactions`, `subscription_plans`, `user_subscriptions`,
--   `advertising_packages`, and `advertising_campaigns` in place.
-- - Creates ONLY 4 justified new tables (`lead_packages`, `business_leads`,
--   `business_lead_purchases`, `business_analytics_events`) — zero duplicate wallets,
--   ledgers, payment tables, subscriptions, bank accounts, or audit logs.
-- - Preserves 100% escrow-free immediate settlement (`available_balance_kobo`,
--   `pending_balance_kobo = 0`), zero dispute-resolution tables/workflows,
--   and excludes Corporate Contract Revenue Management.
-- - 100% idempotent & backward-compatible; preserves all historical records.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CENTRALIZED REVENUE STREAM CONTROLS (ALL 12 PLATFORM REVENUE SOURCES)
-- ----------------------------------------------------------------------------

ALTER TABLE public.revenue_stream_controls
  DROP CONSTRAINT IF EXISTS revenue_stream_controls_stream_key_check;

ALTER TABLE public.revenue_stream_controls
  ADD CONSTRAINT revenue_stream_controls_stream_key_check
  CHECK (stream_key IN (
    'booking_commission',
    'direct_payment_commission',
    'professional_subscription',
    'business_subscription',
    'employer_subscription',
    'verification_payment',
    'featured_listing',
    'advertising',
    'lead_generation',
    'job_posting',
    'premium_tools',
    'marketplace_rental_commission'
  ));

INSERT INTO public.revenue_stream_controls (
  stream_key, display_name, description, is_enabled, disabled_message, in_flight_validity_hours, display_order
) VALUES
  (
    'direct_payment_commission',
    'Direct-Payment Booking Commissions',
    'Controls EasyLife commission obligations and wallet deductions on direct customer-to-professional cash, transfer, and POS bookings. Pausing waives new direct-payment commissions without disrupting bookings.',
    true,
    'Direct-payment booking commission charges are temporarily paused by EasyLife administration.',
    24,
    2
  ),
  (
    'featured_listing',
    'Featured Listings & Sponsored Placements',
    'Controls paid featured business, category, location, service, product, and search placements across EasyLife.',
    true,
    'Featured listing promotions are temporarily paused by EasyLife administration.',
    24,
    7
  ),
  (
    'lead_generation',
    'Business Lead Generation & Lead Packages',
    'Controls pay-per-lead unlocks, monthly qualified lead packages, and verified lead-referral monetization.',
    true,
    'Business lead packages and pay-per-lead purchases are temporarily paused by EasyLife administration.',
    24,
    9
  ),
  (
    'marketplace_rental_commission',
    'Property & Equipment Rental / Marketplace Commissions',
    'Centralized control gate for any future approved property-service, equipment rental, or marketplace commission stream. Paused by default in compliance with EasyLife platform listing policy.',
    false,
    'Property and equipment rental marketplace monetization is currently unavailable.',
    24,
    12
  )
ON CONFLICT (stream_key) DO NOTHING;

-- Normalize display ordering cleanly without modifying any existing is_enabled states
UPDATE public.revenue_stream_controls SET display_order = 1 WHERE stream_key = 'booking_commission';
UPDATE public.revenue_stream_controls SET display_order = 2 WHERE stream_key = 'direct_payment_commission';
UPDATE public.revenue_stream_controls SET display_order = 3 WHERE stream_key = 'professional_subscription';
UPDATE public.revenue_stream_controls SET display_order = 4 WHERE stream_key = 'business_subscription';
UPDATE public.revenue_stream_controls SET display_order = 5 WHERE stream_key = 'employer_subscription';
UPDATE public.revenue_stream_controls SET display_order = 6 WHERE stream_key = 'verification_payment';
UPDATE public.revenue_stream_controls SET display_order = 7 WHERE stream_key = 'featured_listing';
UPDATE public.revenue_stream_controls SET display_order = 8 WHERE stream_key = 'advertising';
UPDATE public.revenue_stream_controls SET display_order = 9 WHERE stream_key = 'lead_generation';
UPDATE public.revenue_stream_controls SET display_order = 10 WHERE stream_key = 'job_posting';
UPDATE public.revenue_stream_controls SET display_order = 11 WHERE stream_key = 'premium_tools';
UPDATE public.revenue_stream_controls SET display_order = 12 WHERE stream_key = 'marketplace_rental_commission';

-- ----------------------------------------------------------------------------
-- 2. EXPAND SHARED FINANCIAL LEDGER & PAYMENT TRANSACTIONS CONSTRAINTS
-- ----------------------------------------------------------------------------

ALTER TABLE public.payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_revenue_stream_check;

ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_revenue_stream_check
  CHECK (revenue_stream IN (
    'booking_commission',
    'direct_payment_commission',
    'professional_subscription',
    'business_subscription',
    'employer_subscription',
    'verification_payment',
    'featured_listing',
    'advertising',
    'lead_generation',
    'job_posting',
    'premium_tools',
    'marketplace_rental_commission',
    'wallet_top_up',
    'adjustment',
    'other'
  ));

ALTER TABLE public.financial_ledger_entries
  DROP CONSTRAINT IF EXISTS financial_ledger_entries_revenue_stream_check;

ALTER TABLE public.financial_ledger_entries
  ADD CONSTRAINT financial_ledger_entries_revenue_stream_check
  CHECK (
    revenue_stream IS NULL
    OR revenue_stream IN (
      'booking_commission',
      'direct_payment_commission',
      'professional_subscription',
      'business_subscription',
      'employer_subscription',
      'verification_payment',
      'featured_listing',
      'advertising',
      'lead_generation',
      'job_posting',
      'premium_tools',
      'marketplace_rental_commission',
      'wallet_top_up',
      'operating_expense',
      'payout',
      'adjustment'
    )
  );

ALTER TABLE public.financial_ledger_entries
  DROP CONSTRAINT IF EXISTS financial_ledger_entries_account_bucket_check;

ALTER TABLE public.financial_ledger_entries
  ADD CONSTRAINT financial_ledger_entries_account_bucket_check
  CHECK (account_bucket IN (
    'platform_cash_clearing',
    'platform_booking_gmv',
    'platform_direct_booking_gmv',
    'platform_commission_revenue',
    'platform_subscription_revenue',
    'platform_verification_revenue',
    'platform_featured_listing_revenue',
    'platform_advertising_revenue',
    'platform_lead_revenue',
    'platform_job_revenue',
    'platform_tools_revenue',
    'platform_rental_commission_revenue',
    'platform_gateway_fee',
    'platform_refund_contra',
    'platform_commission_reversal',
    'platform_operating_expense',
    'pro_pending_liability',
    'pro_available_liability',
    'pro_withdrawal_reserve',
    'pro_payout_disbursed',
    'pro_commission_obligation',
    'pro_wallet_top_up',
    'pro_split_settled',
    'platform_adjustment'
  ));

ALTER TABLE public.financial_ledger_entries
  DROP CONSTRAINT IF EXISTS financial_ledger_entries_entry_type_check;

ALTER TABLE public.financial_ledger_entries
  ADD CONSTRAINT financial_ledger_entries_entry_type_check
  CHECK (entry_type IN (
    'customer_payment',
    'booking_gmv_recorded',
    'direct_booking_gmv_recorded',
    'commission_earned',
    'commission_obligation_created',
    'commission_deducted_from_wallet',
    'commission_recovered_from_earning',
    'commission_recovered_from_top_up',
    'commission_obligation_waived',
    'commission_obligation_reversed',
    'pro_earnings_pending',
    'pro_earnings_released',
    'online_split_pro_settled',
    'wallet_top_up_credited',
    'subscription_revenue',
    'verification_revenue',
    'featured_listing_revenue',
    'advertising_revenue',
    'lead_generation_revenue',
    'job_posting_revenue',
    'premium_tool_revenue',
    'rental_commission_revenue',
    'gateway_fee',
    'withdrawal_reserved',
    'withdrawal_completed',
    'withdrawal_failed_reversal',
    'withdrawal_reversed',
    'refund_issued',
    'commission_reversed',
    'pro_earnings_clawback',
    'operating_expense',
    'admin_adjustment'
  ));

-- ----------------------------------------------------------------------------
-- 3. EXTEND EXISTING SUBSCRIPTION TABLES (4 BUSINESS PLANS + QUARTERLY + GRACE/TRIAL)
-- ----------------------------------------------------------------------------

ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS quarterly_price_kobo BIGINT NOT NULL DEFAULT 0 CHECK (quarterly_price_kobo >= 0),
  ADD COLUMN IF NOT EXISTS grace_period_days INTEGER NOT NULL DEFAULT 3 CHECK (grace_period_days >= 0 AND grace_period_days <= 30),
  ADD COLUMN IF NOT EXISTS trial_days INTEGER NOT NULL DEFAULT 0 CHECK (trial_days >= 0 AND trial_days <= 90);

ALTER TABLE public.subscription_plans
  DROP CONSTRAINT IF EXISTS subscription_plans_tier_slug_check;

ALTER TABLE public.subscription_plans
  ADD CONSTRAINT subscription_plans_tier_slug_check
  CHECK (tier_slug IN ('free', 'starter', 'plus', 'professional', 'premium', 'featured', 'enterprise'));

-- Backfill suggested quarterly pricing ONLY where quarterly_price_kobo = 0 on paid plans (never overwrites configured prices)
UPDATE public.subscription_plans
SET quarterly_price_kobo = ROUND(monthly_price_kobo * 3 * 0.90)
WHERE monthly_price_kobo > 0 AND quarterly_price_kobo = 0;

-- Seed 4th Business tier: Featured Business (idempotent; preserves existing BIZ-FREE, BIZ-STARTER, BIZ-PREMIUM)
INSERT INTO public.subscription_plans (
  code, audience, tier_slug, name, description,
  monthly_price_kobo, quarterly_price_kobo, annual_price_kobo,
  benefits, usage_limits, grace_period_days, trial_days, display_order
) VALUES (
  'BIZ-FEATURED',
  'business',
  'featured',
  'Featured Business',
  'Maximum Business Hub spotlight, homepage & category priority placement, higher promotion quotas, and priority lead routing.',
  4500000,
  12150000,
  45000000,
  '["Homepage & Category Featured Spotlight","Up to 50 active promotions","Unlimited branch locations","Priority lead delivery & full analytics","Dedicated business account support"]'::jsonb,
  '{"max_locations":50,"max_active_promos":50,"max_products_services":200,"featured_boost":true,"priority_leads":true,"analytics_tier":"full"}'::jsonb,
  5,
  0,
  4
)
ON CONFLICT (code) DO NOTHING;

ALTER TABLE public.user_subscriptions
  ADD COLUMN IF NOT EXISTS business_id UUID REFERENCES public.businesses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS grace_ends_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS upgraded_from_subscription_id UUID REFERENCES public.user_subscriptions(id) ON DELETE SET NULL;

ALTER TABLE public.user_subscriptions
  DROP CONSTRAINT IF EXISTS user_subscriptions_billing_cycle_check;

ALTER TABLE public.user_subscriptions
  ADD CONSTRAINT user_subscriptions_billing_cycle_check
  CHECK (billing_cycle IN ('monthly', 'quarterly', 'annual'));

ALTER TABLE public.user_subscriptions
  DROP CONSTRAINT IF EXISTS user_subscriptions_status_check;

ALTER TABLE public.user_subscriptions
  ADD CONSTRAINT user_subscriptions_status_check
  CHECK (status IN ('pending_payment', 'trialing', 'active', 'grace_period', 'past_due', 'cancelled', 'expired'));

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_business_status
  ON public.user_subscriptions (business_id, status, ends_at DESC)
  WHERE business_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. EXTEND EXISTING ADVERTISING & FEATURED LISTING TABLES (ALL 7 PLACEMENTS)
-- ----------------------------------------------------------------------------

ALTER TABLE public.advertising_packages
  ADD COLUMN IF NOT EXISTS revenue_stream TEXT NOT NULL DEFAULT 'advertising';

ALTER TABLE public.advertising_packages
  DROP CONSTRAINT IF EXISTS advertising_packages_revenue_stream_check;

ALTER TABLE public.advertising_packages
  ADD CONSTRAINT advertising_packages_revenue_stream_check
  CHECK (revenue_stream IN ('advertising', 'featured_listing'));

ALTER TABLE public.advertising_packages
  DROP CONSTRAINT IF EXISTS advertising_packages_placement_type_check;

ALTER TABLE public.advertising_packages
  ADD CONSTRAINT advertising_packages_placement_type_check
  CHECK (placement_type IN (
    'featured_professional',
    'featured_business',
    'featured_service',
    'featured_product',
    'homepage_featured',
    'category_featured',
    'sponsored_search',
    'location_featured',
    'promotional_banner',
    'homepage_promo',
    'sponsored_business_hub',
    'featured_job',
    'promotional_offer'
  ));

ALTER TABLE public.advertising_campaigns
  ADD COLUMN IF NOT EXISTS business_id UUID REFERENCES public.businesses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revenue_stream TEXT NOT NULL DEFAULT 'advertising',
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS category_slug TEXT,
  ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paused_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.advertising_campaigns
  DROP CONSTRAINT IF EXISTS advertising_campaigns_revenue_stream_check;

ALTER TABLE public.advertising_campaigns
  ADD CONSTRAINT advertising_campaigns_revenue_stream_check
  CHECK (revenue_stream IN ('advertising', 'featured_listing'));

ALTER TABLE public.advertising_campaigns
  DROP CONSTRAINT IF EXISTS advertising_campaigns_placement_type_check;

ALTER TABLE public.advertising_campaigns
  ADD CONSTRAINT advertising_campaigns_placement_type_check
  CHECK (placement_type IN (
    'featured_professional',
    'featured_business',
    'featured_service',
    'featured_product',
    'homepage_featured',
    'category_featured',
    'sponsored_search',
    'location_featured',
    'promotional_banner',
    'homepage_promo',
    'sponsored_business_hub',
    'featured_job',
    'promotional_offer'
  ));

CREATE INDEX IF NOT EXISTS idx_ad_campaigns_business_status
  ON public.advertising_campaigns (business_id, status, created_at DESC)
  WHERE business_id IS NOT NULL;

-- Classify existing featured packages cleanly under featured_listing vs advertising
UPDATE public.advertising_packages
SET revenue_stream = 'featured_listing'
WHERE placement_type IN ('featured_professional', 'featured_business', 'featured_service', 'featured_product', 'homepage_featured', 'category_featured', 'sponsored_search', 'location_featured', 'sponsored_business_hub', 'featured_job')
  AND revenue_stream = 'advertising';

-- Seed missing requested Featured Listing & Banner packages (idempotent)
INSERT INTO public.advertising_packages (code, placement_type, revenue_stream, name, description, price_kobo, duration_days) VALUES
  ('FEAT-HOME-7D', 'homepage_featured', 'featured_listing', 'Homepage Featured Business (7 Days)', 'Clearly labelled Sponsored placement in the EasyLife Homepage featured businesses carousel.', 2000000, 7),
  ('FEAT-CAT-14D', 'category_featured', 'featured_listing', 'Featured Category Listing (14 Days)', 'Pin your business at the top of its category in Business Hub for 14 days.', 1200000, 14),
  ('FEAT-SEARCH-14D', 'sponsored_search', 'featured_listing', 'Sponsored Search Placement (14 Days)', 'Appear as a Sponsored top result when customers search relevant keywords in your city.', 1500000, 14),
  ('FEAT-LOC-14D', 'location_featured', 'featured_listing', 'Location-Based Featured Listing (14 Days)', 'Priority city & neighbourhood spotlight for Port Harcourt, Lagos, or Abuja searches.', 1000000, 14),
  ('FEAT-PROD-7D', 'featured_product', 'featured_listing', 'Featured Product / Offer Boost (7 Days)', 'Highlight a specific product or promotional offer with a Sponsored badge.', 600000, 7),
  ('FEAT-SVC-7D', 'featured_service', 'featured_listing', 'Featured Service Promotion (7 Days)', 'Promote a core business service with priority Sponsored visibility.', 750000, 7),
  ('AD-BANNER-14D', 'promotional_banner', 'advertising', 'Promotional Business Banner (14 Days)', 'High-visibility Sponsored promotional banner across Business Hub discovery.', 3000000, 14)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. NEW JUSTIFIED TABLE #1: LEAD PACKAGES (CONFIGURABLE PRICING)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.lead_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  package_type TEXT NOT NULL CHECK (package_type IN ('pay_per_lead', 'monthly_bundle', 'credit_pack')),
  leads_included INTEGER NOT NULL CHECK (leads_included >= 1 AND leads_included <= 5000),
  price_kobo BIGINT NOT NULL CHECK (price_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  validity_days INTEGER NOT NULL DEFAULT 30 CHECK (validity_days >= 1 AND validity_days <= 365),
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lead_packages_active_order
  ON public.lead_packages (is_active, display_order);

INSERT INTO public.lead_packages (code, name, description, package_type, leads_included, price_kobo, validity_days, display_order) VALUES
  ('LEAD-SINGLE', 'Pay-Per-Lead Unlock (1 Lead)', 'Unlock full contact details and project brief for a single qualified customer enquiry.', 'pay_per_lead', 1, 150000, 30, 1),
  ('LEAD-PACK-10', 'Growth Lead Pack (10 Qualified Leads)', '10 pre-qualified customer enquiry unlocks valid for 60 days.', 'credit_pack', 10, 1200000, 60, 2),
  ('LEAD-MONTHLY-30', 'Monthly Business Lead Plan (30 Leads)', '30 qualified customer leads per 30-day cycle with priority delivery notifications.', 'monthly_bundle', 30, 3000000, 30, 3)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 6. NEW JUSTIFIED TABLE #2 & #3: BUSINESS LEADS & LEAD PURCHASES (ZERO DISPUTES)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.business_lead_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  package_id UUID REFERENCES public.lead_packages(id) ON DELETE SET NULL,
  purchase_type TEXT NOT NULL CHECK (purchase_type IN ('pay_per_lead', 'lead_package')),
  leads_total INTEGER NOT NULL CHECK (leads_total >= 1),
  leads_remaining INTEGER NOT NULL CHECK (leads_remaining >= 0),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  status TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN (
    'pending_payment', 'active', 'exhausted', 'expired', 'refunded', 'cancelled'
  )),
  payment_transaction_id UUID REFERENCES public.payment_transactions(id) ON DELETE SET NULL,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  idempotency_key TEXT NOT NULL UNIQUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_business_lead_purchases_biz_status
  ON public.business_lead_purchases (business_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.business_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  source_type TEXT NOT NULL DEFAULT 'business_hub_enquiry' CHECK (source_type IN (
    'business_hub_enquiry', 'service_request', 'booking_referral', 'direct_search'
  )),
  source_entity_id UUID,
  customer_name TEXT NOT NULL,
  customer_email TEXT,
  customer_phone TEXT,
  city TEXT NOT NULL DEFAULT 'Port Harcourt',
  service_needed TEXT NOT NULL,
  message TEXT NOT NULL,
  budget_kobo BIGINT CHECK (budget_kobo IS NULL OR budget_kobo >= 0),
  qualification_score INTEGER NOT NULL DEFAULT 60 CHECK (qualification_score >= 0 AND qualification_score <= 100),
  dedupe_fingerprint TEXT NOT NULL,
  is_spam_flagged BOOLEAN NOT NULL DEFAULT false,
  delivery_status TEXT NOT NULL DEFAULT 'pending_unlock' CHECK (delivery_status IN (
    'pending_unlock', 'delivered', 'viewed', 'contacted', 'converted', 'archived'
  )),
  is_unlocked BOOLEAN NOT NULL DEFAULT false,
  unlocked_at TIMESTAMPTZ,
  unlocked_by_purchase_id UUID REFERENCES public.business_lead_purchases(id) ON DELETE SET NULL,
  delivered_at TIMESTAMPTZ,
  viewed_at TIMESTAMPTZ,
  converted_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevent duplicate/spam leads for the same business within the fingerprint window
CREATE UNIQUE INDEX IF NOT EXISTS idx_business_leads_biz_dedupe
  ON public.business_leads (business_id, dedupe_fingerprint);

CREATE INDEX IF NOT EXISTS idx_business_leads_biz_status
  ON public.business_leads (business_id, delivery_status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. NEW JUSTIFIED TABLE #4: REAL EVENT-BACKED BUSINESS ANALYTICS
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.business_analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  campaign_id UUID REFERENCES public.advertising_campaigns(id) ON DELETE SET NULL,
  promotion_id UUID REFERENCES public.business_promotions(id) ON DELETE SET NULL,
  lead_id UUID REFERENCES public.business_leads(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'profile_view',
    'contact_click',
    'whatsapp_click',
    'phone_click',
    'website_click',
    'promotion_view',
    'ad_impression',
    'ad_click',
    'lead_submitted',
    'lead_converted'
  )),
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  session_hash TEXT,
  city TEXT,
  source_path TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_business_analytics_events_biz_type_time
  ON public.business_analytics_events (business_id, event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_analytics_events_campaign_type
  ON public.business_analytics_events (campaign_id, event_type, created_at DESC)
  WHERE campaign_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) FOR THE 4 NEW TABLES
-- ----------------------------------------------------------------------------

ALTER TABLE public.lead_packages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lead_packages_public_read ON public.lead_packages;
CREATE POLICY lead_packages_public_read
  ON public.lead_packages FOR SELECT
  USING (is_active = true OR public.admin_has_permission('finance_transactions', 'read'));

DROP POLICY IF EXISTS lead_packages_admin_manage ON public.lead_packages;
CREATE POLICY lead_packages_admin_manage
  ON public.lead_packages FOR ALL
  USING (public.admin_has_permission('finance_transactions', 'edit'))
  WITH CHECK (public.admin_has_permission('finance_transactions', 'edit'));

ALTER TABLE public.business_lead_purchases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS biz_lead_purchases_select_own_or_admin ON public.business_lead_purchases;
CREATE POLICY biz_lead_purchases_select_own_or_admin
  ON public.business_lead_purchases FOR SELECT
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.businesses b
      WHERE b.id = business_lead_purchases.business_id AND b.owner_id = auth.uid()
    )
    OR public.admin_has_permission('finance_transactions', 'read')
    OR public.admin_has_permission('businesses', 'read')
  );

ALTER TABLE public.business_leads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS biz_leads_select_owner_or_admin ON public.business_leads;
CREATE POLICY biz_leads_select_owner_or_admin
  ON public.business_leads FOR SELECT
  USING (
    customer_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.businesses b
      WHERE b.id = business_leads.business_id AND b.owner_id = auth.uid()
    )
    OR public.admin_has_permission('businesses', 'read')
    OR public.admin_has_permission('finance_transactions', 'read')
  );

ALTER TABLE public.business_analytics_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS biz_analytics_select_owner_or_admin ON public.business_analytics_events;
CREATE POLICY biz_analytics_select_owner_or_admin
  ON public.business_analytics_events FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.businesses b
      WHERE b.id = business_analytics_events.business_id AND b.owner_id = auth.uid()
    )
    OR public.admin_has_permission('businesses', 'read')
    OR public.admin_has_permission('financial_reports', 'read')
  );

-- ----------------------------------------------------------------------------
-- 9. UPGRADE SHARED LEDGER SUMMARY & DIRECT-PAYMENT COMMISSION SWITCH RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_platform_financial_summary(
  p_start_at TIMESTAMPTZ DEFAULT NULL,
  p_end_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_cash_collected BIGINT := 0;
  v_online_booking_gmv BIGINT := 0;
  v_direct_booking_gmv BIGINT := 0;
  v_booking_comm BIGINT := 0;
  v_outstanding_comm BIGINT := 0;
  v_wallet_top_ups BIGINT := 0;
  v_pro_split_settled BIGINT := 0;
  v_sub_rev BIGINT := 0;
  v_biz_sub_rev BIGINT := 0;
  v_pro_sub_rev BIGINT := 0;
  v_emp_sub_rev BIGINT := 0;
  v_ver_rev BIGINT := 0;
  v_feat_rev BIGINT := 0;
  v_ad_rev BIGINT := 0;
  v_lead_rev BIGINT := 0;
  v_job_rev BIGINT := 0;
  v_tools_rev BIGINT := 0;
  v_rental_comm_rev BIGINT := 0;
  v_gross_rev BIGINT := 0;
  v_refunds_contra BIGINT := 0;
  v_comm_reversals BIGINT := 0;
  v_net_rev BIGINT := 0;
  v_gateway_fees BIGINT := 0;
  v_operating_expenses BIGINT := 0;
  v_pro_pending BIGINT := 0;
  v_pro_available BIGINT := 0;
  v_pro_reserved BIGINT := 0;
  v_pro_disbursed BIGINT := 0;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Unauthorised access to platform financial summary.';
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_cash_clearing' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_booking_gmv' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_direct_booking_gmv' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_commission_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_commission_obligation' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_wallet_top_up' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_split_settled' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_subscription_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_subscription_revenue' AND revenue_stream = 'business_subscription' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_subscription_revenue' AND revenue_stream = 'professional_subscription' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_subscription_revenue' AND revenue_stream = 'employer_subscription' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_verification_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_featured_listing_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_advertising_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_lead_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_job_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_tools_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_rental_commission_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_refund_contra' THEN amount_kobo ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_commission_reversal' THEN amount_kobo ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_gateway_fee' THEN amount_kobo ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_operating_expense' THEN amount_kobo ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_pending_liability' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_available_liability' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_withdrawal_reserve' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_payout_disbursed' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0)
  INTO
    v_cash_collected, v_online_booking_gmv, v_direct_booking_gmv, v_booking_comm,
    v_outstanding_comm, v_wallet_top_ups, v_pro_split_settled,
    v_sub_rev, v_biz_sub_rev, v_pro_sub_rev, v_emp_sub_rev,
    v_ver_rev, v_feat_rev, v_ad_rev, v_lead_rev, v_job_rev, v_tools_rev, v_rental_comm_rev,
    v_refunds_contra, v_comm_reversals, v_gateway_fees, v_operating_expenses,
    v_pro_pending, v_pro_available, v_pro_reserved, v_pro_disbursed
  FROM public.financial_ledger_entries
  WHERE status = 'posted'
    AND (p_start_at IS NULL OR created_at >= p_start_at)
    AND (p_end_at IS NULL OR created_at <= p_end_at);

  -- Strict Accounting: ONLY recognised platform revenue streams count toward Gross Platform Revenue.
  -- Booking GMV, Direct GMV, Unpaid Commission Obligations, Wallet Top-Ups, Pro Earnings & Payouts are NEVER revenue!
  v_gross_rev := v_booking_comm + v_sub_rev + v_ver_rev + v_feat_rev + v_ad_rev + v_lead_rev + v_job_rev + v_tools_rev + v_rental_comm_rev;
  v_net_rev := v_gross_rev - v_refunds_contra - v_comm_reversals;

  RETURN jsonb_build_object(
    'currency_code', 'NGN',
    'cash_collected_kobo', v_cash_collected,
    'online_booking_gmv_kobo', v_online_booking_gmv,
    'direct_booking_gmv_kobo', v_direct_booking_gmv,
    'booking_gmv_kobo', v_online_booking_gmv + v_direct_booking_gmv,
    'booking_commission_revenue_kobo', v_booking_comm,
    'outstanding_commission_obligations_kobo', v_outstanding_comm,
    'wallet_top_ups_kobo', v_wallet_top_ups,
    'pro_split_settled_kobo', v_pro_split_settled,
    'subscription_revenue_kobo', v_sub_rev,
    'business_subscription_revenue_kobo', v_biz_sub_rev,
    'professional_subscription_revenue_kobo', v_pro_sub_rev,
    'employer_subscription_revenue_kobo', v_emp_sub_rev,
    'verification_revenue_kobo', v_ver_rev,
    'featured_listing_revenue_kobo', v_feat_rev,
    'advertising_revenue_kobo', v_ad_rev,
    'lead_generation_revenue_kobo', v_lead_rev,
    'job_posting_revenue_kobo', v_job_rev,
    'premium_tools_revenue_kobo', v_tools_rev,
    'marketplace_rental_commission_revenue_kobo', v_rental_comm_rev,
    'gross_platform_revenue_kobo', v_gross_rev,
    'refunds_and_reversals_kobo', v_refunds_contra + v_comm_reversals,
    'net_platform_revenue_kobo', v_net_rev,
    'gateway_fees_kobo', v_gateway_fees,
    'operating_expenses_kobo', v_operating_expenses,
    'operating_profit_kobo', v_net_rev - v_gateway_fees - v_operating_expenses,
    'pro_pending_liability_kobo', v_pro_pending,
    'pro_available_liability_kobo', v_pro_available,
    'pro_withdrawal_reserve_kobo', v_pro_reserved,
    'total_pro_wallet_liability_kobo', v_pro_pending + v_pro_available + v_pro_reserved,
    'total_pro_payouts_disbursed_kobo', v_pro_disbursed
  );
END;
$$;

-- Update direct-payment settlement RPC to enforce independent `direct_payment_commission` switch
CREATE OR REPLACE FUNCTION public.finance_settle_direct_booking_payment(
  p_booking_id UUID,
  p_confirmed_amount_kobo BIGINT DEFAULT NULL,
  p_direct_method TEXT DEFAULT NULL,
  p_actor_user_id UUID DEFAULT NULL,
  p_override_dual_confirm BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_wallet public.professional_wallets%ROWTYPE;
  v_comm RECORD;
  v_existing public.professional_commission_obligations%ROWTYPE;
  v_gross BIGINT;
  v_method TEXT;
  v_ob_id UUID;
  v_ob_code TEXT;
  v_idem_base TEXT;
  v_stream_enabled BOOLEAN := true;
  v_comm_due BIGINT := 0;
  v_recovery JSONB := '{}'::jsonb;
  v_prev_trusted TEXT;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may settle direct booking payments.';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id AND deleted_at IS NULL
  FOR UPDATE;

  IF v_booking.id IS NULL THEN
    RAISE EXCEPTION 'Booking % not found.', p_booking_id;
  END IF;

  IF v_booking.professional_id IS NULL THEN
    RAISE EXCEPTION 'Booking % has no assigned professional.', v_booking.id;
  END IF;

  IF v_booking.payment_mode <> 'direct_payment' THEN
    RAISE EXCEPTION 'Booking % is in payment_mode %, expected direct_payment.', v_booking.reference_code, v_booking.payment_mode;
  END IF;

  SELECT * INTO v_existing
  FROM public.professional_commission_obligations
  WHERE booking_id = v_booking.id
  LIMIT 1;

  IF v_existing.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'settled', true,
      'booking_id', v_booking.id,
      'obligation_id', v_existing.id,
      'obligation_code', v_existing.obligation_code,
      'commission_due_kobo', v_existing.commission_due_kobo,
      'commission_paid_kobo', v_existing.commission_paid_kobo,
      'commission_outstanding_kobo', v_existing.commission_outstanding_kobo,
      'status', v_existing.status
    );
  END IF;

  IF NOT p_override_dual_confirm THEN
    IF v_booking.customer_payment_confirmed_at IS NULL OR v_booking.pro_payment_confirmed_at IS NULL THEN
      RETURN jsonb_build_object(
        'ok', false,
        'settled', false,
        'reason', 'awaiting_dual_confirmation',
        'customer_confirmed', v_booking.customer_payment_confirmed_at IS NOT NULL,
        'pro_confirmed', v_booking.pro_payment_confirmed_at IS NOT NULL
      );
    END IF;
  END IF;

  v_gross := COALESCE(
    NULLIF(COALESCE(p_confirmed_amount_kobo, 0), 0),
    NULLIF(COALESCE(v_booking.direct_payment_amount_kobo, 0), 0),
    NULLIF(COALESCE(v_booking.agreed_amount_kobo, 0), 0),
    NULLIF(COALESCE(v_booking.budget_estimate_kobo, 0), 0)
  );

  IF v_gross IS NULL OR v_gross <= 0 THEN
    RAISE EXCEPTION 'A valid positive booking amount is required to settle direct payment.';
  END IF;

  v_method := COALESCE(NULLIF(trim(COALESCE(p_direct_method, '')), ''), v_booking.direct_payment_method, 'cash');
  IF v_method NOT IN ('cash', 'bank_transfer', 'pos', 'other') THEN
    v_method := 'other';
  END IF;

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  v_wallet := public.ensure_professional_wallet(v_booking.professional_id);
  SELECT * INTO v_wallet FROM public.professional_wallets WHERE id = v_wallet.id FOR UPDATE;

  -- Enforce dedicated direct_payment_commission Super Admin switch
  SELECT public.is_revenue_stream_enabled('direct_payment_commission') INTO v_stream_enabled;

  SELECT * INTO v_comm
  FROM public.resolve_applicable_commission(
    v_gross,
    v_booking.professional_id,
    v_booking.service_id,
    v_booking.category_id,
    v_booking.city
  );

  v_comm_due := CASE WHEN COALESCE(v_stream_enabled, true) THEN COALESCE(v_comm.commission_kobo, 0) ELSE 0 END;
  v_idem_base := 'direct_settle:' || v_booking.id::text;

  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, booking_id, wallet_id,
    user_id, professional_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id, metadata
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_booking.reference_code, v_booking.id, v_wallet.id,
    v_booking.customer_id, v_booking.professional_id, 'booking', v_booking.id,
    'platform_direct_booking_gmv', 'direct_payment_commission', 'direct_booking_gmv_recorded', 'credit',
    v_gross, 'NGN', 'posted', 'booking.direct_payment.confirmed',
    'Direct payment (' || replace(v_method, '_', ' ') || ') confirmed for booking ' || v_booking.reference_code,
    v_idem_base || ':direct_gmv', p_actor_user_id,
    jsonb_build_object(
      'payment_mode', 'direct_payment',
      'direct_payment_method', v_method,
      'commission_due_kobo', v_comm_due,
      'commission_bps', v_comm.commission_bps,
      'stream_enabled', v_stream_enabled
    )
  ) ON CONFLICT (idempotency_key) DO NOTHING;

  UPDATE public.bookings
  SET
    payment_status = 'paid',
    direct_payment_method = v_method,
    direct_payment_amount_kobo = v_gross,
    agreed_amount_kobo = COALESCE(agreed_amount_kobo, v_gross),
    commission_setting_id = v_comm.commission_setting_id,
    commission_bps_applied = CASE WHEN v_stream_enabled THEN v_comm.commission_bps ELSE 0 END,
    commission_flat_fee_kobo_applied = CASE WHEN v_stream_enabled THEN v_comm.flat_fee_kobo ELSE 0 END,
    platform_commission_kobo = v_comm_due,
    professional_net_earnings_kobo = v_gross - v_comm_due,
    earnings_status = 'available',
    earnings_released_at = COALESCE(earnings_released_at, now()),
    commission_collection_status = CASE WHEN v_comm_due > 0 THEN 'outstanding' ELSE 'waived' END,
    updated_at = now()
  WHERE id = v_booking.id;

  UPDATE public.professional_wallets
  SET
    total_direct_gmv_kobo = total_direct_gmv_kobo + v_gross,
    total_earned_kobo = total_earned_kobo + (v_gross - v_comm_due),
    updated_at = now()
  WHERE id = v_wallet.id;

  v_ob_code := public.generate_financial_entry_code('EL-COM');

  INSERT INTO public.professional_commission_obligations (
    obligation_code, booking_id, professional_id, wallet_id,
    payment_mode, direct_payment_method, booking_gross_kobo,
    commission_setting_id, commission_bps, flat_fee_kobo,
    commission_due_kobo, commission_paid_kobo, commission_outstanding_kobo,
    status, customer_confirmed_at, pro_confirmed_at, settled_at,
    waived_or_reversed_reason, idempotency_key, metadata
  ) VALUES (
    v_ob_code, v_booking.id, v_booking.professional_id, v_wallet.id,
    'direct_payment', v_method, v_gross,
    v_comm.commission_setting_id,
    CASE WHEN v_stream_enabled THEN v_comm.commission_bps ELSE 0 END,
    CASE WHEN v_stream_enabled THEN v_comm.flat_fee_kobo ELSE 0 END,
    v_comm_due, 0, v_comm_due,
    CASE WHEN v_comm_due > 0 THEN 'outstanding' ELSE 'waived' END,
    v_booking.customer_payment_confirmed_at,
    v_booking.pro_payment_confirmed_at,
    CASE WHEN v_comm_due = 0 THEN now() ELSE NULL END,
    CASE WHEN NOT v_stream_enabled THEN 'Direct-payment commission stream paused by Super Admin.' ELSE NULL END,
    v_idem_base || ':obligation',
    jsonb_build_object('rule_source', v_comm.rule_source, 'booking_reference', v_booking.reference_code)
  ) RETURNING id INTO v_ob_id;

  IF v_comm_due > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, booking_id, wallet_id, obligation_id,
      user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_ob_code, v_booking.id, v_wallet.id, v_ob_id,
      v_wallet.user_id, v_booking.professional_id, 'commission_obligation', v_ob_id,
      'pro_commission_obligation', 'direct_payment_commission', 'commission_obligation_created', 'credit',
      v_comm_due, 'NGN', 'posted', 'booking.direct_payment.confirmed',
      'Direct-payment commission obligation created for booking ' || v_booking.reference_code,
      v_idem_base || ':ob_credit', p_actor_user_id,
      jsonb_build_object(
        'booking_gross_kobo', v_gross,
        'commission_bps', v_comm.commission_bps,
        'direct_payment_method', v_method
      )
    );

    UPDATE public.professional_wallets
    SET
      outstanding_commission_kobo = outstanding_commission_kobo + v_comm_due,
      updated_at = now()
    WHERE id = v_wallet.id;

    v_recovery := public.finance_recover_outstanding_commissions(
      v_booking.professional_id,
      'wallet_available_balance',
      NULL,
      v_booking.id,
      p_actor_user_id,
      v_idem_base || ':immediate_deduct'
    );
  END IF;

  SELECT * INTO v_existing
  FROM public.professional_commission_obligations
  WHERE id = v_ob_id;

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values
  ) VALUES (
    p_actor_user_id, 'finance.direct_booking_settled', 'booking', v_booking.id::text,
    jsonb_build_object(
      'obligation_id', v_ob_id,
      'obligation_code', v_ob_code,
      'direct_payment_method', v_method,
      'booking_gross_kobo', v_gross,
      'commission_due_kobo', v_comm_due,
      'commission_paid_kobo', v_existing.commission_paid_kobo,
      'commission_outstanding_kobo', v_existing.commission_outstanding_kobo,
      'status', v_existing.status
    )
  );

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'settled', true,
    'booking_id', v_booking.id,
    'obligation_id', v_ob_id,
    'obligation_code', v_ob_code,
    'booking_gross_kobo', v_gross,
    'commission_due_kobo', v_comm_due,
    'commission_paid_kobo', v_existing.commission_paid_kobo,
    'commission_outstanding_kobo', v_existing.commission_outstanding_kobo,
    'status', v_existing.status,
    'recovery', v_recovery
  );
END;
$$;
