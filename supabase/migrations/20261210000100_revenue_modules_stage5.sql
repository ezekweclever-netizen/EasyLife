-- ============================================================================
-- EasyLife Revenue Modules & Professional Wallet Support — Stage 5 Migration
--
-- Additive, idempotent schema extending the unified Stage 2 financial ledger,
-- Stage 3 multi-admin RBAC, and Stage 4 revenue stream controls.
--
-- Modules added:
--   1. Subscription Plans & Subscriptions (Professional, Business, Employer)
--   2. Advertising & Promotional Packages & Campaigns (with Sponsored labeling)
--   3. Job Posting & Recruitment Paid Packages (extending existing job_vacancies)
--   4. Premium Tools & Digital Products (preserving all existing Free Tools)
--   5. Atomic Operating Expense Approval -> Central Financial Ledger RPC
--
-- Corporate Contract Revenue Management is EXPLICITLY EXCLUDED.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SUBSCRIPTION PLANS & USER SUBSCRIPTIONS (PRO / BUSINESS / EMPLOYER)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  audience TEXT NOT NULL CHECK (audience IN ('professional', 'business', 'employer')),
  tier_slug TEXT NOT NULL CHECK (tier_slug IN ('free', 'starter', 'professional', 'premium', 'enterprise')),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  monthly_price_kobo BIGINT NOT NULL DEFAULT 0 CHECK (monthly_price_kobo >= 0),
  annual_price_kobo BIGINT NOT NULL DEFAULT 0 CHECK (annual_price_kobo >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  benefits JSONB NOT NULL DEFAULT '[]'::jsonb,
  usage_limits JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subscription_plans_audience_active
  ON public.subscription_plans (audience, is_active, display_order);

CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  audience TEXT NOT NULL CHECK (audience IN ('professional', 'business', 'employer')),
  plan_id UUID NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'annual')),
  status TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN (
    'pending_payment', 'active', 'past_due', 'cancelled', 'expired'
  )),
  amount_kobo BIGINT NOT NULL DEFAULT 0 CHECK (amount_kobo >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  payment_transaction_id UUID REFERENCES public.payment_transactions(id) ON DELETE SET NULL,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  auto_renew BOOLEAN NOT NULL DEFAULT false,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user_status
  ON public.user_subscriptions (user_id, audience, status, created_at DESC);

-- Seed configurable default plans (idempotent)
INSERT INTO public.subscription_plans (
  code, audience, tier_slug, name, description,
  monthly_price_kobo, annual_price_kobo, benefits, usage_limits, display_order
) VALUES
  ('PRO-FREE', 'professional', 'free', 'Free Professional', 'Standard marketplace listing with pay-as-you-earn booking commissions.', 0, 0,
   '["Marketplace profile listing","Accept direct bookings & quotes","Standard wallet access"]'::jsonb,
   '{"max_active_services":5,"featured_boost":false}'::jsonb, 1),
  ('PRO-STARTER', 'professional', 'starter', 'Starter Pro', 'Expanded service listings and faster customer visibility.', 500000, 5000000,
   '["Up to 15 service listings","Priority search placement","Detailed earnings insights"]'::jsonb,
   '{"max_active_services":15,"featured_boost":false}'::jsonb, 2),
  ('PRO-PROFESSIONAL', 'professional', 'professional', 'Professional Growth', 'Built for busy tradespeople and teams managing recurring work.', 1200000, 12000000,
   '["Unlimited service listings","Highlighted profile badge","Priority quote notifications"]'::jsonb,
   '{"max_active_services":50,"featured_boost":true}'::jsonb, 3),
  ('PRO-PREMIUM', 'professional', 'premium', 'Premium Pro', 'Maximum visibility and priority placement across cities.', 2500000, 25000000,
   '["Top category placement","Multi-city service coverage","Dedicated priority support"]'::jsonb,
   '{"max_active_services":200,"featured_boost":true}'::jsonb, 4),
  ('BIZ-FREE', 'business', 'free', 'Free Business', 'Basic Business Hub presence and service request management.', 0, 0,
   '["Business Hub directory listing","Post organic offers","Manage incoming requests"]'::jsonb,
   '{"max_locations":1,"max_active_promos":2}'::jsonb, 1),
  ('BIZ-STARTER', 'business', 'starter', 'Business Starter', 'Enhanced Business Hub showcase for growing local businesses.', 1000000, 10000000,
   '["Up to 3 business locations","Up to 10 active promotions","Lead analytics overview"]'::jsonb,
   '{"max_locations":3,"max_active_promos":10}'::jsonb, 2),
  ('BIZ-PREMIUM', 'business', 'premium', 'Business Premium', 'Full-scale Business Hub visibility and multi-branch tools.', 2500000, 25000000,
   '["Unlimited locations","Priority Business Hub visibility","Team member seats"]'::jsonb,
   '{"max_locations":25,"max_active_promos":50}'::jsonb, 3),
  ('EMP-FREE', 'employer', 'free', 'Free Employer', 'Standard access to EasyLife Jobs & Opportunities.', 0, 0,
   '["Post standard job vacancies","Receive applicant CVs","Basic applicant tracking"]'::jsonb,
   '{"max_active_jobs":2}'::jsonb, 1),
  ('EMP-STARTER', 'employer', 'starter', 'Employer Hiring Starter', 'Higher active job limits and faster candidate reach.', 1500000, 15000000,
   '["Up to 10 active job listings","Applicant status pipeline","Email candidate alerts"]'::jsonb,
   '{"max_active_jobs":10}'::jsonb, 2),
  ('EMP-PREMIUM', 'employer', 'premium', 'Employer Recruitment Pro', 'High-volume recruitment across Nigeria.', 3500000, 35000000,
   '["Unlimited active vacancies","Featured employer showcase","Priority hiring support"]'::jsonb,
   '{"max_active_jobs":100}'::jsonb, 3)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. ADVERTISING & PROMOTIONAL PACKAGES & CAMPAIGNS
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.advertising_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  placement_type TEXT NOT NULL CHECK (placement_type IN (
    'featured_professional',
    'featured_business',
    'featured_service',
    'homepage_promo',
    'sponsored_business_hub',
    'featured_job',
    'promotional_offer'
  )),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_kobo BIGINT NOT NULL CHECK (price_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  duration_days INTEGER NOT NULL CHECK (duration_days >= 1 AND duration_days <= 365),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.advertising_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  package_id UUID NOT NULL REFERENCES public.advertising_packages(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  placement_type TEXT NOT NULL CHECK (placement_type IN (
    'featured_professional',
    'featured_business',
    'featured_service',
    'homepage_promo',
    'sponsored_business_hub',
    'featured_job',
    'promotional_offer'
  )),
  entity_type TEXT,
  entity_id UUID,
  title TEXT NOT NULL,
  creative_summary TEXT,
  status TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN (
    'pending_payment', 'pending_approval', 'scheduled', 'active', 'paused', 'completed', 'rejected', 'terminated'
  )),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  payment_transaction_id UUID REFERENCES public.payment_transactions(id) ON DELETE SET NULL,
  is_sponsored BOOLEAN NOT NULL DEFAULT true,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  impressions_count INTEGER NOT NULL DEFAULT 0 CHECK (impressions_count >= 0),
  clicks_count INTEGER NOT NULL DEFAULT 0 CHECK (clicks_count >= 0),
  enquiries_count INTEGER NOT NULL DEFAULT 0 CHECK (enquiries_count >= 0),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ad_campaigns_status_placement
  ON public.advertising_campaigns (status, placement_type, starts_at, ends_at);

INSERT INTO public.advertising_packages (code, placement_type, name, description, price_kobo, duration_days) VALUES
  ('AD-PRO-7D', 'featured_professional', 'Featured Professional (7 Days)', 'Sponsored top placement on service discovery results for 7 days.', 750000, 7),
  ('AD-BIZ-14D', 'sponsored_business_hub', 'Sponsored Business Hub Spotlight (14 Days)', 'Clearly labelled Sponsored placement at the top of Business Hub.', 1500000, 14),
  ('AD-HOME-7D', 'homepage_promo', 'Homepage Promotional Card (7 Days)', 'Sponsored visibility in EasyLife featured recommendations.', 2500000, 7),
  ('AD-JOB-14D', 'featured_job', 'Featured Job Boost (14 Days)', 'Pin your job vacancy to the top of Jobs & Opportunities.', 1000000, 14)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. JOB POSTING & RECRUITMENT REVENUE (EXTENDS EXISTING job_vacancies)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.job_posting_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  tier TEXT NOT NULL CHECK (tier IN ('basic', 'featured', 'premium', 'recruitment_pack')),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_kobo BIGINT NOT NULL CHECK (price_kobo >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  duration_days INTEGER NOT NULL DEFAULT 30 CHECK (duration_days >= 1 AND duration_days <= 365),
  featured_boost BOOLEAN NOT NULL DEFAULT false,
  max_posts INTEGER NOT NULL DEFAULT 1 CHECK (max_posts >= 1),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.job_vacancies
  ADD COLUMN IF NOT EXISTS posting_tier TEXT NOT NULL DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS package_id UUID REFERENCES public.job_posting_packages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS payment_transaction_id UUID REFERENCES public.payment_transactions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_featured_job BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS featured_until TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_vacancies_posting_tier_check') THEN
    ALTER TABLE public.job_vacancies
      ADD CONSTRAINT job_vacancies_posting_tier_check
      CHECK (posting_tier IN ('free', 'basic', 'featured', 'premium', 'recruitment_pack'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'job_vacancies_payment_status_check') THEN
    ALTER TABLE public.job_vacancies
      ADD CONSTRAINT job_vacancies_payment_status_check
      CHECK (payment_status IN ('not_required', 'unpaid', 'pending', 'paid', 'refunded'));
  END IF;
END $$;

INSERT INTO public.job_posting_packages (code, tier, name, description, price_kobo, duration_days, featured_boost, max_posts) VALUES
  ('JOB-BASIC-30D', 'basic', 'Basic Paid Job Listing', '30-day verified job posting in Jobs & Opportunities.', 500000, 30, false, 1),
  ('JOB-FEAT-30D', 'featured', 'Featured Job Posting', '30-day job listing with Featured badge and priority search placement.', 1200000, 30, true, 1),
  ('JOB-PREM-45D', 'premium', 'Premium Job Spotlight', '45-day featured listing with top-of-feed spotlight and candidate email alerts.', 2500000, 45, true, 1),
  ('JOB-PACK-5', 'recruitment_pack', 'Recruitment 5-Post Bundle', 'Bundle of 5 featured job postings valid for 90 days.', 4500000, 90, true, 5)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. PREMIUM TOOLS & DIGITAL PRODUCTS (EXISTING FREE TOOLS STAY FREE!)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.premium_tool_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  tool_slug TEXT NOT NULL CHECK (tool_slug IN (
    'invoice_templates',
    'cv_templates',
    'cover_letter_pack',
    'document_generation',
    'premium_pdf_export',
    'business_doc_bundle',
    'tool_subscription',
    'usage_credits'
  )),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  pricing_model TEXT NOT NULL DEFAULT 'one_time' CHECK (pricing_model IN ('one_time', 'subscription', 'credits')),
  price_kobo BIGINT NOT NULL CHECK (price_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  credits_included INTEGER NOT NULL DEFAULT 0 CHECK (credits_included >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.premium_tool_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  product_id UUID NOT NULL REFERENCES public.premium_tool_products(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN (
    'pending_payment', 'active', 'refunded', 'expired'
  )),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  credits_remaining INTEGER NOT NULL DEFAULT 0 CHECK (credits_remaining >= 0),
  payment_transaction_id UUID REFERENCES public.payment_transactions(id) ON DELETE SET NULL,
  purchased_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_premium_tool_purchases_user
  ON public.premium_tool_purchases (user_id, status, created_at DESC);

INSERT INTO public.premium_tool_products (code, tool_slug, name, description, pricing_model, price_kobo, credits_included) VALUES
  ('TOOL-INV-PRO', 'invoice_templates', 'Premium Branded Invoice Templates', 'Custom executive invoice & receipt templates with watermark-free PDF export.', 'one_time', 300000, 0),
  ('TOOL-CV-EXEC', 'cv_templates', 'Executive CV & Cover Letter Pack', 'ATS-optimised Nigerian & international CV templates plus cover letter bundle.', 'one_time', 250000, 0),
  ('TOOL-BIZ-BUNDLE', 'business_doc_bundle', 'Complete Business Document Bundle', 'Quotations, contracts, proposals, and HR onboarding templates for SMEs.', 'one_time', 750000, 0),
  ('TOOL-CREDITS-20', 'usage_credits', '20 Premium PDF & Document Credits', '20 high-resolution branded document generation & PDF export credits.', 'credits', 400000, 20)
ON CONFLICT (code) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 5. ATOMIC OPERATING EXPENSE APPROVAL -> CENTRAL FINANCIAL LEDGER RPC
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.finance_approve_operating_expense(
  p_expense_id UUID,
  p_actor_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_exp public.financial_expenses%ROWTYPE;
  v_ledger_id UUID;
BEGIN
  IF NOT (
    current_setting('request.jwt.claim.role', true) = 'service_role'
    OR (auth.uid() IS NULL AND SESSION_USER IN ('postgres', 'supabase_admin'))
    OR public.admin_has_permission('expenses', 'approve')
    OR public.admin_has_permission('expenses', 'edit')
  ) THEN
    RAISE EXCEPTION 'Unauthorised to approve operating expenses.';
  END IF;

  SELECT * INTO v_exp
  FROM public.financial_expenses
  WHERE id = p_expense_id
  FOR UPDATE;

  IF v_exp.id IS NULL THEN
    RAISE EXCEPTION 'Operating expense % not found.', p_expense_id;
  END IF;

  IF v_exp.ledger_entry_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'expense_id', v_exp.id,
      'ledger_entry_id', v_exp.ledger_entry_id
    );
  END IF;

  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, user_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id, metadata
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_exp.reference_code,
    v_exp.recorded_by,
    'expense',
    v_exp.id,
    'platform_operating_expense',
    'operating_expense',
    'operating_expense',
    'debit',
    v_exp.amount_kobo,
    'NGN',
    'posted',
    'expense.approved',
    'Operating expense (' || v_exp.category || '): ' || v_exp.title,
    'expense_post:' || v_exp.id::text,
    COALESCE(p_actor_user_id, auth.uid()),
    jsonb_build_object('vendor_name', v_exp.vendor_name, 'expense_date', v_exp.expense_date)
  ) RETURNING id INTO v_ledger_id;

  UPDATE public.financial_expenses
  SET
    status = 'approved',
    approved_by = COALESCE(p_actor_user_id, auth.uid()),
    approved_at = now(),
    ledger_entry_id = v_ledger_id,
    updated_at = now()
  WHERE id = v_exp.id;

  INSERT INTO public.audit_logs (
    actor_user_id, actor_role, action, entity_type, entity_id, new_values
  ) VALUES (
    COALESCE(p_actor_user_id, auth.uid()), 'admin', 'finance.expense_approved', 'financial_expense', v_exp.id::text,
    jsonb_build_object(
      'reference_code', v_exp.reference_code,
      'title', v_exp.title,
      'category', v_exp.category,
      'amount_kobo', v_exp.amount_kobo,
      'ledger_entry_id', v_ledger_id
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'expense_id', v_exp.id,
    'ledger_entry_id', v_ledger_id
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY FOR STAGE 5 REVENUE MODULE TABLES
-- ----------------------------------------------------------------------------

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS subscription_plans_select_public ON public.subscription_plans;
CREATE POLICY subscription_plans_select_public
  ON public.subscription_plans FOR SELECT
  USING (is_active = true OR public.admin_has_permission('subscriptions', 'read'));

ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_subscriptions_select_own_or_admin ON public.user_subscriptions;
CREATE POLICY user_subscriptions_select_own_or_admin
  ON public.user_subscriptions FOR SELECT
  USING (user_id = auth.uid() OR public.admin_has_permission('subscriptions', 'read'));

ALTER TABLE public.advertising_packages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advertising_packages_select_public ON public.advertising_packages;
CREATE POLICY advertising_packages_select_public
  ON public.advertising_packages FOR SELECT
  USING (is_active = true OR public.admin_has_permission('content_marketing', 'read') OR public.admin_has_permission('finance_transactions', 'read'));

ALTER TABLE public.advertising_campaigns ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS advertising_campaigns_select_own_or_admin ON public.advertising_campaigns;
CREATE POLICY advertising_campaigns_select_own_or_admin
  ON public.advertising_campaigns FOR SELECT
  USING (
    status = 'active'
    OR user_id = auth.uid()
    OR public.admin_has_permission('content_marketing', 'read')
    OR public.admin_has_permission('finance_transactions', 'read')
  );

ALTER TABLE public.job_posting_packages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS job_posting_packages_select_public ON public.job_posting_packages;
CREATE POLICY job_posting_packages_select_public
  ON public.job_posting_packages FOR SELECT
  USING (is_active = true OR public.admin_has_permission('jobs', 'read') OR public.admin_has_permission('finance_transactions', 'read'));

ALTER TABLE public.premium_tool_products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS premium_tool_products_select_public ON public.premium_tool_products;
CREATE POLICY premium_tool_products_select_public
  ON public.premium_tool_products FOR SELECT
  USING (is_active = true OR public.admin_has_permission('finance_transactions', 'read'));

ALTER TABLE public.premium_tool_purchases ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS premium_tool_purchases_select_own_or_admin ON public.premium_tool_purchases;
CREATE POLICY premium_tool_purchases_select_own_or_admin
  ON public.premium_tool_purchases FOR SELECT
  USING (user_id = auth.uid() OR public.admin_has_permission('finance_transactions', 'read'));
