-- ============================================================================
-- Migration: 20261203000100_stage1_critical_fixes.sql
-- Description: Stage 1 Critical Production Fixes:
--   1. Add missing execution timestamp columns (actual_start_at, actual_end_at)
--      to public.bookings and update public.update_booking_job_execution().
--   2. Update public.booking_attachments storage_bucket CHECK constraint so
--      uploads stored in 'booking-attachments' register cleanly alongside
--      legacy 'service-request-media'.
--   3. Update public.handle_new_auth_user() trigger to allow 'employer'
--      self-registration and automatically provision an initial employer_profiles
--      record for new Employer accounts.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Fix public.bookings job execution timestamp columns
-- ----------------------------------------------------------------------------
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS actual_start_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS actual_end_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.update_booking_job_execution(
  p_booking_id uuid,
  p_action text,
  p_completion_notes text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_booking RECORD;
  v_caller_id UUID;
  v_is_pro BOOLEAN;
  v_is_admin BOOLEAN;
  v_started_at TIMESTAMPTZ;
  v_ended_at TIMESTAMPTZ;
BEGIN
  v_caller_id := auth.uid();
  v_is_admin := public.is_admin();

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'NOT_FOUND', 'message', 'Booking not found');
  END IF;

  v_is_pro := EXISTS (
    SELECT 1 FROM public.professional_profiles
    WHERE id = v_booking.professional_id AND user_id = v_caller_id
  );

  IF NOT (v_is_pro OR v_is_admin) THEN
    RETURN jsonb_build_object('success', false, 'error', 'FORBIDDEN', 'message', 'Only the assigned professional can update job execution');
  END IF;

  IF v_booking.status = 'disputed'::public.booking_status THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'DISPUTED',
      'message', 'Booking is currently under dispute arbitration and cannot advance execution status.'
    );
  END IF;

  IF p_action = 'begin_job' THEN
    IF v_booking.status NOT IN ('confirmed'::public.booking_status, 'accepted'::public.booking_status, 'scheduled'::public.booking_status) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'INVALID_STATE',
        'message', format('Cannot start job from status: %s. Appointment must be confirmed.', v_booking.status)
      );
    END IF;

    v_started_at := COALESCE(v_booking.actual_start_at, now());

    UPDATE public.bookings
    SET status = 'in_progress'::public.booking_status,
        actual_start_at = v_started_at,
        updated_at = now()
    WHERE id = p_booking_id;

    RETURN jsonb_build_object(
      'success', true,
      'booking_id', p_booking_id,
      'status', 'in_progress',
      'actual_start_at', v_started_at
    );

  ELSIF p_action = 'submit_completion' THEN
    IF v_booking.status NOT IN ('in_progress'::public.booking_status, 'scheduled'::public.booking_status, 'confirmed'::public.booking_status) THEN
      RETURN jsonb_build_object(
        'success', false,
        'error', 'INVALID_STATE',
        'message', format('Cannot submit completion from status: %s. Job must be active or in progress.', v_booking.status)
      );
    END IF;

    v_ended_at := COALESCE(v_booking.actual_end_at, now());

    UPDATE public.bookings
    SET status = 'pro_marked_complete'::public.booking_status,
        actual_start_at = COALESCE(actual_start_at, now()),
        actual_end_at = v_ended_at,
        pro_marked_complete_at = now(),
        pro_completion_notes = COALESCE(NULLIF(trim(p_completion_notes), ''), pro_completion_notes),
        updated_at = now()
    WHERE id = p_booking_id;

    INSERT INTO public.notifications (
      user_id,
      notification_type,
      title,
      body,
      action_url,
      entity_type,
      entity_id,
      metadata
    ) VALUES (
      v_booking.customer_id,
      'job_completion_request',
      'Job Completion Request Submitted',
      'Your service specialist has submitted work completion for booking #' || v_booking.reference_code || '. Please inspect and confirm completion.',
      '/bookings/' || v_booking.id,
      'booking',
      v_booking.id,
      jsonb_build_object('booking_id', v_booking.id, 'reference_code', v_booking.reference_code, 'actor_user_id', v_caller_id)
    );

    RETURN jsonb_build_object(
      'success', true,
      'booking_id', p_booking_id,
      'status', 'pro_marked_complete',
      'actual_end_at', v_ended_at
    );
  ELSE
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_ACTION', 'message', 'Unknown action');
  END IF;
END;
$function$;

-- ----------------------------------------------------------------------------
-- 2. Fix public.booking_attachments storage_bucket CHECK constraint
-- ----------------------------------------------------------------------------
ALTER TABLE public.booking_attachments
  DROP CONSTRAINT IF EXISTS booking_attachments_storage_bucket_check;

ALTER TABLE public.booking_attachments
  ADD CONSTRAINT booking_attachments_storage_bucket_check
  CHECK (storage_bucket IN ('booking-attachments', 'service-request-media'));

-- ----------------------------------------------------------------------------
-- 3. Fix public.handle_new_auth_user() to support 'employer' registration
--    and auto-provision employer_profiles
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

  -- Prevent self-registration as 'admin' or 'moderator'
  IF v_requested_role = 'business_client' THEN
    v_safe_role := 'business'::public.user_role;
  ELSIF v_requested_role IN ('customer', 'professional', 'business', 'property_manager', 'employer') THEN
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

-- Reload PostgREST schema cache so new columns are immediately queryable
NOTIFY pgrst, 'reload schema';
