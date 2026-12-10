-- ============================================================================
-- EasyLife Super Admin Revenue Stream Controls — Stage 4 Migration
--
-- Independent ON/OFF switches for all 8 approved EasyLife revenue streams.
-- Corporate Contract Revenue Management is explicitly excluded.
--
-- Guarantees:
-- 1. Independent toggle state per stream with user-facing disabled message
-- 2. Documented in-flight payment validity window (default 24h)
-- 3. Immutable append-only switch audit history (revenue_stream_control_history)
-- 4. Super Admin-only mutations (enforced in API + DB RLS)
-- 5. Zero impact on historical records, existing subscriptions, approved badges,
--    refunds/disputes, professional wallet balances, or pending withdrawals.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. REVENUE STREAM CONTROLS TABLE
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.revenue_stream_controls (
  stream_key TEXT PRIMARY KEY CHECK (stream_key IN (
    'booking_commission',
    'professional_subscription',
    'business_subscription',
    'employer_subscription',
    'verification_payment',
    'advertising',
    'job_posting',
    'premium_tools'
  )),
  display_name TEXT NOT NULL,
  description TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  disabled_message TEXT NOT NULL,
  in_flight_validity_hours INTEGER NOT NULL DEFAULT 24 CHECK (
    in_flight_validity_hours >= 1 AND in_flight_validity_hours <= 168
  ),
  display_order INTEGER NOT NULL DEFAULT 0,
  last_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  last_changed_by_name TEXT,
  last_change_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. IMMUTABLE REVENUE STREAM CONTROL AUDIT HISTORY TABLE
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.revenue_stream_control_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_key TEXT NOT NULL REFERENCES public.revenue_stream_controls(stream_key) ON DELETE RESTRICT,
  previous_status BOOLEAN NOT NULL,
  new_status BOOLEAN NOT NULL,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name TEXT,
  actor_email TEXT,
  reason TEXT,
  operation_result TEXT NOT NULL DEFAULT 'success' CHECK (
    operation_result IN ('success', 'denied', 'failed')
  ),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rev_stream_history_stream_created
  ON public.revenue_stream_control_history (stream_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rev_stream_history_created
  ON public.revenue_stream_control_history (created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_revenue_stream_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  RAISE EXCEPTION 'Revenue stream control audit history is immutable and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_revenue_stream_history_mutation ON public.revenue_stream_control_history;
CREATE TRIGGER trg_prevent_revenue_stream_history_mutation
  BEFORE UPDATE OR DELETE ON public.revenue_stream_control_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_revenue_stream_history_mutation();

-- ----------------------------------------------------------------------------
-- 3. SEED THE 8 APPROVED REVENUE STREAMS (IDEMPOTENT)
-- ----------------------------------------------------------------------------

INSERT INTO public.revenue_stream_controls (
  stream_key,
  display_name,
  description,
  is_enabled,
  disabled_message,
  in_flight_validity_hours,
  display_order
) VALUES
  (
    'booking_commission',
    'Booking Commissions',
    'Controls online booking payment checkout and platform booking commission collection on new service bookings.',
    true,
    'Online booking payments are temporarily paused by EasyLife administration. Existing bookings, wallet balances, and refunds remain unaffected.',
    24,
    1
  ),
  (
    'professional_subscription',
    'Professional Subscriptions',
    'Controls new subscription purchases and plan upgrades for service professionals.',
    true,
    'Professional subscription upgrades are temporarily paused by EasyLife administration. Existing active subscriptions remain intact.',
    24,
    2
  ),
  (
    'business_subscription',
    'Business Subscriptions',
    'Controls new subscription purchases and plan upgrades for Business accounts.',
    true,
    'Business subscription plans are temporarily paused by EasyLife administration. Existing active subscriptions remain intact.',
    24,
    3
  ),
  (
    'employer_subscription',
    'Employer Subscriptions',
    'Controls new recruitment subscription plans and upgrades for Employer hiring accounts.',
    true,
    'Employer subscription plans are temporarily paused by EasyLife administration. Existing active subscriptions remain intact.',
    24,
    4
  ),
  (
    'verification_payment',
    'Verification Payments',
    'Controls new paid verification badge payment initiation for Professionals, Businesses, and Employers.',
    true,
    'New paid verification badge payments are temporarily paused by EasyLife administration. Existing approved badges and pending reviews remain unaffected.',
    24,
    5
  ),
  (
    'advertising',
    'Advertising & Promotional Placements',
    'Controls paid featured listings, sponsored Business Hub placements, and homepage promotional campaigns.',
    true,
    'Paid promotional and advertising campaign purchases are temporarily paused by EasyLife administration. Active running campaigns remain unaffected.',
    24,
    6
  ),
  (
    'job_posting',
    'Job Posting & Recruitment Payments',
    'Controls paid Basic, Featured, and Premium job posting packages and recruitment add-ons.',
    true,
    'Paid job posting packages are temporarily paused by EasyLife administration. Existing active vacancies remain live.',
    24,
    7
  ),
  (
    'premium_tools',
    'Premium Tools & Digital Products',
    'Controls paid invoice/CV templates, document bundles, premium PDF exports, and tool credits. Existing free tools remain free.',
    true,
    'Premium tool upgrades and paid digital packages are temporarily paused by EasyLife administration. All free tools remain fully available.',
    24,
    8
  )
ON CONFLICT (stream_key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. SQL HELPER & ROW LEVEL SECURITY
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_revenue_stream_enabled(p_stream_key TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_enabled BOOLEAN;
BEGIN
  SELECT is_enabled INTO v_enabled
  FROM public.revenue_stream_controls
  WHERE stream_key = p_stream_key;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  RETURN v_enabled;
END;
$$;

-- RLS: Admin details & history restricted to authorised admins; public operational
-- status is exposed safely via /api/revenue-streams/status without admin metadata.
ALTER TABLE public.revenue_stream_controls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS revenue_stream_controls_select_admin ON public.revenue_stream_controls;
CREATE POLICY revenue_stream_controls_select_admin
  ON public.revenue_stream_controls
  FOR SELECT
  USING (
    public.admin_has_permission('revenue_controls', 'read')
    OR public.admin_has_permission('finance_transactions', 'read')
  );

ALTER TABLE public.revenue_stream_control_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS revenue_stream_history_select_admin ON public.revenue_stream_control_history;
CREATE POLICY revenue_stream_history_select_admin
  ON public.revenue_stream_control_history
  FOR SELECT
  USING (
    public.admin_has_permission('revenue_controls', 'read')
    OR public.admin_has_permission('audit_logs', 'read')
  );
