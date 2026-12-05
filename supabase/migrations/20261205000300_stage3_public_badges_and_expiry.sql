-- ============================================================================
-- Migration: 20261205000300_stage3_public_badges_and_expiry.sql
-- Stage 3: Public Active Verification Badges View + Detailed Expiry &
--          Upcoming-Expiry Server-Side RPCs
-- ============================================================================

BEGIN;

-- 1. Safe public read-only view of strictly active, admin-approved, unexpired badges
CREATE OR REPLACE VIEW public.public_active_verification_badges AS
SELECT DISTINCT ON (va.user_id, va.category)
  va.user_id,
  va.category,
  COALESCE(
    vpc.badge_label,
    CASE va.category
      WHEN 'professional'::public.verification_category THEN 'Verified Professional'
      WHEN 'business'::public.verification_category THEN 'Verified Business'
      WHEN 'employer'::public.verification_category THEN 'Verified Employer'
    END
  ) AS badge_label,
  va.activated_at,
  va.expires_at
FROM public.verification_applications va
LEFT JOIN public.verification_pricing_configs vpc ON vpc.category = va.category
WHERE va.status = 'approved'::public.paid_verification_status
  AND va.is_badge_active = true
  AND va.approved_at IS NOT NULL
  AND va.reviewed_by IS NOT NULL
  AND va.expires_at IS NOT NULL
  AND va.expires_at > now()
ORDER BY va.user_id, va.category, va.expires_at DESC;

GRANT SELECT ON public.public_active_verification_badges TO anon, authenticated, service_role;

-- 2. Detailed server-side expiry processor returning newly expired rows for notification dispatch
CREATE OR REPLACE FUNCTION public.expire_elapsed_verifications_detailed()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_row RECORD;
  v_expired JSONB := '[]'::jsonb;
BEGIN
  IF session_user NOT IN ('postgres', 'supabase_admin')
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only system or administrators may run verification expiry processing.';
  END IF;

  FOR v_row IN
    SELECT id, user_id, category::text AS category, reference_code, status, expires_at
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
      'Verification validity period elapsed. Public verification badge removed automatically.',
      jsonb_build_object('expired_at', v_row.expires_at)
    );

    v_expired := v_expired || jsonb_build_array(
      jsonb_build_object(
        'application_id', v_row.id,
        'user_id', v_row.user_id,
        'category', v_row.category,
        'reference_code', v_row.reference_code,
        'expires_at', v_row.expires_at
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'expired_count', jsonb_array_length(v_expired),
    'expired', v_expired
  );
END;
$$;

REVOKE ALL ON FUNCTION public.expire_elapsed_verifications_detailed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_elapsed_verifications_detailed() TO service_role;

-- 3. Query active verifications approaching expiry for reminder notifications
CREATE OR REPLACE FUNCTION public.get_upcoming_expiring_verifications(
  p_within_days INTEGER DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  IF session_user NOT IN ('postgres', 'supabase_admin')
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Only system or administrators may query upcoming verification expiries.';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'application_id', va.id,
        'user_id', va.user_id,
        'category', va.category::text,
        'reference_code', va.reference_code,
        'expires_at', va.expires_at,
        'days_remaining', GREATEST(1, CEIL(EXTRACT(EPOCH FROM (va.expires_at - now())) / 86400.0)::int)
      )
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.verification_applications va
  WHERE va.status = 'approved'::public.paid_verification_status
    AND va.is_badge_active = true
    AND va.expires_at IS NOT NULL
    AND va.expires_at > now()
    AND va.expires_at <= now() + make_interval(days => GREATEST(1, LEAST(p_within_days, 90)));

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_upcoming_expiring_verifications(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_upcoming_expiring_verifications(INTEGER) TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
