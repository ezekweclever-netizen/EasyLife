-- ============================================================================
-- Migration: 20261209000100_merge_business_employer_and_booking_media.sql
--
-- Purpose:
--   1. Fix booking attachment access in public.can_access_booking() so verified
--      professionals viewing open/submitted/pending service requests (as well as
--      assigned or quoted bookings) can retrieve customer-uploaded service photos
--      securely via RLS.
--   2. Merge legacy 'employer' and 'business' roles into one unified
--      Business/Employer primary role ('business' canonical value) without
--      deleting or losing ANY existing users, businesses, employer_profiles,
--      job_vacancies, job_applications, bookings, or active verification badges.
--   3. Update RLS policies, registration trigger (handle_new_auth_user), and
--      verification guards so unified Business/Employer accounts can manage
--      BOTH Business Hub profiles/promotions AND Job Vacancies/Applicants from
--      one single account and dashboard.
-- ============================================================================

BEGIN;

-- ============================================================================
-- PART 1: FIX BOOKING ACCESS & ATTACHMENTS VISIBILITY FOR PROFESSIONALS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.can_access_booking(p_booking_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.id = p_booking_id
      AND b.deleted_at IS NULL
      AND (
        b.customer_id = auth.uid()
        OR (b.business_id IS NOT NULL AND public.has_business_read_access(b.business_id))
        OR EXISTS (
          SELECT 1
          FROM public.professional_profiles pp
          WHERE pp.user_id = auth.uid()
            AND pp.deleted_at IS NULL
            AND (
              pp.id = b.professional_id
              OR EXISTS (
                SELECT 1
                FROM public.quotations q
                WHERE q.booking_id = b.id
                  AND q.professional_id = pp.id
              )
              OR (
                b.professional_id IS NULL
                AND b.status IN ('submitted', 'open', 'pending_pro_response', 'quoted')
                AND pp.verification_status = 'approved'
              )
            )
        )
        OR public.is_admin()
      )
  );
$$;

-- ============================================================================
-- PART 2: MERGE BUSINESS & EMPLOYER ROLES SAFELY (ZERO DATA LOSS)
-- ============================================================================

-- 2A. Update verification guard trigger first so migrating existing 'employer'
--     verification applications to 'business' succeeds cleanly and future
--     Business/Employer accounts match seamlessly.
CREATE OR REPLACE FUNCTION public.guard_verification_application_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user_role public.user_role;
  v_effective_role text;
  v_effective_cat text;
  v_caller_uid uuid := auth.uid();
  v_is_service boolean := (
    session_user IN ('postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
  );
BEGIN
  NEW.updated_at := now();

  v_user_role := public.get_user_primary_role(NEW.user_id);
  v_effective_role := CASE
    WHEN v_user_role::text IN ('business', 'employer') THEN 'business'
    ELSE COALESCE(v_user_role::text, '')
  END;
  v_effective_cat := CASE
    WHEN NEW.category::text IN ('business', 'employer') THEN 'business'
    ELSE NEW.category::text
  END;

  IF v_user_role IS NULL OR v_effective_role <> v_effective_cat THEN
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

-- 2B. Migrate all existing 'employer' accounts to unified 'business' (Business/Employer).
--     The AFTER UPDATE trigger trg_profiles_sync_user_roles automatically updates user_roles.
UPDATE public.profiles
SET primary_role = 'business'::public.user_role
WHERE primary_role = 'employer'::public.user_role;

-- Reconcile any leftover active 'employer' rows in user_roles
UPDATE public.user_roles
SET is_active = false,
    revoked_at = COALESCE(revoked_at, now())
WHERE role = 'employer'::public.user_role
  AND is_active = true
  AND revoked_at IS NULL;

INSERT INTO public.user_roles (user_id, role, is_active, revoked_at)
SELECT p.id, 'business'::public.user_role, true, NULL
FROM public.profiles p
WHERE p.primary_role = 'business'::public.user_role
  AND p.deleted_at IS NULL
ON CONFLICT (user_id, role) DO UPDATE SET
  is_active = true,
  revoked_at = NULL;

-- 2C. Ensure every existing employer_profiles owner also has a businesses record
--     (preserving all existing businesses untouched)
INSERT INTO public.businesses (
  owner_id,
  name,
  slug,
  contact_email,
  contact_phone,
  industry,
  business_category,
  city,
  state,
  verification_status,
  is_active,
  is_directory_listed
)
SELECT
  ep.user_id,
  ep.company_name,
  left(regexp_replace(lower(ep.company_name), '[^a-z0-9]+', '-', 'g'), 44) || '-' || left(replace(ep.user_id::text, '-', ''), 6),
  COALESCE(ep.contact_email, p.email, ''),
  COALESCE(ep.contact_phone, p.phone),
  'General Services',
  'General Services',
  COALESCE(ep.city, p.city, 'Port Harcourt'),
  COALESCE(ep.state, p.state, 'Rivers State'),
  'approved',
  true,
  true
FROM public.employer_profiles ep
JOIN public.profiles p ON p.id = ep.user_id
WHERE NOT EXISTS (
  SELECT 1 FROM public.businesses b WHERE b.owner_id = ep.user_id
)
ON CONFLICT (slug) DO NOTHING;

-- 2D. Ensure every existing businesses owner also has an employer_profiles record
--     so every Business/Employer account can immediately post jobs & manage applicants
INSERT INTO public.employer_profiles (
  user_id,
  company_name,
  slug,
  contact_email,
  contact_phone,
  city,
  state,
  verification_status,
  is_active
)
SELECT
  b.owner_id,
  b.name,
  left(regexp_replace(lower(b.name), '[^a-z0-9]+', '-', 'g'), 44) || '-' || left(replace(b.owner_id::text, '-', ''), 6),
  b.contact_email,
  b.contact_phone,
  COALESCE(b.city, 'Port Harcourt'),
  COALESCE(b.state, 'Rivers State'),
  'approved',
  true
FROM public.businesses b
WHERE NOT EXISTS (
  SELECT 1 FROM public.employer_profiles ep WHERE ep.user_id = b.owner_id
)
ON CONFLICT (slug) DO NOTHING;

-- Backfill employer_id on any job_vacancies that only had business_id set
UPDATE public.job_vacancies jv
SET employer_id = ep.id
FROM public.employer_profiles ep
WHERE jv.employer_id IS NULL
  AND jv.posted_by = ep.user_id;

-- Backfill business_id on any job_vacancies that only had employer_id set
UPDATE public.job_vacancies jv
SET business_id = b.id
FROM public.businesses b
WHERE jv.business_id IS NULL
  AND jv.posted_by = b.owner_id;

-- 2E. Migrate existing 'employer' verification applications & payments to 'business'
--     so existing approved Verified badges remain 100% active without re-paying!
UPDATE public.verification_applications
SET category = 'business'::public.verification_category
WHERE category = 'employer'::public.verification_category
  AND NOT EXISTS (
    SELECT 1
    FROM public.verification_applications va2
    WHERE va2.user_id = verification_applications.user_id
      AND va2.category = 'business'::public.verification_category
      AND va2.is_renewal = verification_applications.is_renewal
      AND va2.status IN ('under_review', 'additional_info_required')
  );

UPDATE public.verification_payments
SET category = 'business'::public.verification_category
WHERE category = 'employer'::public.verification_category;

-- Update unified verification pricing config display label for Business/Employer
UPDATE public.verification_pricing_configs
SET
  display_name = 'Verified Business/Employer',
  badge_label = 'Verified Business/Employer',
  description = 'Annual paid verification badge programme for unified EasyLife Business/Employer accounts covering Business Hub listings and job recruitment (subject to administrator review and approval).',
  updated_at = now()
WHERE category = 'business'::public.verification_category;

-- Keep legacy 'employer' pricing row disabled rather than deleted (preserves FK/history)
UPDATE public.verification_pricing_configs
SET
  is_enabled = false,
  display_name = 'Verified Employer (Merged into Business/Employer)',
  updated_at = now()
WHERE category = 'employer'::public.verification_category;

-- 2F. Update RLS policies on businesses, employer_profiles, job_vacancies so
--     unified 'business' (Business/Employer) accounts have full access to BOTH
--     Business Hub and Recruitment tables.
DROP POLICY IF EXISTS businesses_insert_own ON public.businesses;
CREATE POLICY businesses_insert_own
  ON public.businesses
  FOR INSERT
  WITH CHECK (
    (owner_id = auth.uid() AND public.get_user_primary_role(auth.uid()) IN ('business'::public.user_role, 'employer'::public.user_role))
    OR public.is_admin()
  );

DROP POLICY IF EXISTS businesses_update_owner_or_admin ON public.businesses;
CREATE POLICY businesses_update_owner_or_admin
  ON public.businesses
  FOR UPDATE
  USING (
    (owner_id = auth.uid() AND public.get_user_primary_role(auth.uid()) IN ('business'::public.user_role, 'employer'::public.user_role))
    OR public.is_admin()
  )
  WITH CHECK (
    (owner_id = auth.uid() AND public.get_user_primary_role(auth.uid()) IN ('business'::public.user_role, 'employer'::public.user_role))
    OR public.is_admin()
  );

DROP POLICY IF EXISTS employer_profiles_insert_own ON public.employer_profiles;
CREATE POLICY employer_profiles_insert_own
  ON public.employer_profiles
  FOR INSERT
  WITH CHECK (
    (user_id = auth.uid() AND public.get_user_primary_role(auth.uid()) IN ('business'::public.user_role, 'employer'::public.user_role))
    OR public.is_admin()
  );

DROP POLICY IF EXISTS employer_profiles_update_own ON public.employer_profiles;
CREATE POLICY employer_profiles_update_own
  ON public.employer_profiles
  FOR UPDATE
  USING (
    (user_id = auth.uid() AND public.get_user_primary_role(auth.uid()) IN ('business'::public.user_role, 'employer'::public.user_role))
    OR public.is_moderator()
  )
  WITH CHECK (
    (user_id = auth.uid() AND public.get_user_primary_role(auth.uid()) IN ('business'::public.user_role, 'employer'::public.user_role))
    OR public.is_moderator()
  );

DROP POLICY IF EXISTS job_vacancies_insert_own ON public.job_vacancies;
CREATE POLICY job_vacancies_insert_own
  ON public.job_vacancies
  FOR INSERT
  WITH CHECK (
    (posted_by = auth.uid() AND public.get_user_primary_role(auth.uid()) IN ('business'::public.user_role, 'employer'::public.user_role))
    OR public.is_admin()
  );

DROP POLICY IF EXISTS job_vacancies_update_own ON public.job_vacancies;
CREATE POLICY job_vacancies_update_own
  ON public.job_vacancies
  FOR UPDATE
  USING (
    (posted_by = auth.uid() AND public.get_user_primary_role(auth.uid()) IN ('business'::public.user_role, 'employer'::public.user_role))
    OR public.is_moderator()
  )
  WITH CHECK (
    (posted_by = auth.uid() AND public.get_user_primary_role(auth.uid()) IN ('business'::public.user_role, 'employer'::public.user_role))
    OR public.is_moderator()
  );

-- 2G. Update handle_new_auth_user() so new 'business' or legacy 'employer' signups
--     normalize cleanly to unified 'business' (Business/Employer) and auto-provision
--     baseline employer_profiles row.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_requested_role TEXT;
  v_safe_role public.user_role;
  v_full_name TEXT;
  v_city TEXT;
  v_state TEXT;
  v_avatar_url TEXT;
  v_email TEXT;
  v_phone TEXT;
  v_slug_base TEXT;
  v_employer_slug TEXT;
BEGIN
  v_email := coalesce(nullif(trim(NEW.email), ''), '');
  v_phone := nullif(trim(NEW.raw_user_meta_data->>'phone'), '');
  v_requested_role := lower(coalesce(
    nullif(trim(NEW.raw_user_meta_data->>'role'), ''),
    nullif(trim(NEW.raw_user_meta_data->>'primary_role'), ''),
    'customer'
  ));

  -- Prevent self-registration as 'admin' or 'moderator'; merge 'employer'/'business_client' into 'business'
  IF v_requested_role IN ('business', 'business_client', 'employer', 'business_employer') THEN
    v_safe_role := 'business'::public.user_role;
  ELSIF v_requested_role IN ('customer', 'professional', 'property_manager') THEN
    v_safe_role := v_requested_role::public.user_role;
  ELSE
    v_safe_role := 'customer'::public.user_role;
  END IF;

  v_full_name := coalesce(
    nullif(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(NEW.raw_user_meta_data->>'name'), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'EasyLife User'
  );
  IF char_length(v_full_name) < 2 THEN
    v_full_name := 'EasyLife User';
  END IF;

  v_city := coalesce(nullif(trim(NEW.raw_user_meta_data->>'city'), ''), 'Port Harcourt');
  v_state := coalesce(nullif(trim(NEW.raw_user_meta_data->>'state'), ''), 'Rivers State');
  v_avatar_url := nullif(
    trim(coalesce(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture', '')),
    ''
  );

  INSERT INTO public.profiles (
    id,
    email,
    phone,
    full_name,
    display_name,
    avatar_url,
    primary_role,
    city,
    state,
    last_sign_in_at
  ) VALUES (
    NEW.id,
    v_email,
    v_phone,
    v_full_name,
    v_full_name,
    v_avatar_url,
    v_safe_role,
    v_city,
    v_state,
    coalesce(NEW.last_sign_in_at, now())
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role, is_active)
  VALUES (NEW.id, v_safe_role, true)
  ON CONFLICT (user_id, role) DO NOTHING;

  -- Auto-provision baseline employer_profiles row for unified Business/Employer accounts
  IF v_safe_role = 'business'::public.user_role THEN
    v_slug_base := regexp_replace(lower(v_full_name), '[^a-z0-9]+', '-', 'g');
    v_slug_base := trim(both '-' from v_slug_base);
    IF char_length(v_slug_base) < 2 THEN
      v_slug_base := 'business';
    END IF;
    v_employer_slug := left(v_slug_base, 40) || '-' || left(replace(NEW.id::text, '-', ''), 8);

    INSERT INTO public.employer_profiles (
      user_id,
      company_name,
      slug,
      contact_email,
      contact_phone,
      city,
      state,
      is_active
    ) VALUES (
      NEW.id,
      v_full_name,
      v_employer_slug,
      v_email,
      v_phone,
      v_city,
      v_state,
      true
    )
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN NEW;
END;
$function$;

COMMIT;

NOTIFY pgrst, 'reload schema';
