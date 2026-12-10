-- ============================================================================
-- EasyLife Stage 4: Safe Database Cleanup — Remove Obsolete Escrow & Dispute Objects
--
-- Safeguards:
--   1. Archives all historical rows from public.disputes, dispute_evidence, and
--      dispute_internal_notes into public.audit_logs BEFORE dropping tables.
--   2. Preserves 100% of legitimate historical financial transactions, ledger
--      entries, refunds, Paystack reconciliations, wallets, and audit logs.
--   3. Updates shared RPCs (evaluate_account_risk_rules, get_admin_dashboard_metrics,
--      submit_account_deletion_request) so no live function queries dropped tables.
--   4. Idempotent: safe to re-run without errors.
-- ============================================================================

-- 1. Archive any historical dispute records & evidence into immutable audit_logs
DO $$
DECLARE
  v_disputes JSONB := '[]'::jsonb;
  v_evidence JSONB := '[]'::jsonb;
  v_notes JSONB := '[]'::jsonb;
  v_count INTEGER := 0;
BEGIN
  IF to_regclass('public.disputes') IS NOT NULL THEN
    SELECT COUNT(*)::INTEGER, COALESCE(jsonb_agg(to_jsonb(d)), '[]'::jsonb)
    INTO v_count, v_disputes
    FROM public.disputes d;

    IF to_regclass('public.dispute_evidence') IS NOT NULL THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(e)), '[]'::jsonb)
      INTO v_evidence
      FROM public.dispute_evidence e;
    END IF;

    IF to_regclass('public.dispute_internal_notes') IS NOT NULL THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(n)), '[]'::jsonb)
      INTO v_notes
      FROM public.dispute_internal_notes n;
    END IF;

    IF v_count > 0 THEN
      INSERT INTO public.audit_logs (
        actor_role,
        action,
        entity_type,
        entity_id,
        new_values,
        metadata
      ) VALUES (
        'admin',
        'system.historical_dispute_archived',
        'disputes_archive',
        'stage4_cleanup_' || to_char(now(), 'YYYYMMDD_HH24MISS'),
        jsonb_build_object(
          'archived_disputes_count', v_count,
          'disputes', v_disputes,
          'dispute_evidence', v_evidence,
          'dispute_internal_notes', v_notes
        ),
        jsonb_build_object(
          'migration', '20261210000700_stage4_remove_escrow_and_disputes_db_cleanup',
          'reason', 'Preserving historical evidence prior to removing internal dispute-resolution subsystem'
        )
      );
    END IF;
  END IF;
END $$;

-- 2. Update shared RPCs that previously queried public.disputes

-- 2a. evaluate_account_risk_rules (removes public.disputes query; evaluates support_tickets volume cleanly)
CREATE OR REPLACE FUNCTION public.evaluate_account_risk_rules(p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user RECORD;
  v_dup_count INTEGER := 0;
  v_dup_ids JSONB := '[]'::jsonb;
  v_cancelled_bookings INTEGER := 0;
  v_total_bookings INTEGER := 0;
  v_recent_booking_velocity INTEGER := 0;
  v_support_complaint_count INTEGER := 0;
  v_flag_count INTEGER := 0;
  v_flags_generated JSONB := '[]'::jsonb;
  v_flag_id UUID;
BEGIN
  SELECT id, email, phone, full_name, primary_role, is_suspended
  INTO v_user
  FROM public.profiles
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'User not found');
  END IF;

  -- Rule 1: Duplicate Accounts Check (Shared Phone Number)
  IF v_user.phone IS NOT NULL AND length(trim(v_user.phone)) >= 10 THEN
    SELECT COUNT(*)::INTEGER, COALESCE(jsonb_agg(id), '[]'::jsonb)
    INTO v_dup_count, v_dup_ids
    FROM public.profiles
    WHERE id <> p_user_id
      AND phone IS NOT NULL
      AND regexp_replace(phone, '[^0-9]', '', 'g') = regexp_replace(v_user.phone, '[^0-9]', '', 'g');

    IF v_dup_count > 0 THEN
      v_flag_id := public.record_risk_flag(
        'user',
        p_user_id,
        'duplicate_account',
        'medium',
        'Potential duplicate profile sharing phone number with ' || v_dup_count || ' other account(s).',
        jsonb_build_object('matched_user_ids', v_dup_ids, 'phone', v_user.phone)
      );
      v_flag_count := v_flag_count + 1;
      v_flags_generated := v_flags_generated || jsonb_build_object('type', 'duplicate_account', 'id', v_flag_id);
    END IF;
  END IF;

  -- Rule 2: Repeated Suspicious Activity (Cancellation Spike)
  SELECT
    COUNT(*)::INTEGER,
    COUNT(*) FILTER (WHERE status = 'cancelled')::INTEGER
  INTO v_total_bookings, v_cancelled_bookings
  FROM public.bookings
  WHERE customer_id = p_user_id;

  IF v_total_bookings >= 3 AND (v_cancelled_bookings::NUMERIC / v_total_bookings::NUMERIC) >= 0.60 THEN
    v_flag_id := public.record_risk_flag(
      'user',
      p_user_id,
      'repeated_suspicious_activity',
      'medium',
      'High booking cancellation rate (' || v_cancelled_bookings || ' of ' || v_total_bookings || ' bookings cancelled).',
      jsonb_build_object('total_bookings', v_total_bookings, 'cancelled_bookings', v_cancelled_bookings)
    );
    v_flag_count := v_flag_count + 1;
    v_flags_generated := v_flags_generated || jsonb_build_object('type', 'repeated_suspicious_activity', 'id', v_flag_id);
  END IF;

  -- Rule 3: Unusual Booking Velocity (>= 4 bookings in past 15 minutes)
  SELECT COUNT(*)::INTEGER
  INTO v_recent_booking_velocity
  FROM public.bookings
  WHERE customer_id = p_user_id
    AND created_at >= (now() - INTERVAL '15 minutes');

  IF v_recent_booking_velocity >= 4 THEN
    v_flag_id := public.record_risk_flag(
      'user',
      p_user_id,
      'unusual_booking_pattern',
      'high',
      'Rapid booking creation pattern (' || v_recent_booking_velocity || ' requests created within 15 minutes).',
      jsonb_build_object('velocity_count', v_recent_booking_velocity, 'window_minutes', 15)
    );
    v_flag_count := v_flag_count + 1;
    v_flags_generated := v_flags_generated || jsonb_build_object('type', 'unusual_booking_pattern', 'id', v_flag_id);
  END IF;

  -- Rule 4: High-Volume Support Complaints (>= 3 issue enquiries in past 30 days)
  SELECT COUNT(*)::INTEGER
  INTO v_support_complaint_count
  FROM public.support_tickets st
  WHERE st.user_id = p_user_id
    AND st.issue_category IN ('booking_issue', 'payment_issue', 'professional_service_issue')
    AND st.created_at >= (now() - INTERVAL '30 days');

  IF v_support_complaint_count >= 3 THEN
    v_flag_id := public.record_risk_flag(
      'user',
      p_user_id,
      'repeated_complaints',
      'medium',
      'Elevated support complaint volume (' || v_support_complaint_count || ' service/payment enquiries in the last 30 days).',
      jsonb_build_object('support_complaint_count', v_support_complaint_count, 'window_days', 30)
    );
    v_flag_count := v_flag_count + 1;
    v_flags_generated := v_flags_generated || jsonb_build_object('type', 'repeated_complaints', 'id', v_flag_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'flags_count', v_flag_count,
    'flags', v_flags_generated,
    'administrative_review_only', true
  );
END;
$function$;

-- 2b. get_admin_dashboard_metrics (replaces public.disputes with open_support_enquiries)
CREATE OR REPLACE FUNCTION public.get_admin_dashboard_metrics()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_total_customers INTEGER;
  v_total_professionals INTEGER;
  v_verified_professionals INTEGER;
  v_pending_verifications INTEGER;
  v_total_businesses INTEGER;
  v_total_bookings INTEGER;
  v_active_bookings INTEGER;
  v_completed_bookings INTEGER;
  v_open_support_enquiries INTEGER;
  v_platform_revenue_kobo BIGINT;
  v_recent_audit_logs JSONB;
BEGIN
  IF session_user NOT IN ('postgres', 'supabase_admin')
     AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN: Administrator privileges required.';
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_total_customers
  FROM public.profiles
  WHERE deleted_at IS NULL;

  SELECT COUNT(*)::INTEGER INTO v_total_professionals
  FROM public.professional_profiles
  WHERE deleted_at IS NULL;

  SELECT COUNT(*)::INTEGER INTO v_verified_professionals
  FROM public.professional_profiles
  WHERE verification_status = 'approved' AND deleted_at IS NULL;

  SELECT COUNT(*)::INTEGER INTO v_pending_verifications
  FROM public.professional_profiles
  WHERE verification_status = 'pending' AND deleted_at IS NULL;

  SELECT COUNT(*)::INTEGER INTO v_total_businesses
  FROM public.businesses
  WHERE deleted_at IS NULL;

  SELECT COUNT(*)::INTEGER INTO v_total_bookings
  FROM public.bookings;

  SELECT COUNT(*)::INTEGER INTO v_active_bookings
  FROM public.bookings
  WHERE status IN ('confirmed', 'in_progress');

  SELECT COUNT(*)::INTEGER INTO v_completed_bookings
  FROM public.bookings
  WHERE status = 'completed';

  SELECT COUNT(*)::INTEGER INTO v_open_support_enquiries
  FROM public.support_tickets
  WHERE status IN ('open', 'received', 'in_progress');

  SELECT COALESCE(SUM(amount_kobo), 0)::BIGINT INTO v_platform_revenue_kobo
  FROM public.financial_ledger_entries
  WHERE status = 'posted'
    AND direction = 'credit'
    AND account_bucket IN (
      'platform_commission_revenue',
      'platform_subscription_revenue',
      'platform_verification_revenue',
      'platform_advertising_revenue',
      'platform_job_revenue',
      'platform_tools_revenue'
    );

  SELECT COALESCE(jsonb_agg(log_item), '[]'::jsonb) INTO v_recent_audit_logs
  FROM (
    SELECT
      al.id,
      al.actor_user_id,
      p.email AS actor_email,
      p.full_name AS actor_name,
      al.action,
      al.entity_type,
      al.entity_id,
      al.new_values,
      al.created_at
    FROM public.audit_logs al
    LEFT JOIN public.profiles p ON p.id = al.actor_user_id
    ORDER BY al.created_at DESC
    LIMIT 10
  ) log_item;

  RETURN jsonb_build_object(
    'total_customers', v_total_customers,
    'total_professionals', v_total_professionals,
    'verified_professionals', v_verified_professionals,
    'pending_verification_requests', v_pending_verifications,
    'total_businesses', v_total_businesses,
    'total_bookings', v_total_bookings,
    'active_bookings', v_active_bookings,
    'completed_bookings', v_completed_bookings,
    'open_support_enquiries', v_open_support_enquiries,
    'open_disputes', 0,
    'platform_revenue_kobo', v_platform_revenue_kobo,
    'platform_revenue_naira', v_platform_revenue_kobo / 100.0,
    'recent_audit_logs', v_recent_audit_logs
  );
END;
$function$;

-- 2c. submit_account_deletion_request (removes public.disputes & escrow wording; checks active bookings & unpaid commissions)
CREATE OR REPLACE FUNCTION public.submit_account_deletion_request(p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id UUID := auth.uid();
  v_request_id UUID;
  v_has_active_bookings BOOLEAN := false;
  v_has_outstanding_commission BOOLEAN := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: You must be logged in to submit an account deletion request.';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Please provide a meaningful reason of at least 5 characters.';
  END IF;

  -- Check 1: Active in-flight bookings
  SELECT EXISTS (
    SELECT 1
    FROM public.bookings b
    LEFT JOIN public.professional_profiles pp ON pp.id = b.professional_id
    WHERE (b.customer_id = v_user_id OR pp.user_id = v_user_id)
      AND b.deleted_at IS NULL
      AND b.status::text IN ('accepted', 'confirmed', 'scheduled', 'in_progress', 'pro_marked_complete')
  ) INTO v_has_active_bookings;

  IF v_has_active_bookings THEN
    RAISE EXCEPTION 'CONFLICT: You have active bookings in progress. Please complete or cancel active bookings before requesting account erasure.';
  END IF;

  -- Check 2: Unpaid direct-payment commission obligations for professional accounts
  SELECT EXISTS (
    SELECT 1
    FROM public.professional_wallets pw
    WHERE pw.user_id = v_user_id
      AND pw.outstanding_commission_kobo > 0
  ) INTO v_has_outstanding_commission;

  IF v_has_outstanding_commission THEN
    RAISE EXCEPTION 'CONFLICT: You have an outstanding commission balance on your professional wallet. Please settle it or contact EasyLife Customer Support before requesting account erasure.';
  END IF;

  INSERT INTO public.account_deletion_requests (
    user_id,
    reason,
    status
  ) VALUES (
    v_user_id,
    trim(p_reason),
    'pending'
  )
  RETURNING id INTO v_request_id;

  INSERT INTO public.audit_logs (
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    new_values
  ) VALUES (
    v_user_id,
    'customer',
    'privacy.account_deletion_requested',
    'account_deletion_request',
    v_request_id::text,
    jsonb_build_object(
      'request_id', v_request_id,
      'requested_at', now(),
      'statutory_framework', 'NDPA_2023_SEC_34'
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'request_id', v_request_id,
    'status', 'pending',
    'message', 'Your account deletion request has been recorded under the Nigeria Data Protection Act 2023. Our DPO and administration will review within statutory timeframes.'
  );
END;
$function$;

-- 3. Drop obsolete booking trigger first
DROP TRIGGER IF EXISTS trg_bookings_prevent_disputed_completion ON public.bookings;
DROP FUNCTION IF EXISTS public.prevent_disputed_booking_completion();

-- 4. Drop unused nullable dispute_id columns on refund tables (all legitimate refund records preserved!)
ALTER TABLE public.financial_refunds DROP COLUMN IF EXISTS dispute_id;
ALTER TABLE public.refunds DROP COLUMN IF EXISTS dispute_id;

-- 5. Remove 'disputed' from professional_commission_obligations status constraint
ALTER TABLE public.professional_commission_obligations
  DROP CONSTRAINT IF EXISTS professional_commission_obligations_status_check;

ALTER TABLE public.professional_commission_obligations
  ADD CONSTRAINT professional_commission_obligations_status_check
  CHECK (status IN ('outstanding', 'partially_collected', 'collected', 'waived', 'reversed'));

-- 6. Drop pure dispute functions that return table types, then drop obsolete dispute tables, then helper function & enum
DROP FUNCTION IF EXISTS public.admin_resolve_dispute(uuid, public.dispute_status, text);
DROP FUNCTION IF EXISTS public.admin_update_dispute(uuid, public.dispute_status, uuid, text, text, text, bigint);
DROP FUNCTION IF EXISTS public.submit_booking_dispute(uuid, text, text, bigint, jsonb);

DROP TABLE IF EXISTS public.dispute_evidence;
DROP TABLE IF EXISTS public.dispute_internal_notes;
DROP TABLE IF EXISTS public.disputes;

DROP FUNCTION IF EXISTS public.is_dispute_participant(uuid);
DROP TYPE IF EXISTS public.dispute_status;

-- 7. Remove obsolete platform setting
DELETE FROM public.platform_settings
WHERE key = 'marketplace.dispute_auto_escalate_hours';

-- Note: Empty obsolete storage bucket 'maintenance-and-disputes' is deleted via the
-- official Supabase Storage REST API (storage.protect_delete blocks direct SQL deletes),
-- while historical files in 'dispute-evidence' remain private/read-only (client uploads disabled).
