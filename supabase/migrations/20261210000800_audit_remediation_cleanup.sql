-- ============================================================================
-- EasyLife Audit Remediation Migration (Critical -> Low DB Cleanup)
--
-- 1. Drops 5 leftover storage.objects RLS policies on 'dispute-evidence' and
--    'maintenance-and-disputes', replacing with admin-only read on 'dispute-evidence'
--    so no authenticated client can upload or delete directly via Storage API.
-- 2. Drops obsolete escrow RPC public.finance_record_booking_payment_pending.
-- 3. Cleans dead 'disputed' / 'maintenance-and-disputes' branches from live SQL RPCs:
--      - cancel_booking_with_policy
--      - pro_submit_job_completion
--      - update_booking_appointment_schedule
--      - update_booking_job_execution
--      - validate_storage_file_metadata
-- 4. Drops 3 confirmed-empty legacy duplicate tables (0 rows each, zero callers):
--      - public.payments (superseded by public.payment_transactions)
--      - public.refunds (superseded by public.financial_refunds)
--      - public.business_subscriptions (superseded by public.user_subscriptions)
-- 5. Removes redundant/test platform_settings rows:
--      - marketplace.maintenance_mode (duplicates maintenance_mode & settings.marketplace)
--      - test_ops_threshold (stale ops test artifact)
-- ============================================================================

-- 1. Drop leftover storage.objects dispute RLS policies (block all direct client writes)
DROP POLICY IF EXISTS easylife_dispute_evidence_insert ON storage.objects;
DROP POLICY IF EXISTS easylife_dispute_evidence_delete ON storage.objects;
DROP POLICY IF EXISTS easylife_dispute_evidence_read ON storage.objects;
DROP POLICY IF EXISTS easylife_maintenance_disputes_insert ON storage.objects;
DROP POLICY IF EXISTS easylife_maintenance_disputes_read ON storage.objects;

DROP POLICY IF EXISTS easylife_dispute_evidence_admin_archive_read ON storage.objects;
CREATE POLICY easylife_dispute_evidence_admin_archive_read
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'dispute-evidence' AND public.is_admin());

-- 2. Drop obsolete escrow-holding booking payment RPC
DROP FUNCTION IF EXISTS public.finance_record_booking_payment_pending(UUID, BIGINT, UUID);

-- 3. Clean dead 'disputed' & 'maintenance-and-disputes' branches from live SQL functions

CREATE OR REPLACE FUNCTION public.cancel_booking_with_policy(p_booking_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_booking RECORD;
  v_caller_id UUID;
  v_is_customer BOOLEAN;
  v_is_pro BOOLEAN;
  v_is_admin BOOLEAN;
  v_hours_until_start NUMERIC;
BEGIN
  v_caller_id := auth.uid();
  v_is_admin := public.is_admin();

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'NOT_FOUND', 'message', 'Booking not found');
  END IF;

  v_is_customer := (v_booking.customer_id = v_caller_id);
  v_is_pro := EXISTS (
    SELECT 1 FROM public.professional_profiles
    WHERE id = v_booking.professional_id AND user_id = v_caller_id
  );

  IF NOT (v_is_customer OR v_is_pro OR v_is_admin) THEN
    RETURN jsonb_build_object('success', false, 'error', 'FORBIDDEN', 'message', 'You do not have permission to cancel this booking');
  END IF;

  IF v_booking.status IN ('in_progress') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'JOB_IN_PROGRESS',
      'message', 'Job is already in progress on site. If you need assistance, please contact EasyLife Customer Support via WhatsApp or our website contact form.'
    );
  END IF;

  IF v_booking.status IN ('completed') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'JOB_COMPLETED',
      'message', 'Completed bookings cannot be cancelled.'
    );
  END IF;

  IF v_booking.status IN ('cancelled') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'ALREADY_CANCELLED',
      'message', 'This booking has already been cancelled.'
    );
  END IF;

  IF v_booking.scheduled_start_at IS NOT NULL THEN
    v_hours_until_start := extract(EPOCH FROM (v_booking.scheduled_start_at - now())) / 3600.0;
  ELSE
    v_hours_until_start := 999;
  END IF;

  UPDATE public.bookings
  SET status = 'cancelled'::public.booking_status,
      cancelled_at = now(),
      cancelled_by = v_caller_id,
      cancellation_reason = p_reason,
      updated_at = now()
  WHERE id = p_booking_id;

  UPDATE public.appointments
  SET status = 'cancelled',
      updated_at = now()
  WHERE booking_id = p_booking_id
    AND status IN ('requested', 'confirmed');

  IF v_booking.accepted_quotation_id IS NOT NULL THEN
    UPDATE public.quotations
    SET status = 'withdrawn',
        withdrawn_at = now(),
        updated_at = now()
    WHERE id = v_booking.accepted_quotation_id;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'booking_id', p_booking_id,
    'status', 'cancelled',
    'hours_before_schedule', v_hours_until_start,
    'reason', p_reason
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.pro_submit_job_completion(p_booking_id uuid, p_notes text, p_photos text[] DEFAULT '{}'::text[])
 RETURNS bookings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor_id UUID := auth.uid();
  v_booking public.bookings%ROWTYPE;
  v_pro_profile public.professional_profiles%ROWTYPE;
  v_photo_url TEXT;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id AND deleted_at IS NULL
  FOR UPDATE;

  IF v_booking.id IS NULL THEN
    RAISE EXCEPTION 'Booking not found.';
  END IF;

  SELECT * INTO v_pro_profile
  FROM public.professional_profiles
  WHERE id = v_booking.professional_id AND user_id = v_actor_id;

  IF v_pro_profile.id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN: Only the assigned professional can submit job completion.';
  END IF;

  IF v_booking.status NOT IN ('in_progress', 'scheduled', 'confirmed') THEN
    RAISE EXCEPTION 'Completion can only be submitted for in-progress or scheduled bookings. Current status: %', v_booking.status;
  END IF;

  UPDATE public.bookings
  SET status = 'pro_marked_complete',
      pro_marked_complete_at = now(),
      pro_completion_notes = p_notes,
      updated_at = now()
  WHERE id = v_booking.id
  RETURNING * INTO v_booking;

  IF p_photos IS NOT NULL AND array_length(p_photos, 1) > 0 THEN
    FOREACH v_photo_url IN ARRAY p_photos LOOP
      INSERT INTO public.booking_attachments (
        booking_id, uploaded_by, storage_bucket, storage_path,
        file_name, mime_type, file_size_bytes, attachment_stage, caption
      ) VALUES (
        v_booking.id, v_actor_id, 'service-request-media', v_photo_url,
        coalesce(split_part(v_photo_url, '/', -1), 'completion_proof.jpg'),
        'image/jpeg', 1048576, 'completion', 'Professional completion proof photograph'
      ) ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  INSERT INTO public.booking_status_history (
    booking_id, from_status, to_status, changed_by, reason
  ) VALUES (
    v_booking.id, 'in_progress', 'pro_marked_complete', v_actor_id,
    coalesce(p_notes, 'Professional submitted completion request for customer inspection.')
  );

  INSERT INTO public.notifications (
    user_id, notification_type, title, body, action_url, entity_type, entity_id, metadata
  ) VALUES (
    v_booking.customer_id,
    'job_completion_request',
    'Job Completion Request Submitted',
    coalesce(v_pro_profile.business_name, 'Specialist') || ' has requested your inspection and completion approval for booking #' || v_booking.reference_code || '.',
    '/bookings/' || v_booking.id,
    'booking',
    v_booking.id,
    jsonb_build_object('booking_id', v_booking.id, 'reference_code', v_booking.reference_code, 'actor_user_id', v_actor_id)
  );

  RETURN v_booking;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_booking_appointment_schedule(p_booking_id uuid, p_scheduled_start timestamp with time zone, p_scheduled_end timestamp with time zone DEFAULT NULL::timestamp with time zone, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_booking RECORD;
  v_caller_id UUID := auth.uid();
  v_is_customer BOOLEAN;
  v_is_pro BOOLEAN;
  v_is_admin BOOLEAN;
  v_end_at TIMESTAMPTZ;
  v_has_conflict BOOLEAN := false;
BEGIN
  v_is_admin := public.is_admin();

  IF v_caller_id IS NULL AND NOT v_is_admin THEN
    RETURN jsonb_build_object('success', false, 'error', 'UNAUTHENTICATED', 'message', 'Authentication required.');
  END IF;

  IF p_scheduled_start IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_TIME', 'message', 'A valid scheduled start timestamp is required.');
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'NOT_FOUND', 'message', 'Booking not found.');
  END IF;

  v_is_customer := (v_booking.customer_id = v_caller_id);
  v_is_pro := EXISTS (
    SELECT 1 FROM public.professional_profiles pp
    WHERE pp.id = v_booking.professional_id AND pp.user_id = v_caller_id
  );

  IF NOT (v_is_customer OR v_is_pro OR v_is_admin) THEN
    RETURN jsonb_build_object('success', false, 'error', 'FORBIDDEN', 'message', 'Not authorized to reschedule this appointment.');
  END IF;

  IF v_booking.status::text IN ('completed', 'cancelled') THEN
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_STATE', 'message', format('Cannot reschedule booking in status: %s', v_booking.status));
  END IF;

  v_end_at := COALESCE(p_scheduled_end, p_scheduled_start + INTERVAL '2 hours');
  IF v_end_at <= p_scheduled_start THEN
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_TIME', 'message', 'Scheduled end time must be after start time.');
  END IF;

  IF v_booking.professional_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.professional_id = v_booking.professional_id
        AND a.booking_id <> p_booking_id
        AND a.status IN ('confirmed', 'rescheduled', 'in_progress')
        AND a.scheduled_start_at < v_end_at
        AND a.scheduled_end_at > p_scheduled_start
    ) INTO v_has_conflict;

    IF v_has_conflict THEN
      RETURN jsonb_build_object('success', false, 'error', 'APPOINTMENT_CONFLICT', 'message', 'Another confirmed appointment overlaps with the selected schedule window.');
    END IF;
  END IF;

  UPDATE public.bookings
  SET scheduled_start_at = p_scheduled_start,
      scheduled_end_at = v_end_at,
      preferred_date = p_scheduled_start::date,
      updated_at = now()
  WHERE id = p_booking_id;

  UPDATE public.appointments
  SET scheduled_date = p_scheduled_start::date,
      start_time = p_scheduled_start::time,
      end_time = v_end_at::time,
      scheduled_start_at = p_scheduled_start,
      scheduled_end_at = v_end_at,
      notes = COALESCE(NULLIF(trim(p_notes), ''), notes),
      updated_at = now()
  WHERE booking_id = p_booking_id
    AND status IN ('confirmed', 'pending', 'rescheduled');

  INSERT INTO public.audit_logs (
    actor_user_id, actor_role, action, entity_type, entity_id, old_values, new_values
  ) VALUES (
    v_caller_id,
    (CASE WHEN v_is_admin THEN 'admin' WHEN v_is_pro THEN 'professional' ELSE 'customer' END)::public.user_role,
    'booking.appointment_rescheduled',
    'booking',
    p_booking_id::text,
    jsonb_build_object('scheduled_start_at', v_booking.scheduled_start_at, 'scheduled_end_at', v_booking.scheduled_end_at),
    jsonb_build_object('scheduled_start_at', p_scheduled_start, 'scheduled_end_at', v_end_at)
  );

  RETURN jsonb_build_object(
    'success', true,
    'booking_id', p_booking_id,
    'scheduled_start_at', p_scheduled_start,
    'scheduled_end_at', v_end_at
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_booking_job_execution(p_booking_id uuid, p_action text, p_completion_notes text DEFAULT NULL::text)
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
  WHERE id = p_booking_id AND deleted_at IS NULL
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

    RETURN jsonb_build_object('success', true, 'booking_id', p_booking_id, 'status', 'in_progress', 'actual_start_at', v_started_at);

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
      user_id, notification_type, title, body, action_url, entity_type, entity_id, metadata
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

    RETURN jsonb_build_object('success', true, 'booking_id', p_booking_id, 'status', 'pro_marked_complete', 'actual_end_at', v_ended_at);
  ELSE
    RETURN jsonb_build_object('success', false, 'error', 'INVALID_ACTION', 'message', 'Unknown action');
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.validate_storage_file_metadata(p_bucket_id text, p_object_name text, p_mime_type text, p_size_bytes bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
  v_ext TEXT;
BEGIN
  IF p_bucket_id IS NULL OR p_object_name IS NULL OR p_mime_type IS NULL OR p_size_bytes IS NULL THEN
    RETURN false;
  END IF;

  IF p_size_bytes <= 0 THEN
    RETURN false;
  END IF;

  IF p_object_name LIKE '%..%' OR p_object_name LIKE '/%' THEN
    RETURN false;
  END IF;

  v_ext := lower(substring(p_object_name FROM '\.([a-zA-Z0-9]+)$'));

  IF p_bucket_id = 'avatars' THEN
    RETURN p_size_bytes <= 2097152
      AND p_mime_type IN ('image/jpeg', 'image/png', 'image/webp')
      AND v_ext IN ('jpg', 'jpeg', 'png', 'webp');
  ELSIF p_bucket_id = 'portfolio-media' THEN
    RETURN p_size_bytes <= 5242880
      AND p_mime_type IN ('image/jpeg', 'image/png', 'image/webp')
      AND v_ext IN ('jpg', 'jpeg', 'png', 'webp');
  ELSIF p_bucket_id IN ('service-request-media', 'booking-attachments', 'message-attachments') THEN
    RETURN p_size_bytes <= 8388608
      AND p_mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
      AND v_ext IN ('jpg', 'jpeg', 'png', 'webp', 'pdf');
  ELSIF p_bucket_id IN ('verification-documents', 'maintenance-invoices') THEN
    RETURN p_size_bytes <= 10485760
      AND p_mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
      AND v_ext IN ('jpg', 'jpeg', 'png', 'webp', 'pdf');
  END IF;

  RETURN false;
END;
$function$;

-- 4. Drop 3 confirmed-empty legacy duplicate tables safely (only if 0 rows exist!)
DO $$
DECLARE
  v_cnt BIGINT;
BEGIN
  IF to_regclass('public.refunds') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.refunds' INTO v_cnt;
    IF v_cnt = 0 THEN
      DROP TABLE public.refunds;
    END IF;
  END IF;

  IF to_regclass('public.payments') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.payments' INTO v_cnt;
    IF v_cnt = 0 THEN
      DROP TABLE public.payments;
    END IF;
  END IF;

  IF to_regclass('public.business_subscriptions') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.business_subscriptions' INTO v_cnt;
    IF v_cnt = 0 THEN
      DROP TABLE public.business_subscriptions;
    END IF;
  END IF;
END $$;

-- 5. Remove redundant/stale platform_settings rows
DELETE FROM public.platform_settings
WHERE key IN ('marketplace.maintenance_mode', 'test_ops_threshold');
