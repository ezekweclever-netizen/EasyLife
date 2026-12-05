-- ============================================================================
-- Migration: 20261205000100_stage1_paid_verification_and_role_separation.sql
-- Stage 1: Paid Verification Badge System (DB, Payments, State Machine, Audit)
--          + Strict One Account = One Primary Role Security & RLS Enforcement
--
-- Rules Enforced:
--   1. No mandatory document-upload requirements or document-review tables.
--   2. Categories: professional (₦3,000), business (₦7,500), employer (₦10,000).
--   3. Initial validity: 12 months from administrator approval; configurable in DB.
--   4. Payment confirmation ALWAYS moves application to 'under_review' — NEVER
--      activates a public verification badge automatically.
--   5. All 10 statuses supported with DB-level invariants and append-only history.
--   6. Strict One Account = One Primary Role (customer, professional, business,
--      employer, admin) enforced across profiles, user_roles, RLS, and RPCs.
--   7. Zero deletion of existing user accounts or user data.
-- ============================================================================

BEGIN;

-- ============================================================================
-- SECTION 1: AUTHORITATIVE PRIMARY ROLE HELPER & SINGLE-ROLE ENFORCEMENT
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_user_primary_role(p_user_id uuid)
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p.primary_role
  FROM public.profiles p
  WHERE p.id = p_user_id
    AND p.deleted_at IS NULL
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_user_primary_role(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_user_primary_role(uuid) TO authenticated, service_role, anon;

-- 1A. Safely reconcile any conflicting user_roles rows WITHOUT deleting accounts/data.
--     Keep profiles.primary_role as the single authoritative primary role.
UPDATE public.user_roles ur
SET
  is_active = false,
  revoked_at = COALESCE(ur.revoked_at, now())
FROM public.profiles p
WHERE p.id = ur.user_id
  AND ur.is_active = true
  AND ur.revoked_at IS NULL
  AND ur.role IN (
    'customer'::public.user_role,
    'professional'::public.user_role,
    'business'::public.user_role,
    'employer'::public.user_role,
    'admin'::public.user_role
  )
  AND ur.role <> p.primary_role;

-- Ensure every active profile has its matching primary role row in public.user_roles
INSERT INTO public.user_roles (user_id, role, is_active)
SELECT p.id, p.primary_role, true
FROM public.profiles p
WHERE p.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = p.id
      AND ur.role = p.primary_role
      AND ur.is_active = true
      AND ur.revoked_at IS NULL
  )
ON CONFLICT (user_id, role) DO UPDATE SET
  is_active = true,
  revoked_at = NULL;

-- 1B. Unique partial index guaranteeing at most ONE active primary role per user
DROP INDEX IF EXISTS idx_user_roles_one_active_primary_role;
CREATE UNIQUE INDEX idx_user_roles_one_active_primary_role
  ON public.user_roles (user_id)
  WHERE is_active = true
    AND revoked_at IS NULL
    AND role IN (
      'customer'::public.user_role,
      'professional'::public.user_role,
      'business'::public.user_role,
      'employer'::public.user_role,
      'admin'::public.user_role
    );

-- 1C. Trigger on public.profiles: prevent non-admin users from altering primary_role
--     and synchronize user_roles whenever service_role or an admin updates primary_role.
CREATE OR REPLACE FUNCTION public.enforce_single_primary_role_on_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_is_service boolean := (
    session_user IN ('postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
  );
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.primary_role IS DISTINCT FROM OLD.primary_role THEN
    -- Block any authenticated non-admin caller from tampering with primary_role
    IF v_caller_uid IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'PRIMARY_ROLE_IMMUTABLE: Users cannot modify their own primary role. One account may hold only one primary role.';
    END IF;

    -- Also guard non-service anonymous/unknown sessions
    IF v_caller_uid IS NULL AND NOT v_is_service THEN
      RAISE EXCEPTION 'PRIMARY_ROLE_IMMUTABLE: Unauthorised primary role modification.';
    END IF;

    -- Admin exclusivity invariant: never switch an admin account away or elevate casually without clearing old roles
    IF OLD.primary_role = 'admin'::public.user_role AND NEW.primary_role <> 'admin'::public.user_role AND NOT v_is_service THEN
      RAISE EXCEPTION 'ADMIN_ROLE_EXCLUSIVE: Cannot downgrade an Admin account primary_role directly.';
    END IF;

    -- Keep user_roles strictly synchronized to the single authoritative primary_role
    UPDATE public.user_roles
    SET is_active = false,
        revoked_at = COALESCE(revoked_at, now())
    WHERE user_id = NEW.id
      AND is_active = true
      AND revoked_at IS NULL
      AND role <> NEW.primary_role
      AND role IN (
        'customer'::public.user_role,
        'professional'::public.user_role,
        'business'::public.user_role,
        'employer'::public.user_role,
        'admin'::public.user_role
      );

    INSERT INTO public.user_roles (user_id, role, is_active, revoked_at)
    VALUES (NEW.id, NEW.primary_role, true, NULL)
    ON CONFLICT (user_id, role) DO UPDATE SET
      is_active = true,
      revoked_at = NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_admin_exclusivity ON public.profiles;
DROP TRIGGER IF EXISTS trg_profiles_single_primary_role ON public.profiles;
CREATE TRIGGER trg_profiles_single_primary_role
  BEFORE INSERT OR UPDATE OF primary_role ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_single_primary_role_on_profiles();

-- 1D. Trigger on public.user_roles: prevent multiple active primary roles & role tampering
CREATE OR REPLACE FUNCTION public.enforce_single_primary_role_on_user_roles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_primary_role public.user_role;
  v_is_primary_role boolean;
BEGIN
  v_is_primary_role := NEW.role IN (
    'customer'::public.user_role,
    'professional'::public.user_role,
    'business'::public.user_role,
    'employer'::public.user_role,
    'admin'::public.user_role
  );

  -- Non-admins cannot mutate user_roles
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only platform administrators may manage role assignments.';
  END IF;

  IF NEW.is_active = true AND NEW.revoked_at IS NULL AND v_is_primary_role THEN
    SELECT primary_role INTO v_primary_role
    FROM public.profiles
    WHERE id = NEW.user_id;

    IF v_primary_role IS NOT NULL AND v_primary_role <> NEW.role THEN
      RAISE EXCEPTION 'ONE_PRIMARY_ROLE_ONLY: Account holds primary_role "%" and cannot also hold active primary role "%".', v_primary_role, NEW.role;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_roles_admin_exclusivity ON public.user_roles;
DROP TRIGGER IF EXISTS trg_user_roles_single_primary_role ON public.user_roles;
CREATE TRIGGER trg_user_roles_single_primary_role
  BEFORE INSERT OR UPDATE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_single_primary_role_on_user_roles();

-- 1E. Tighten RLS policies on profiles & role-specific tables for role separation
DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles
  FOR UPDATE
  USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (
    (
      auth.uid() = id
      AND primary_role = public.get_user_primary_role(auth.uid())
      AND is_suspended = (SELECT p.is_suspended FROM public.profiles p WHERE p.id = auth.uid())
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS pro_profiles_write_own ON public.professional_profiles;
CREATE POLICY pro_profiles_write_own
  ON public.professional_profiles
  FOR INSERT
  WITH CHECK (
    (user_id = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'professional'::public.user_role)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS pro_profiles_update_own_or_admin ON public.professional_profiles;
CREATE POLICY pro_profiles_update_own_or_admin
  ON public.professional_profiles
  FOR UPDATE
  USING (
    (user_id = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'professional'::public.user_role)
    OR public.is_admin()
  )
  WITH CHECK (
    (user_id = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'professional'::public.user_role)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS businesses_insert_own ON public.businesses;
CREATE POLICY businesses_insert_own
  ON public.businesses
  FOR INSERT
  WITH CHECK (
    (owner_id = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'business'::public.user_role)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS businesses_update_owner_or_admin ON public.businesses;
CREATE POLICY businesses_update_owner_or_admin
  ON public.businesses
  FOR UPDATE
  USING (
    (owner_id = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'business'::public.user_role)
    OR public.is_admin()
  )
  WITH CHECK (
    (owner_id = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'business'::public.user_role)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS employer_profiles_insert_own ON public.employer_profiles;
CREATE POLICY employer_profiles_insert_own
  ON public.employer_profiles
  FOR INSERT
  WITH CHECK (
    (user_id = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'employer'::public.user_role)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS employer_profiles_update_own ON public.employer_profiles;
CREATE POLICY employer_profiles_update_own
  ON public.employer_profiles
  FOR UPDATE
  USING (
    (user_id = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'employer'::public.user_role)
    OR public.is_moderator()
  )
  WITH CHECK (
    (user_id = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'employer'::public.user_role)
    OR public.is_moderator()
  );

DROP POLICY IF EXISTS job_vacancies_insert_own ON public.job_vacancies;
CREATE POLICY job_vacancies_insert_own
  ON public.job_vacancies
  FOR INSERT
  WITH CHECK (
    (posted_by = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'employer'::public.user_role)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS job_vacancies_update_own ON public.job_vacancies;
CREATE POLICY job_vacancies_update_own
  ON public.job_vacancies
  FOR UPDATE
  USING (
    (posted_by = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'employer'::public.user_role)
    OR public.is_moderator()
  )
  WITH CHECK (
    (posted_by = auth.uid() AND public.get_user_primary_role(auth.uid()) = 'employer'::public.user_role)
    OR public.is_moderator()
  );

-- 1F. Harden create_business_account RPC so only 'business' primary_role (or admin) can create a business
CREATE OR REPLACE FUNCTION public.create_business_account(
  p_owner_id uuid,
  p_name text,
  p_slug text,
  p_contact_email text,
  p_contact_phone text DEFAULT NULL::text,
  p_industry text DEFAULT NULL::text,
  p_registration_number text DEFAULT NULL::text,
  p_city text DEFAULT 'Port Harcourt'::text,
  p_state text DEFAULT 'Rivers State'::text,
  p_address text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id UUID;
  v_existing UUID;
  v_owner_role public.user_role;
BEGIN
  IF session_user NOT IN ('postgres', 'supabase_admin')
     AND COALESCE(auth.role(), '') <> 'service_role' THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN: Authentication required to create a business account.';
    END IF;
    IF p_owner_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'FORBIDDEN: Cannot create a business account for another user.';
    END IF;
  END IF;

  v_owner_role := public.get_user_primary_role(p_owner_id);
  IF v_owner_role IS DISTINCT FROM 'business'::public.user_role AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'ROLE_FORBIDDEN: Only Business accounts may create a Business Hub listing. Your account role is "%".', COALESCE(v_owner_role::text, 'unknown');
  END IF;

  SELECT id INTO v_existing FROM public.businesses WHERE slug = lower(trim(p_slug));
  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'A business with slug "%" already exists.', p_slug;
  END IF;

  INSERT INTO public.businesses (
    owner_id,
    name,
    slug,
    contact_email,
    contact_phone,
    industry,
    registration_number,
    city,
    state,
    address,
    verification_status,
    is_active
  ) VALUES (
    p_owner_id,
    trim(p_name),
    lower(trim(p_slug)),
    lower(trim(p_contact_email)),
    p_contact_phone,
    p_industry,
    p_registration_number,
    p_city,
    p_state,
    p_address,
    'approved',
    true
  ) RETURNING id INTO v_business_id;

  INSERT INTO public.business_members (
    business_id,
    user_id,
    member_role,
    permissions,
    is_active
  ) VALUES (
    v_business_id,
    p_owner_id,
    'owner',
    '["all"]'::jsonb,
    true
  ) ON CONFLICT (business_id, user_id) DO NOTHING;

  INSERT INTO public.business_locations (
    business_id,
    name,
    address,
    city,
    state,
    contact_phone,
    is_headquarters
  ) VALUES (
    v_business_id,
    'Headquarters',
    COALESCE(p_address, 'Main Office, ' || p_city),
    p_city,
    p_state,
    p_contact_phone,
    true
  );

  RETURN jsonb_build_object(
    'success', true,
    'business_id', v_business_id,
    'name', p_name,
    'slug', p_slug
  );
END;
$function$;

-- ============================================================================
-- SECTION 2: PAID VERIFICATION BADGE DATABASE STRUCTURE (NO DOCUMENT UPLOADS)
-- ============================================================================

DO $$
BEGIN
  CREATE TYPE public.verification_category AS ENUM (
    'professional',
    'business',
    'employer'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE public.paid_verification_status AS ENUM (
    'not_applied',
    'awaiting_payment',
    'payment_failed',
    'under_review',
    'additional_info_required',
    'approved',
    'rejected',
    'expired',
    'suspended',
    'revoked'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE public.verification_payment_status AS ENUM (
    'initialized',
    'pending',
    'success',
    'failed',
    'abandoned',
    'mismatch_rejected'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 2A. Admin-Configurable Verification Pricing & Validity Configuration
CREATE TABLE IF NOT EXISTS public.verification_pricing_configs (
  category public.verification_category PRIMARY KEY,
  display_name TEXT NOT NULL,
  badge_label TEXT NOT NULL,
  price_kobo BIGINT NOT NULL CHECK (price_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  validity_months SMALLINT NOT NULL DEFAULT 12 CHECK (validity_months BETWEEN 1 AND 60),
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  description TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.verification_pricing_configs (
  category, display_name, badge_label, price_kobo, currency_code, validity_months, is_enabled, description
) VALUES
  (
    'professional',
    'Verified Professional',
    'Verified Professional',
    300000,
    'NGN',
    12,
    true,
    'Annual paid verification badge programme for EasyLife Professional accounts (subject to administrator review and approval).'
  ),
  (
    'business',
    'Verified Business',
    'Verified Business',
    750000,
    'NGN',
    12,
    true,
    'Annual paid verification badge programme for EasyLife Business Hub accounts (subject to administrator review and approval).'
  ),
  (
    'employer',
    'Verified Employer',
    'Verified Employer',
    1000000,
    'NGN',
    12,
    true,
    'Annual paid verification badge programme for EasyLife Employer accounts (subject to administrator review and approval).'
  )
ON CONFLICT (category) DO NOTHING;

-- 2B. Verification Applications (supports initial applications, renewals, admin decisions, suspension, revocation)
CREATE TABLE IF NOT EXISTS public.verification_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category public.verification_category NOT NULL,
  status public.paid_verification_status NOT NULL DEFAULT 'awaiting_payment',
  is_renewal BOOLEAN NOT NULL DEFAULT false,
  previous_application_id UUID REFERENCES public.verification_applications(id) ON DELETE SET NULL,
  fee_kobo BIGINT NOT NULL CHECK (fee_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  validity_months SMALLINT NOT NULL DEFAULT 12 CHECK (validity_months BETWEEN 1 AND 60),
  application_notes TEXT,
  additional_info_request TEXT,
  additional_info_requested_at TIMESTAMPTZ,
  additional_info_requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  additional_info_response TEXT,
  additional_info_responded_at TIMESTAMPTZ,
  admin_notes TEXT,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  rejection_reason TEXT,
  activated_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  suspended_at TIMESTAMPTZ,
  suspended_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  suspension_reason TEXT,
  reinstated_at TIMESTAMPTZ,
  reinstated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reinstatement_reason TEXT,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  revocation_reason TEXT,
  is_badge_active BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- CRITICAL INVARIANT 1: Badge can ONLY be active when admin-approved with valid timestamps
  CONSTRAINT verification_badge_requires_admin_approval_chk CHECK (
    NOT is_badge_active
    OR (
      status = 'approved'::public.paid_verification_status
      AND approved_at IS NOT NULL
      AND reviewed_by IS NOT NULL
      AND activated_at IS NOT NULL
      AND expires_at IS NOT NULL
    )
  ),
  -- CRITICAL INVARIANT 2: Approved status ALWAYS requires administrator attribution and expiry
  CONSTRAINT verification_approved_requires_admin_chk CHECK (
    status <> 'approved'::public.paid_verification_status
    OR (
      approved_at IS NOT NULL
      AND reviewed_by IS NOT NULL
      AND activated_at IS NOT NULL
      AND expires_at IS NOT NULL
    )
  ),
  -- CRITICAL INVARIANT 3: Rejected status requires reason
  CONSTRAINT verification_rejected_requires_reason_chk CHECK (
    status <> 'rejected'::public.paid_verification_status
    OR (rejection_reason IS NOT NULL AND char_length(trim(rejection_reason)) >= 3)
  ),
  -- CRITICAL INVARIANT 4: Suspended & Revoked statuses never allow active badge
  CONSTRAINT verification_suspended_revoked_inactive_chk CHECK (
    status NOT IN (
      'not_applied'::public.paid_verification_status,
      'awaiting_payment'::public.paid_verification_status,
      'payment_failed'::public.paid_verification_status,
      'under_review'::public.paid_verification_status,
      'additional_info_required'::public.paid_verification_status,
      'rejected'::public.paid_verification_status,
      'expired'::public.paid_verification_status,
      'suspended'::public.paid_verification_status,
      'revoked'::public.paid_verification_status
    )
    OR is_badge_active = false
  )
);

CREATE INDEX IF NOT EXISTS idx_verification_apps_user_created
  ON public.verification_applications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_apps_category_status
  ON public.verification_applications (category, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_apps_active_badge
  ON public.verification_applications (user_id, category, expires_at DESC)
  WHERE is_badge_active = true AND status = 'approved';

-- Prevent duplicate simultaneous open review applications per (user_id, category, is_renewal)
CREATE UNIQUE INDEX IF NOT EXISTS idx_verification_apps_one_open_in_progress
  ON public.verification_applications (user_id, category, is_renewal)
  WHERE status IN ('under_review', 'additional_info_required');

-- 2C. Verification Payments (Paystack transaction tracking & reconciliation)
CREATE TABLE IF NOT EXISTS public.verification_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES public.verification_applications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category public.verification_category NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  paystack_transaction_id TEXT UNIQUE,
  paystack_access_code TEXT,
  authorization_url TEXT,
  expected_amount_kobo BIGINT NOT NULL CHECK (expected_amount_kobo > 0),
  paid_amount_kobo BIGINT,
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  paid_currency_code TEXT,
  status public.verification_payment_status NOT NULL DEFAULT 'initialized',
  gateway_response TEXT,
  channel TEXT,
  mismatch_reason TEXT,
  paid_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  reconciled_at TIMESTAMPTZ,
  webhook_event_id TEXT,
  raw_verify_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_webhook_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  payment_transaction_id UUID REFERENCES public.payment_transactions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_verification_payments_app
  ON public.verification_payments (application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_payments_user
  ON public.verification_payments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_payments_status
  ON public.verification_payments (status, created_at DESC);

-- 2D. Verification Status History (Append-only immutable history)
CREATE TABLE IF NOT EXISTS public.verification_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES public.verification_applications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  from_status public.paid_verification_status,
  to_status public.paid_verification_status NOT NULL,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_verification_history_app
  ON public.verification_status_history (application_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_verification_history_user
  ON public.verification_status_history (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_verification_history_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'VERIFICATION_HISTORY_IMMUTABLE: verification_status_history is append-only.';
END;
$$;

DROP TRIGGER IF EXISTS trg_verification_history_immutable ON public.verification_status_history;
CREATE TRIGGER trg_verification_history_immutable
  BEFORE UPDATE OR DELETE ON public.verification_status_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_verification_history_mutation();

-- 2E. Paystack Webhook Idempotency Ledger for Verification Events
CREATE TABLE IF NOT EXISTS public.verification_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  reference TEXT,
  paystack_event_id TEXT,
  signature_valid BOOLEAN NOT NULL DEFAULT true,
  processing_status TEXT NOT NULL DEFAULT 'received',
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_verification_webhook_events_ref
  ON public.verification_webhook_events (reference, created_at DESC);

-- ============================================================================
-- SECTION 3: VERIFICATION SECURITY TRIGGERS & STATE-MACHINE RPCS
-- ============================================================================

-- 3A. Guard trigger on verification_applications: enforce role matching & block user tampering
CREATE OR REPLACE FUNCTION public.guard_verification_application_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user_role public.user_role;
  v_caller_uid uuid := auth.uid();
  v_is_service boolean := (
    session_user IN ('postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
  );
BEGIN
  NEW.updated_at := now();

  -- Verify user's primary role matches the verification category
  v_user_role := public.get_user_primary_role(NEW.user_id);
  IF v_user_role IS NULL OR v_user_role::text <> NEW.category::text THEN
    RAISE EXCEPTION 'VERIFICATION_CATEGORY_ROLE_MISMATCH: Account with primary role "%" cannot hold a "%" verification application.',
      COALESCE(v_user_role::text, 'unknown'), NEW.category::text;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_caller_uid IS NOT NULL AND NOT public.is_admin() THEN
      IF NEW.user_id <> v_caller_uid THEN
        RAISE EXCEPTION 'FORBIDDEN: Cannot create a verification application for another user.';
      END IF;
      IF NEW.status <> 'awaiting_payment'::public.paid_verification_status OR NEW.is_badge_active = true THEN
        RAISE EXCEPTION 'FORBIDDEN: New verification applications must start in awaiting_payment with inactive badge.';
      END IF;
      IF NEW.reviewed_by IS NOT NULL OR NEW.approved_at IS NOT NULL OR NEW.activated_at IS NOT NULL OR NEW.expires_at IS NOT NULL THEN
        RAISE EXCEPTION 'FORBIDDEN: Users cannot set approval or activation metadata.';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Block non-admin authenticated callers from altering status, badge state, or admin review fields
    IF v_caller_uid IS NOT NULL AND NOT public.is_admin() AND NOT v_is_service THEN
      IF NEW.status IS DISTINCT FROM OLD.status
         OR NEW.is_badge_active IS DISTINCT FROM OLD.is_badge_active
         OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
         OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
         OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
         OR NEW.rejected_at IS DISTINCT FROM OLD.rejected_at
         OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
         OR NEW.activated_at IS DISTINCT FROM OLD.activated_at
         OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
         OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
         OR NEW.suspension_reason IS DISTINCT FROM OLD.suspension_reason
         OR NEW.reinstated_at IS DISTINCT FROM OLD.reinstated_at
         OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
         OR NEW.revocation_reason IS DISTINCT FROM OLD.revocation_reason
         OR NEW.admin_notes IS DISTINCT FROM OLD.admin_notes
         OR NEW.fee_kobo IS DISTINCT FROM OLD.fee_kobo
         OR NEW.validity_months IS DISTINCT FROM OLD.validity_months
         OR NEW.category IS DISTINCT FROM OLD.category
         OR NEW.user_id IS DISTINCT FROM OLD.user_id
         OR NEW.additional_info_request IS DISTINCT FROM OLD.additional_info_request THEN
        RAISE EXCEPTION 'FORBIDDEN: Users cannot modify verification status, badge state, or administrator review fields.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_verification_applications ON public.verification_applications;
CREATE TRIGGER trg_guard_verification_applications
  BEFORE INSERT OR UPDATE ON public.verification_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_verification_application_mutation();

-- 3B. Atomic Paystack payment outcome recorder (NEVER auto-approves badge — moves to under_review ONLY!)
CREATE OR REPLACE FUNCTION public.record_verification_payment_outcome(
  p_reference TEXT,
  p_outcome TEXT, -- 'success' | 'failed' | 'abandoned' | 'pending' | 'mismatch_rejected'
  p_paid_amount_kobo BIGINT DEFAULT NULL,
  p_paid_currency TEXT DEFAULT NULL,
  p_paystack_transaction_id TEXT DEFAULT NULL,
  p_channel TEXT DEFAULT NULL,
  p_gateway_response TEXT DEFAULT NULL,
  p_paid_at TIMESTAMPTZ DEFAULT NULL,
  p_mismatch_reason TEXT DEFAULT NULL,
  p_webhook_event_id TEXT DEFAULT NULL,
  p_source TEXT DEFAULT 'verify', -- 'verify' | 'webhook' | 'reconcile'
  p_raw_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_payment RECORD;
  v_app RECORD;
  v_target_payment_status public.verification_payment_status;
  v_next_app_status public.paid_verification_status;
  v_already_finalized boolean := false;
BEGIN
  -- Restrict to server-side service_role / postgres / admin only
  IF session_user NOT IN ('postgres', 'supabase_admin')
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only server payment verification or administrators may record verification payment outcomes.';
  END IF;

  -- Lock payment row for atomic idempotency
  SELECT * INTO v_payment
  FROM public.verification_payments
  WHERE reference = p_reference
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'PAYMENT_NOT_FOUND', 'message', 'Verification payment reference not found.');
  END IF;

  SELECT * INTO v_app
  FROM public.verification_applications
  WHERE id = v_payment.application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'APPLICATION_NOT_FOUND', 'message', 'Linked verification application not found.');
  END IF;

  -- Idempotency: if payment already succeeded, do not double-transition or regress status
  IF v_payment.status = 'success'::public.verification_payment_status THEN
    v_already_finalized := true;
    UPDATE public.verification_payments
    SET
      reconciled_at = CASE WHEN p_source = 'reconcile' THEN now() ELSE reconciled_at END,
      raw_webhook_payload = CASE WHEN p_source = 'webhook' AND p_raw_payload <> '{}'::jsonb THEN p_raw_payload ELSE raw_webhook_payload END,
      updated_at = now()
    WHERE id = v_payment.id;

    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'payment_status', v_payment.status::text,
      'application_id', v_app.id,
      'application_status', v_app.status::text,
      'is_badge_active', v_app.is_badge_active
    );
  END IF;

  -- Validate outcome strictly against expected_amount_kobo and currency_code
  IF p_outcome = 'success' THEN
    IF p_paid_amount_kobo IS NULL OR p_paid_amount_kobo <> v_payment.expected_amount_kobo THEN
      v_target_payment_status := 'mismatch_rejected'::public.verification_payment_status;
      p_mismatch_reason := COALESCE(
        p_mismatch_reason,
        format('Amount mismatch: expected %s kobo, received %s kobo.', v_payment.expected_amount_kobo, COALESCE(p_paid_amount_kobo::text, 'null'))
      );
    ELSIF p_paid_currency IS NULL OR upper(trim(p_paid_currency)) <> v_payment.currency_code THEN
      v_target_payment_status := 'mismatch_rejected'::public.verification_payment_status;
      p_mismatch_reason := COALESCE(
        p_mismatch_reason,
        format('Currency mismatch: expected %s, received %s.', v_payment.currency_code, COALESCE(p_paid_currency, 'null'))
      );
    ELSE
      v_target_payment_status := 'success'::public.verification_payment_status;
    END IF;
  ELSIF p_outcome = 'mismatch_rejected' THEN
    v_target_payment_status := 'mismatch_rejected'::public.verification_payment_status;
  ELSIF p_outcome = 'failed' THEN
    v_target_payment_status := 'failed'::public.verification_payment_status;
  ELSIF p_outcome = 'abandoned' THEN
    v_target_payment_status := 'abandoned'::public.verification_payment_status;
  ELSE
    v_target_payment_status := 'pending'::public.verification_payment_status;
  END IF;

  -- Update verification_payments record
  UPDATE public.verification_payments
  SET
    status = v_target_payment_status,
    paid_amount_kobo = COALESCE(p_paid_amount_kobo, paid_amount_kobo),
    paid_currency_code = COALESCE(upper(trim(p_paid_currency)), paid_currency_code),
    paystack_transaction_id = COALESCE(NULLIF(trim(p_paystack_transaction_id), ''), paystack_transaction_id),
    channel = COALESCE(NULLIF(trim(p_channel), ''), channel),
    gateway_response = COALESCE(NULLIF(trim(p_gateway_response), ''), gateway_response),
    mismatch_reason = COALESCE(p_mismatch_reason, mismatch_reason),
    paid_at = CASE WHEN v_target_payment_status = 'success' THEN COALESCE(p_paid_at, now()) ELSE paid_at END,
    verified_at = CASE WHEN p_source IN ('verify', 'reconcile') THEN now() ELSE verified_at END,
    reconciled_at = CASE WHEN p_source = 'reconcile' THEN now() ELSE reconciled_at END,
    webhook_event_id = COALESCE(p_webhook_event_id, webhook_event_id),
    raw_verify_payload = CASE WHEN p_source IN ('verify', 'reconcile') AND p_raw_payload <> '{}'::jsonb THEN p_raw_payload ELSE raw_verify_payload END,
    raw_webhook_payload = CASE WHEN p_source = 'webhook' AND p_raw_payload <> '{}'::jsonb THEN p_raw_payload ELSE raw_webhook_payload END,
    updated_at = now()
  WHERE id = v_payment.id;

  -- Mirror status into existing payment_transactions ledger if linked
  IF v_payment.payment_transaction_id IS NOT NULL THEN
    UPDATE public.payment_transactions
    SET
      status = CASE
        WHEN v_target_payment_status = 'success' THEN 'successful'
        WHEN v_target_payment_status IN ('failed', 'mismatch_rejected') THEN 'failed'
        WHEN v_target_payment_status = 'abandoned' THEN 'abandoned'
        ELSE 'pending'
      END,
      paystack_reference = COALESCE(NULLIF(trim(p_paystack_transaction_id), ''), paystack_reference),
      gateway_response = COALESCE(p_mismatch_reason, NULLIF(trim(p_gateway_response), ''), gateway_response),
      paid_at = CASE WHEN v_target_payment_status = 'success' THEN COALESCE(p_paid_at, now()) ELSE paid_at END,
      updated_at = now()
    WHERE id = v_payment.payment_transaction_id;
  END IF;

  -- Application status transitions:
  -- CRITICAL: Verified payment moves application ONLY to 'under_review' — NEVER 'approved' and NEVER sets is_badge_active = true!
  v_next_app_status := v_app.status;
  IF v_target_payment_status = 'success'::public.verification_payment_status THEN
    IF v_app.status IN ('awaiting_payment'::public.paid_verification_status, 'payment_failed'::public.paid_verification_status) THEN
      v_next_app_status := 'under_review'::public.paid_verification_status;
      UPDATE public.verification_applications
      SET
        status = v_next_app_status,
        is_badge_active = false,
        updated_at = now()
      WHERE id = v_app.id;

      INSERT INTO public.verification_status_history (
        application_id, user_id, from_status, to_status, actor_user_id, actor_role, reason, metadata
      ) VALUES (
        v_app.id,
        v_app.user_id,
        v_app.status,
        v_next_app_status,
        NULL,
        'system',
        'Payment verified via Paystack. Application queued for mandatory administrator review.',
        jsonb_build_object(
          'reference', p_reference,
          'source', p_source,
          'paid_amount_kobo', p_paid_amount_kobo,
          'currency', upper(trim(p_paid_currency))
        )
      );
    END IF;
  ELSIF v_target_payment_status IN (
    'failed'::public.verification_payment_status,
    'abandoned'::public.verification_payment_status,
    'mismatch_rejected'::public.verification_payment_status
  ) THEN
    IF v_app.status = 'awaiting_payment'::public.paid_verification_status THEN
      v_next_app_status := 'payment_failed'::public.paid_verification_status;
      UPDATE public.verification_applications
      SET
        status = v_next_app_status,
        is_badge_active = false,
        updated_at = now()
      WHERE id = v_app.id;

      INSERT INTO public.verification_status_history (
        application_id, user_id, from_status, to_status, actor_user_id, actor_role, reason, metadata
      ) VALUES (
        v_app.id,
        v_app.user_id,
        v_app.status,
        v_next_app_status,
        NULL,
        'system',
        COALESCE(p_mismatch_reason, p_gateway_response, 'Payment was not completed.'),
        jsonb_build_object(
          'reference', p_reference,
          'source', p_source,
          'payment_status', v_target_payment_status::text
        )
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', v_target_payment_status <> 'mismatch_rejected'::public.verification_payment_status,
    'idempotent', v_already_finalized,
    'payment_status', v_target_payment_status::text,
    'mismatch_reason', p_mismatch_reason,
    'application_id', v_app.id,
    'application_status', v_next_app_status::text,
    'is_badge_active', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_verification_payment_outcome(TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_verification_payment_outcome(TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, JSONB) TO service_role;

-- 3C. User written response to Additional Information Required (NO document uploads required)
CREATE OR REPLACE FUNCTION public.submit_verification_additional_info(
  p_application_id UUID,
  p_user_id UUID,
  p_response TEXT
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_app RECORD;
  v_cleaned TEXT := trim(COALESCE(p_response, ''));
BEGIN
  IF session_user NOT IN ('postgres', 'supabase_admin')
     AND COALESCE(auth.role(), '') <> 'service_role' THEN
    IF auth.uid() IS NULL OR auth.uid() <> p_user_id THEN
      RAISE EXCEPTION 'FORBIDDEN: You can only respond to your own verification application.';
    END IF;
  END IF;

  IF char_length(v_cleaned) < 5 OR char_length(v_cleaned) > 3000 THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Please provide a written clarification between 5 and 3,000 characters.');
  END IF;

  SELECT * INTO v_app
  FROM public.verification_applications
  WHERE id = p_application_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Verification application not found.');
  END IF;

  IF v_app.status <> 'additional_info_required'::public.paid_verification_status THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Additional information is not currently requested for this application.');
  END IF;

  UPDATE public.verification_applications
  SET
    additional_info_response = v_cleaned,
    additional_info_responded_at = now(),
    status = 'under_review'::public.paid_verification_status,
    is_badge_active = false,
    updated_at = now()
  WHERE id = v_app.id;

  INSERT INTO public.verification_status_history (
    application_id, user_id, from_status, to_status, actor_user_id, actor_role, reason, metadata
  ) VALUES (
    v_app.id,
    v_app.user_id,
    'additional_info_required'::public.paid_verification_status,
    'under_review'::public.paid_verification_status,
    p_user_id,
    v_app.category::text,
    'User submitted requested written clarification.',
    jsonb_build_object('response_length', char_length(v_cleaned))
  );

  RETURN jsonb_build_object(
    'ok', true,
    'application_id', v_app.id,
    'status', 'under_review'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_verification_additional_info(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_verification_additional_info(UUID, UUID, TEXT) TO authenticated, service_role;

-- 3D. Authoritative Administrator Decision RPC (approve, reject, request_info, suspend, reinstate, revoke)
CREATE OR REPLACE FUNCTION public.admin_decide_verification_application(
  p_application_id UUID,
  p_admin_user_id UUID,
  p_decision TEXT, -- 'approve' | 'reject' | 'request_info' | 'suspend' | 'reinstate' | 'revoke'
  p_reason TEXT DEFAULT NULL,
  p_admin_notes TEXT DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_app RECORD;
  v_prev_app RECORD;
  v_admin_role public.user_role;
  v_now TIMESTAMPTZ := now();
  v_next_status public.paid_verification_status;
  v_new_activated_at TIMESTAMPTZ;
  v_new_expires_at TIMESTAMPTZ;
  v_new_badge_active BOOLEAN := false;
  v_clean_reason TEXT := NULLIF(trim(COALESCE(p_reason, '')), '');
  v_clean_notes TEXT := NULLIF(trim(COALESCE(p_admin_notes, '')), '');
  v_has_verified_payment BOOLEAN := false;
BEGIN
  -- Verify caller is service_role or authenticated admin
  IF session_user NOT IN ('postgres', 'supabase_admin')
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only authorised administrators may execute verification decisions.';
  END IF;

  -- Verify p_admin_user_id is genuinely an active Admin account
  SELECT primary_role INTO v_admin_role
  FROM public.profiles
  WHERE id = p_admin_user_id
    AND is_active = true
    AND is_suspended = false
    AND deleted_at IS NULL;

  IF v_admin_role IS DISTINCT FROM 'admin'::public.user_role THEN
    RAISE EXCEPTION 'FORBIDDEN: Actor is not an active Platform Administrator.';
  END IF;

  SELECT * INTO v_app
  FROM public.verification_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'message', 'Verification application not found.');
  END IF;

  -- Prevent self-approval under any circumstance
  IF v_app.user_id = p_admin_user_id THEN
    RAISE EXCEPTION 'FORBIDDEN: Administrators cannot approve or decide their own verification.';
  END IF;

  IF p_decision = 'approve' THEN
    IF v_app.status NOT IN (
      'under_review'::public.paid_verification_status,
      'additional_info_required'::public.paid_verification_status
    ) THEN
      RETURN jsonb_build_object('ok', false, 'message', format('Cannot approve an application in status "%s". Payment must be verified first.', v_app.status::text));
    END IF;

    -- Confirm a verified successful payment exists for this application
    SELECT EXISTS (
      SELECT 1 FROM public.verification_payments vp
      WHERE vp.application_id = v_app.id
        AND vp.status = 'success'::public.verification_payment_status
        AND vp.paid_amount_kobo = vp.expected_amount_kobo
        AND vp.paid_currency_code = 'NGN'
    ) INTO v_has_verified_payment;

    IF NOT v_has_verified_payment THEN
      RETURN jsonb_build_object('ok', false, 'message', 'Cannot approve verification: no verified successful Paystack payment exists for this application.');
    END IF;

    v_next_status := 'approved'::public.paid_verification_status;
    v_new_activated_at := v_now;
    v_new_badge_active := true;

    -- Early renewal extends from existing active expiry; initial or post-expiry renewal starts from approval date
    IF v_app.is_renewal AND v_app.previous_application_id IS NOT NULL THEN
      SELECT * INTO v_prev_app
      FROM public.verification_applications
      WHERE id = v_app.previous_application_id;

      IF FOUND AND v_prev_app.status = 'approved'::public.paid_verification_status
         AND v_prev_app.expires_at IS NOT NULL
         AND v_prev_app.expires_at > v_now THEN
        v_new_expires_at := v_prev_app.expires_at + make_interval(months => v_app.validity_months);
      ELSE
        v_new_expires_at := v_now + make_interval(months => v_app.validity_months);
      END IF;
    ELSE
      v_new_expires_at := v_now + make_interval(months => v_app.validity_months);
    END IF;

    -- Deactivate any older approved badge record for the same user/category so only the latest approved record is active
    UPDATE public.verification_applications
    SET is_badge_active = false, updated_at = v_now
    WHERE user_id = v_app.user_id
      AND category = v_app.category
      AND id <> v_app.id
      AND is_badge_active = true;

    UPDATE public.verification_applications
    SET
      status = v_next_status,
      reviewed_by = p_admin_user_id,
      reviewed_at = v_now,
      approved_at = v_now,
      activated_at = v_new_activated_at,
      expires_at = v_new_expires_at,
      is_badge_active = v_new_badge_active,
      admin_notes = COALESCE(v_clean_notes, admin_notes),
      updated_at = v_now
    WHERE id = v_app.id;

  ELSIF p_decision = 'reject' THEN
    IF v_app.status NOT IN (
      'under_review'::public.paid_verification_status,
      'additional_info_required'::public.paid_verification_status
    ) THEN
      RETURN jsonb_build_object('ok', false, 'message', format('Cannot reject an application in status "%s".', v_app.status::text));
    END IF;
    IF v_clean_reason IS NULL OR char_length(v_clean_reason) < 3 THEN
      RETURN jsonb_build_object('ok', false, 'message', 'A rejection reason (at least 3 characters) is required.');
    END IF;

    v_next_status := 'rejected'::public.paid_verification_status;
    UPDATE public.verification_applications
    SET
      status = v_next_status,
      reviewed_by = p_admin_user_id,
      reviewed_at = v_now,
      rejected_at = v_now,
      rejection_reason = v_clean_reason,
      is_badge_active = false,
      admin_notes = COALESCE(v_clean_notes, admin_notes),
      updated_at = v_now
    WHERE id = v_app.id;

  ELSIF p_decision = 'request_info' THEN
    IF v_app.status <> 'under_review'::public.paid_verification_status THEN
      RETURN jsonb_build_object('ok', false, 'message', format('Additional information can only be requested while Under Review (current status: "%s").', v_app.status::text));
    END IF;
    IF v_clean_reason IS NULL OR char_length(v_clean_reason) < 5 THEN
      RETURN jsonb_build_object('ok', false, 'message', 'Please specify the written clarification needed from the applicant.');
    END IF;

    v_next_status := 'additional_info_required'::public.paid_verification_status;
    UPDATE public.verification_applications
    SET
      status = v_next_status,
      additional_info_request = v_clean_reason,
      additional_info_requested_at = v_now,
      additional_info_requested_by = p_admin_user_id,
      is_badge_active = false,
      admin_notes = COALESCE(v_clean_notes, admin_notes),
      updated_at = v_now
    WHERE id = v_app.id;

  ELSIF p_decision = 'suspend' THEN
    IF v_app.status <> 'approved'::public.paid_verification_status THEN
      RETURN jsonb_build_object('ok', false, 'message', 'Only an active approved verification may be suspended.');
    END IF;
    IF v_clean_reason IS NULL OR char_length(v_clean_reason) < 3 THEN
      RETURN jsonb_build_object('ok', false, 'message', 'A suspension reason is required.');
    END IF;

    v_next_status := 'suspended'::public.paid_verification_status;
    UPDATE public.verification_applications
    SET
      status = v_next_status,
      suspended_at = v_now,
      suspended_by = p_admin_user_id,
      suspension_reason = v_clean_reason,
      is_badge_active = false,
      admin_notes = COALESCE(v_clean_notes, admin_notes),
      updated_at = v_now
    WHERE id = v_app.id;

  ELSIF p_decision = 'reinstate' THEN
    IF v_app.status <> 'suspended'::public.paid_verification_status THEN
      RETURN jsonb_build_object('ok', false, 'message', 'Only a suspended verification may be reinstated.');
    END IF;
    IF v_clean_reason IS NULL OR char_length(v_clean_reason) < 3 THEN
      RETURN jsonb_build_object('ok', false, 'message', 'A reinstatement reason is required.');
    END IF;

    IF v_app.expires_at IS NOT NULL AND v_app.expires_at > v_now THEN
      v_next_status := 'approved'::public.paid_verification_status;
      v_new_badge_active := true;
    ELSE
      v_next_status := 'expired'::public.paid_verification_status;
      v_new_badge_active := false;
    END IF;

    UPDATE public.verification_applications
    SET
      status = v_next_status,
      reinstated_at = v_now,
      reinstated_by = p_admin_user_id,
      reinstatement_reason = v_clean_reason,
      is_badge_active = v_new_badge_active,
      admin_notes = COALESCE(v_clean_notes, admin_notes),
      updated_at = v_now
    WHERE id = v_app.id;

  ELSIF p_decision = 'revoke' THEN
    IF v_app.status NOT IN (
      'approved'::public.paid_verification_status,
      'suspended'::public.paid_verification_status,
      'under_review'::public.paid_verification_status,
      'additional_info_required'::public.paid_verification_status
    ) THEN
      RETURN jsonb_build_object('ok', false, 'message', format('Cannot revoke verification in status "%s".', v_app.status::text));
    END IF;
    IF v_clean_reason IS NULL OR char_length(v_clean_reason) < 3 THEN
      RETURN jsonb_build_object('ok', false, 'message', 'A revocation reason is required.');
    END IF;

    v_next_status := 'revoked'::public.paid_verification_status;
    UPDATE public.verification_applications
    SET
      status = v_next_status,
      revoked_at = v_now,
      revoked_by = p_admin_user_id,
      revocation_reason = v_clean_reason,
      is_badge_active = false,
      admin_notes = COALESCE(v_clean_notes, admin_notes),
      updated_at = v_now
    WHERE id = v_app.id;

  ELSE
    RETURN jsonb_build_object('ok', false, 'message', format('Unsupported decision "%s".', p_decision));
  END IF;

  -- Append immutable verification status history
  INSERT INTO public.verification_status_history (
    application_id, user_id, from_status, to_status, actor_user_id, actor_role, reason, metadata
  ) VALUES (
    v_app.id,
    v_app.user_id,
    v_app.status,
    v_next_status,
    p_admin_user_id,
    'admin',
    COALESCE(v_clean_reason, format('Administrator action: %s', p_decision)),
    jsonb_build_object(
      'decision', p_decision,
      'admin_notes', v_clean_notes,
      'activated_at', v_new_activated_at,
      'expires_at', COALESCE(v_new_expires_at, v_app.expires_at),
      'is_badge_active', v_new_badge_active
    )
  );

  -- Append platform-wide immutable administrative audit log
  INSERT INTO public.audit_logs (
    actor_user_id, actor_role, action, entity_type, entity_id, old_values, new_values, metadata
  ) VALUES (
    p_admin_user_id,
    'admin'::public.user_role,
    'verification_' || p_decision,
    'verification_application',
    v_app.id::text,
    jsonb_build_object('status', v_app.status::text, 'is_badge_active', v_app.is_badge_active),
    jsonb_build_object(
      'status', v_next_status::text,
      'is_badge_active', v_new_badge_active,
      'expires_at', COALESCE(v_new_expires_at, v_app.expires_at)
    ),
    jsonb_build_object(
      'reference_code', v_app.reference_code,
      'category', v_app.category::text,
      'target_user_id', v_app.user_id,
      'reason', v_clean_reason
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'application_id', v_app.id,
    'previous_status', v_app.status::text,
    'status', v_next_status::text,
    'is_badge_active', v_new_badge_active,
    'activated_at', COALESCE(v_new_activated_at, v_app.activated_at),
    'expires_at', COALESCE(v_new_expires_at, v_app.expires_at)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_decide_verification_application(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_decide_verification_application(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;

-- 3E. Server-side expiry processor (expires any approved verification whose expires_at <= now())
CREATE OR REPLACE FUNCTION public.expire_elapsed_verifications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row RECORD;
  v_count INTEGER := 0;
BEGIN
  IF session_user NOT IN ('postgres', 'supabase_admin')
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only system or administrators may run verification expiry processing.';
  END IF;

  FOR v_row IN
    SELECT id, user_id, status, expires_at
    FROM public.verification_applications
    WHERE status = 'approved'::public.paid_verification_status
      AND expires_at IS NOT NULL
      AND expires_at <= now()
    FOR UPDATE
  LOOP
    UPDATE public.verification_applications
    SET
      status = 'expired'::public.paid_verification_status,
      is_badge_active = false,
      updated_at = now()
    WHERE id = v_row.id;

    INSERT INTO public.verification_status_history (
      application_id, user_id, from_status, to_status, actor_user_id, actor_role, reason, metadata
    ) VALUES (
      v_row.id,
      v_row.user_id,
      v_row.status,
      'expired'::public.paid_verification_status,
      NULL,
      'system',
      'Verification validity period elapsed.',
      jsonb_build_object('expired_at', v_row.expires_at)
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_elapsed_verifications() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_elapsed_verifications() TO service_role;

-- ============================================================================
-- SECTION 4: ROW LEVEL SECURITY (RLS) ON ALL VERIFICATION TABLES
-- ============================================================================

ALTER TABLE public.verification_pricing_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_webhook_events ENABLE ROW LEVEL SECURITY;

-- 4A. verification_pricing_configs: public read, admin-only write
DROP POLICY IF EXISTS verification_pricing_public_read ON public.verification_pricing_configs;
CREATE POLICY verification_pricing_public_read
  ON public.verification_pricing_configs
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS verification_pricing_admin_manage ON public.verification_pricing_configs;
CREATE POLICY verification_pricing_admin_manage
  ON public.verification_pricing_configs
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4B. verification_applications: users view own, insert own (awaiting_payment only), admin manages all
DROP POLICY IF EXISTS verification_apps_select_own_or_admin ON public.verification_applications;
CREATE POLICY verification_apps_select_own_or_admin
  ON public.verification_applications
  FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS verification_apps_insert_own ON public.verification_applications;
CREATE POLICY verification_apps_insert_own
  ON public.verification_applications
  FOR INSERT
  WITH CHECK (
    (
      user_id = auth.uid()
      AND status = 'awaiting_payment'::public.paid_verification_status
      AND is_badge_active = false
      AND category::text = public.get_user_primary_role(auth.uid())::text
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS verification_apps_update_admin_only ON public.verification_applications;
CREATE POLICY verification_apps_update_admin_only
  ON public.verification_applications
  FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS verification_apps_delete_admin_only ON public.verification_applications;
CREATE POLICY verification_apps_delete_admin_only
  ON public.verification_applications
  FOR DELETE
  USING (public.is_admin());

-- 4C. verification_payments: users view own, writes strictly server/admin only
DROP POLICY IF EXISTS verification_payments_select_own_or_admin ON public.verification_payments;
CREATE POLICY verification_payments_select_own_or_admin
  ON public.verification_payments
  FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS verification_payments_admin_manage ON public.verification_payments;
CREATE POLICY verification_payments_admin_manage
  ON public.verification_payments
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4D. verification_status_history: users view own, admin views all (no client writes)
DROP POLICY IF EXISTS verification_history_select_own_or_admin ON public.verification_status_history;
CREATE POLICY verification_history_select_own_or_admin
  ON public.verification_status_history
  FOR SELECT
  USING (user_id = auth.uid() OR public.is_admin());

-- 4E. verification_webhook_events: strictly admin read-only
DROP POLICY IF EXISTS verification_webhook_events_admin_select ON public.verification_webhook_events;
CREATE POLICY verification_webhook_events_admin_select
  ON public.verification_webhook_events
  FOR SELECT
  USING (public.is_admin());

COMMIT;

NOTIFY pgrst, 'reload schema';
