-- ============================================================================
-- Migration: 20261203000200_stage2_workflows_and_roles.sql
-- Description: Stage 2 Database Changes:
--   1. Create private 'applicant-cvs' storage bucket + RLS policies and add
--      structured CV document columns to public.job_applications.
--   2. Remove trade_certificate / apprenticeship verification requirements from
--      public.services, public.service_requirements, and
--      public.check_professional_service_eligibility().
--   3. Enforce strict Admin-only role exclusivity at the PostgreSQL level via
--      triggers on public.user_roles and public.profiles, and clean up any
--      dual-role admin rows.
--   4. Remove 'property_manager' from self-registration in
--      public.handle_new_auth_user() while preserving historical records.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Private Applicant CV Storage Bucket & job_applications CV Columns
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'applicant-cvs',
  'applicant-cvs',
  false,
  5242880,
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ];

ALTER TABLE public.job_applications
  ADD COLUMN IF NOT EXISTS cv_storage_bucket TEXT,
  ADD COLUMN IF NOT EXISTS cv_storage_path TEXT,
  ADD COLUMN IF NOT EXISTS cv_file_name TEXT,
  ADD COLUMN IF NOT EXISTS cv_mime_type TEXT,
  ADD COLUMN IF NOT EXISTS cv_file_size_bytes BIGINT;

ALTER TABLE public.job_applications
  DROP CONSTRAINT IF EXISTS job_applications_cv_bucket_chk,
  DROP CONSTRAINT IF EXISTS job_applications_cv_mime_chk,
  DROP CONSTRAINT IF EXISTS job_applications_cv_size_chk;

ALTER TABLE public.job_applications
  ADD CONSTRAINT job_applications_cv_bucket_chk
    CHECK (cv_storage_bucket IS NULL OR cv_storage_bucket = 'applicant-cvs'),
  ADD CONSTRAINT job_applications_cv_mime_chk
    CHECK (
      cv_mime_type IS NULL OR cv_mime_type IN (
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    ),
  ADD CONSTRAINT job_applications_cv_size_chk
    CHECK (cv_file_size_bytes IS NULL OR (cv_file_size_bytes > 0 AND cv_file_size_bytes <= 5242880));

CREATE INDEX IF NOT EXISTS idx_job_applications_cv_path
  ON public.job_applications(cv_storage_path)
  WHERE cv_storage_path IS NOT NULL;

-- Expand job_applications RLS so employers owning via employer_profiles or businesses also have authorized access
DROP POLICY IF EXISTS job_applications_select_party_or_moderator ON public.job_applications;
CREATE POLICY job_applications_select_party_or_moderator
  ON public.job_applications
  FOR SELECT
  USING (
    applicant_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.job_vacancies jv
      LEFT JOIN public.employer_profiles ep ON ep.id = jv.employer_id
      LEFT JOIN public.businesses b ON b.id = jv.business_id
      WHERE jv.id = job_applications.vacancy_id
        AND (
          jv.posted_by = auth.uid()
          OR ep.user_id = auth.uid()
          OR b.owner_id = auth.uid()
        )
    )
    OR public.is_moderator()
  );

DROP POLICY IF EXISTS job_applications_update_party_or_moderator ON public.job_applications;
CREATE POLICY job_applications_update_party_or_moderator
  ON public.job_applications
  FOR UPDATE
  USING (
    applicant_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.job_vacancies jv
      LEFT JOIN public.employer_profiles ep ON ep.id = jv.employer_id
      LEFT JOIN public.businesses b ON b.id = jv.business_id
      WHERE jv.id = job_applications.vacancy_id
        AND (
          jv.posted_by = auth.uid()
          OR ep.user_id = auth.uid()
          OR b.owner_id = auth.uid()
        )
    )
    OR public.is_moderator()
  )
  WITH CHECK (
    applicant_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.job_vacancies jv
      LEFT JOIN public.employer_profiles ep ON ep.id = jv.employer_id
      LEFT JOIN public.businesses b ON b.id = jv.business_id
      WHERE jv.id = job_applications.vacancy_id
        AND (
          jv.posted_by = auth.uid()
          OR ep.user_id = auth.uid()
          OR b.owner_id = auth.uid()
        )
    )
    OR public.is_moderator()
  );

-- Storage RLS for private 'applicant-cvs' bucket
DO $$
BEGIN
  DROP POLICY IF EXISTS applicant_cvs_insert_own ON storage.objects;
  CREATE POLICY applicant_cvs_insert_own
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
      bucket_id = 'applicant-cvs'
      AND (storage.foldername(name))[1] = auth.uid()::text
    );

  DROP POLICY IF EXISTS applicant_cvs_select_authorized ON storage.objects;
  CREATE POLICY applicant_cvs_select_authorized
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
      bucket_id = 'applicant-cvs'
      AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.is_moderator()
        OR EXISTS (
          SELECT 1
          FROM public.job_applications ja
          JOIN public.job_vacancies jv ON jv.id = ja.vacancy_id
          LEFT JOIN public.employer_profiles ep ON ep.id = jv.employer_id
          LEFT JOIN public.businesses b ON b.id = jv.business_id
          WHERE ja.cv_storage_bucket = 'applicant-cvs'
            AND ja.cv_storage_path = storage.objects.name
            AND (
              ja.applicant_id = auth.uid()
              OR jv.posted_by = auth.uid()
              OR ep.user_id = auth.uid()
              OR b.owner_id = auth.uid()
            )
        )
      )
    );

  DROP POLICY IF EXISTS applicant_cvs_delete_own ON storage.objects;
  CREATE POLICY applicant_cvs_delete_own
    ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
      bucket_id = 'applicant-cvs'
      AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.is_admin()
      )
    );
END $$;

-- ----------------------------------------------------------------------------
-- 2. Remove Trade Certificate & Guarantor Mandatory Verification Requirements
-- ----------------------------------------------------------------------------
UPDATE public.services
SET requires_trade_certification = false,
    required_document_types = array_remove(required_document_types, 'trade_certificate'::public.document_type),
    updated_at = now()
WHERE requires_trade_certification = true
   OR 'trade_certificate'::public.document_type = ANY(required_document_types);

UPDATE public.service_requirements
SET config = jsonb_set(
      config,
      '{required_documents}',
      COALESCE(
        (
          SELECT jsonb_agg(elem)
          FROM jsonb_array_elements_text(config->'required_documents') elem
          WHERE elem <> 'trade_certificate'
        ),
        '[]'::jsonb
      )
    ),
    updated_at = now()
WHERE config ? 'required_documents';

UPDATE public.service_requirements
SET is_required = false,
    description = 'Hands-on experience and government ID verification required.',
    updated_at = now()
WHERE requirement_key IN ('borehole_trade_cert', 'electrical_trade_cert');

UPDATE public.service_requirements
SET description = 'Commercial HVAC servicing requires approved CAC business registration and government ID.',
    updated_at = now()
WHERE requirement_key = 'commercial_hvac_cac';

UPDATE public.service_requirements
SET title = 'Accredited Pest Control Business Registration',
    description = 'Chemical fumigation requires approved CAC business registration and government ID.',
    updated_at = now()
WHERE requirement_key = 'fumigation_cac_credential';

-- Update eligibility RPC so trade_certificate is NEVER required or blocking
CREATE OR REPLACE FUNCTION public.check_professional_service_eligibility(
  p_professional_id uuid,
  p_service_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_pro RECORD;
  v_srv RECORD;
  v_ps_years SMALLINT := NULL;
  v_effective_years SMALLINT := 0;
  v_approved_docs public.document_type[];
  v_missing TEXT[] := ARRAY[]::TEXT[];
  v_doc public.document_type;
  v_identity_ok BOOLEAN := false;
  v_cac_ok BOOLEAN := false;
  v_provider_type_ok BOOLEAN := false;
  v_experience_ok BOOLEAN := false;
  v_has_any_id_doc BOOLEAN := false;
BEGIN
  SELECT pp.id, pp.user_id, pp.verification_status, pp.years_of_experience, pp.provider_type, pp.deleted_at
  INTO v_pro
  FROM public.professional_profiles pp
  WHERE pp.id = p_professional_id;

  IF NOT FOUND OR v_pro.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'error', 'PROFESSIONAL_NOT_FOUND',
      'missing_requirements', ARRAY['Active professional profile not found']
    );
  END IF;

  IF auth.uid() IS NOT NULL
     OR (session_user NOT IN ('postgres', 'supabase_admin') AND COALESCE(auth.role(), '') <> 'service_role') THEN
    IF v_pro.user_id IS DISTINCT FROM auth.uid() AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'FORBIDDEN: Only the profile owner or an administrator may inspect detailed eligibility requirements.';
    END IF;
  END IF;

  SELECT s.*
  INTO v_srv
  FROM public.services s
  WHERE s.id = p_service_id
    AND s.deleted_at IS NULL;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'eligible', false,
      'error', 'SERVICE_NOT_FOUND',
      'missing_requirements', ARRAY['Active catalogue service not found']
    );
  END IF;

  SELECT ps.years_experience_in_service
  INTO v_ps_years
  FROM public.professional_services ps
  WHERE ps.professional_id = p_professional_id
    AND ps.service_id = p_service_id
    AND ps.deleted_at IS NULL
  LIMIT 1;

  v_effective_years := GREATEST(COALESCE(v_pro.years_of_experience, 0), COALESCE(v_ps_years, 0));

  SELECT COALESCE(array_agg(DISTINCT pd.document_type), ARRAY[]::public.document_type[])
  INTO v_approved_docs
  FROM public.professional_documents pd
  WHERE pd.professional_id = p_professional_id
    AND pd.deleted_at IS NULL
    AND pd.verification_status = 'approved'::public.verification_status
    AND (pd.expires_at IS NULL OR pd.expires_at > now());

  v_has_any_id_doc := v_approved_docs && ARRAY['national_id_nin', 'voters_card', 'drivers_license', 'international_passport']::public.document_type[];
  v_identity_ok := (NOT v_srv.requires_verified_identity) OR (v_pro.verification_status = 'approved'::public.verification_status);
  v_cac_ok := (NOT v_srv.requires_business_registration) OR ('cac_certificate'::public.document_type = ANY(v_approved_docs));
  v_provider_type_ok := (v_pro.provider_type = ANY(v_srv.eligible_provider_types));
  v_experience_ok := (v_effective_years >= v_srv.min_years_experience);

  IF NOT v_identity_ok THEN
    v_missing := array_append(v_missing, 'Approved account identity verification required');
  END IF;
  IF NOT v_provider_type_ok THEN
    v_missing := array_append(v_missing, format('Provider type "%s" is not eligible for this service', v_pro.provider_type));
  END IF;
  IF NOT v_experience_ok THEN
    v_missing := array_append(v_missing, format('Minimum %s years of experience required (current: %s)', v_srv.min_years_experience, v_effective_years));
  END IF;
  IF NOT v_cac_ok THEN
    v_missing := array_append(v_missing, 'Approved CAC business registration certificate required');
  END IF;

  FOREACH v_doc IN ARRAY v_srv.required_document_types LOOP
    -- Trade certificates are no longer required
    IF v_doc = 'trade_certificate'::public.document_type THEN
      CONTINUE;
    END IF;
    IF v_doc IN ('national_id_nin', 'voters_card', 'drivers_license', 'international_passport') THEN
      IF NOT (v_pro.verification_status = 'approved'::public.verification_status OR v_has_any_id_doc) THEN
        v_missing := array_append(v_missing, format('Approved government identity document (%s) required', v_doc::text));
      END IF;
    ELSIF NOT (v_doc = ANY(v_approved_docs)) THEN
      IF NOT (v_doc = 'cac_certificate' AND NOT v_cac_ok) THEN
        v_missing := array_append(v_missing, format('Approved document "%s" required', v_doc::text));
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'eligible', cardinality(v_missing) = 0,
    'professional_id', p_professional_id,
    'service_id', p_service_id,
    'service_name', v_srv.name,
    'missing_requirements', to_jsonb(v_missing),
    'checks', jsonb_build_object(
      'identity_verified', v_identity_ok,
      'provider_type_eligible', v_provider_type_ok,
      'experience_sufficient', v_experience_ok,
      'trade_certification_present', true,
      'business_registration_present', v_cac_ok,
      'approved_document_types', to_jsonb(v_approved_docs)
    )
  );
END;
$function$;

-- ----------------------------------------------------------------------------
-- 3. Strict Admin-Only Role Exclusivity Enforcement (Cleanup + DB Triggers)
-- ----------------------------------------------------------------------------
-- Fix BEFORE DELETE bug in enforce_user_roles_security() where RETURN NEW (NULL on DELETE)
-- silently cancelled DELETE statements on public.user_roles
CREATE OR REPLACE FUNCTION public.enforce_user_roles_security()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_setting('easylife.trusted_admin_rpc', true) = 'true'
     OR auth.uid() IS NULL
     OR public.is_admin() THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'FORBIDDEN: Only administrators can modify user_roles records.';
END;
$function$;

-- Clean up any existing admin accounts that also hold non-admin roles
DELETE FROM public.user_roles ur
WHERE ur.role <> 'admin'::public.user_role
  AND (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = ur.user_id AND p.primary_role = 'admin'::public.user_role
    )
    OR EXISTS (
      SELECT 1 FROM public.user_roles ur2
      WHERE ur2.user_id = ur.user_id
        AND ur2.role = 'admin'::public.user_role
        AND ur2.is_active = true
        AND ur2.revoked_at IS NULL
    )
  );

-- Ensure any user with active admin role has primary_role = 'admin'
UPDATE public.profiles p
SET primary_role = 'admin'::public.user_role,
    updated_at = now()
WHERE p.primary_role <> 'admin'::public.user_role
  AND EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = p.id
      AND ur.role = 'admin'::public.user_role
      AND ur.is_active = true
      AND ur.revoked_at IS NULL
  );

-- Ensure any user with primary_role = 'admin' has an active admin row in user_roles
INSERT INTO public.user_roles (user_id, role, is_active)
SELECT p.id, 'admin'::public.user_role, true
FROM public.profiles p
WHERE p.primary_role = 'admin'::public.user_role
ON CONFLICT (user_id, role) DO UPDATE SET is_active = true, revoked_at = NULL;

-- Trigger 1: Enforce exclusivity on public.user_roles
CREATE OR REPLACE FUNCTION public.enforce_admin_role_exclusivity_on_user_roles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_primary_role public.user_role;
  v_has_other_active_role BOOLEAN;
  v_has_active_admin BOOLEAN;
BEGIN
  -- Only enforce for active, unrevoked role assignments
  IF NEW.is_active IS NOT TRUE OR NEW.revoked_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.primary_role INTO v_primary_role
  FROM public.profiles p
  WHERE p.id = NEW.user_id;

  IF NEW.role = 'admin'::public.user_role THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = NEW.user_id
        AND ur.role <> 'admin'::public.user_role
        AND ur.is_active = true
        AND ur.revoked_at IS NULL
        AND ur.id IS DISTINCT FROM NEW.id
    ) INTO v_has_other_active_role;

    IF v_has_other_active_role OR (v_primary_role IS NOT NULL AND v_primary_role <> 'admin'::public.user_role) THEN
      RAISE EXCEPTION 'ADMIN_ROLE_EXCLUSIVE: An Admin account must hold the admin role only and cannot simultaneously hold customer, professional, business, employer, or other roles.';
    END IF;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = NEW.user_id
        AND ur.role = 'admin'::public.user_role
        AND ur.is_active = true
        AND ur.revoked_at IS NULL
        AND ur.id IS DISTINCT FROM NEW.id
    ) INTO v_has_active_admin;

    IF v_has_active_admin OR v_primary_role = 'admin'::public.user_role THEN
      RAISE EXCEPTION 'ADMIN_ROLE_EXCLUSIVE: Cannot assign non-admin role "%" to an Admin account. Admin accounts must have the admin role only.', NEW.role;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_user_roles_admin_exclusivity ON public.user_roles;
CREATE TRIGGER trg_user_roles_admin_exclusivity
  BEFORE INSERT OR UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_admin_role_exclusivity_on_user_roles();

-- Trigger 2: Enforce exclusivity on public.profiles.primary_role
CREATE OR REPLACE FUNCTION public.enforce_admin_role_exclusivity_on_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_has_other_active_role BOOLEAN;
  v_has_active_admin BOOLEAN;
BEGIN
  IF NEW.primary_role = 'admin'::public.user_role THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = NEW.id
        AND ur.role <> 'admin'::public.user_role
        AND ur.is_active = true
        AND ur.revoked_at IS NULL
    ) INTO v_has_other_active_role;

    IF v_has_other_active_role THEN
      RAISE EXCEPTION 'ADMIN_ROLE_EXCLUSIVE: Cannot set primary_role to admin while account holds active non-admin roles.';
    END IF;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = NEW.id
        AND ur.role = 'admin'::public.user_role
        AND ur.is_active = true
        AND ur.revoked_at IS NULL
    ) INTO v_has_active_admin;

    IF v_has_active_admin THEN
      RAISE EXCEPTION 'ADMIN_ROLE_EXCLUSIVE: An Admin account must keep primary_role = admin only and cannot hold "%" role.', NEW.primary_role;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_profiles_admin_exclusivity ON public.profiles;
CREATE TRIGGER trg_profiles_admin_exclusivity
  BEFORE INSERT OR UPDATE OF primary_role ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_admin_role_exclusivity_on_profiles();

-- ----------------------------------------------------------------------------
-- 4. Remove 'property_manager' from Self-Registration Trigger
-- ----------------------------------------------------------------------------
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

  -- Prevent self-registration as 'admin', 'moderator', or retired 'property_manager'
  IF v_requested_role = 'business_client' THEN
    v_safe_role := 'business'::public.user_role;
  ELSIF v_requested_role IN ('customer', 'professional', 'business', 'employer') THEN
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

  -- Provision baseline employer_profiles row when registering as an employer
  IF v_safe_role = 'employer'::public.user_role THEN
    v_slug_base := regexp_replace(lower(v_full_name), '[^a-z0-9]+', '-', 'g');
    v_slug_base := trim(both '-' from v_slug_base);
    IF char_length(v_slug_base) < 2 THEN
      v_slug_base := 'employer';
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
      NULLIF(v_email, ''),
      v_phone,
      v_city,
      v_state,
      true
    )
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$function$;

COMMIT;

NOTIFY pgrst, 'reload schema';
