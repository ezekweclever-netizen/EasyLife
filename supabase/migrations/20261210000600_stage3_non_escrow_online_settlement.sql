-- ============================================================================
-- EasyLife Stage 3: Non-Escrow Direct Online Settlement & Dispute-Free Finance RPCs
--
-- Aligns online Paystack booking payments with EasyLife's non-escrow hybrid
-- marketplace policy:
--   1. Verified online Paystack booking payments (when subaccount split is not
--      applied) credit the professional's available wallet balance directly
--      without holding funds pending customer completion confirmation.
--   2. Automatically triggers FIFO recovery of any prior direct-payment
--      outstanding commission obligations from newly credited online earnings.
--   3. Never deducts an online booking's own commission a second time.
--   4. Removes obsolete `public.disputes` queries from finance settlement RPCs
--      ahead of Stage 4 database cleanup.
-- ============================================================================

-- 1. Direct Non-Escrow Online Booking Payment Settlement RPC
CREATE OR REPLACE FUNCTION public.finance_settle_online_booking_payment(
  p_payment_transaction_id UUID,
  p_gateway_fee_kobo BIGINT DEFAULT 0,
  p_actor_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_tx public.payment_transactions%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_wallet public.professional_wallets%ROWTYPE;
  v_comm RECORD;
  v_idem_base TEXT;
  v_existing_id UUID;
  v_fee_kobo BIGINT := GREATEST(0, COALESCE(p_gateway_fee_kobo, 0));
  v_recovery JSONB := '{}'::jsonb;
  v_prev_trusted TEXT;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may settle online booking payments.';
  END IF;

  SELECT * INTO v_tx
  FROM public.payment_transactions
  WHERE id = p_payment_transaction_id
  FOR UPDATE;

  IF v_tx.id IS NULL THEN
    RAISE EXCEPTION 'Payment transaction % not found.', p_payment_transaction_id;
  END IF;

  IF v_tx.status <> 'successful' THEN
    RAISE EXCEPTION 'Payment transaction % is in status %, expected successful.', v_tx.reference, v_tx.status;
  END IF;

  IF v_tx.booking_id IS NULL THEN
    RAISE EXCEPTION 'Payment transaction % is not linked to a booking.', v_tx.reference;
  END IF;

  v_idem_base := 'booking_online_settle:' || v_tx.id::text;

  -- Strict idempotency check (guards against retries & prior legacy/split settlements)
  SELECT id INTO v_existing_id
  FROM public.financial_ledger_entries
  WHERE idempotency_key IN (
    v_idem_base || ':cash',
    'booking_pay_pending:' || v_tx.id::text || ':cash',
    'booking_pay_split:' || v_tx.id::text || ':gmv'
  )
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'payment_transaction_id', v_tx.id,
      'booking_id', v_tx.booking_id,
      'message', 'Online booking payment already settled in financial ledger.'
    );
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = v_tx.booking_id
  FOR UPDATE;

  IF v_booking.id IS NULL THEN
    RAISE EXCEPTION 'Booking % not found for payment %.', v_tx.booking_id, v_tx.reference;
  END IF;

  IF v_booking.professional_id IS NULL THEN
    RAISE EXCEPTION 'Booking % has no assigned professional.', v_booking.id;
  END IF;

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  v_wallet := public.ensure_professional_wallet(v_booking.professional_id);
  SELECT * INTO v_wallet
  FROM public.professional_wallets
  WHERE id = v_wallet.id
  FOR UPDATE;

  -- Resolve & freeze applicable commission snapshot via ONE central commission engine
  SELECT * INTO v_comm
  FROM public.resolve_applicable_commission(
    v_tx.amount_kobo,
    v_booking.professional_id,
    v_booking.service_id,
    v_booking.category_id,
    v_booking.city
  );

  UPDATE public.payment_transactions
  SET
    revenue_stream = 'booking_commission',
    payment_mode = 'online_paystack',
    source_entity_type = 'booking',
    source_entity_id = v_booking.id,
    professional_id = v_booking.professional_id,
    gateway_fee_kobo = GREATEST(gateway_fee_kobo, v_fee_kobo),
    net_settled_kobo = amount_kobo - GREATEST(gateway_fee_kobo, v_fee_kobo),
    updated_at = now()
  WHERE id = v_tx.id;

  -- Non-escrow: mark booking paid and earnings immediately available; commission collected once
  UPDATE public.bookings
  SET
    payment_mode = 'online_paystack',
    payment_status = 'paid',
    commission_setting_id = v_comm.commission_setting_id,
    commission_bps_applied = v_comm.commission_bps,
    commission_flat_fee_kobo_applied = v_comm.flat_fee_kobo,
    platform_commission_kobo = v_comm.commission_kobo,
    professional_net_earnings_kobo = v_comm.professional_net_kobo,
    commission_collection_status = 'collected',
    earnings_status = 'available',
    earnings_released_at = COALESCE(earnings_released_at, now()),
    updated_at = now()
  WHERE id = v_booking.id;

  -- 1. Cash collected clearing leg
  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, payment_transaction_id, payment_reference,
    booking_id, user_id, professional_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id, metadata
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_tx.reference, v_tx.id, v_tx.reference,
    v_booking.id, v_tx.user_id, v_booking.professional_id, 'booking', v_booking.id,
    'platform_cash_clearing', 'booking_commission', 'customer_payment', 'credit',
    v_tx.amount_kobo, 'NGN', 'posted', 'booking.online_payment.verified',
    'Verified online Paystack payment collected for ' || v_booking.reference_code,
    v_idem_base || ':cash', p_actor_user_id,
    jsonb_build_object(
      'rule_source', v_comm.rule_source,
      'commission_bps', v_comm.commission_bps,
      'flat_fee_kobo', v_comm.flat_fee_kobo,
      'settlement_mode', 'direct_wallet_available'
    )
  );

  -- 2. Online Booking GMV memo (NEVER summed into EasyLife revenue)
  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, payment_transaction_id, payment_reference,
    booking_id, user_id, professional_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id, metadata
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_tx.reference, v_tx.id, v_tx.reference,
    v_booking.id, v_tx.user_id, v_booking.professional_id, 'booking', v_booking.id,
    'platform_booking_gmv', 'booking_commission', 'booking_gmv_recorded', 'credit',
    v_tx.amount_kobo, 'NGN', 'posted', 'booking.online_payment.verified',
    'Online booking GMV recorded for ' || v_booking.reference_code,
    v_idem_base || ':gmv', p_actor_user_id,
    jsonb_build_object('booking_reference', v_booking.reference_code)
  );

  -- 3. EasyLife commission revenue leg (collected ONCE)
  IF v_comm.commission_kobo > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      booking_id, wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_tx.reference, v_tx.id, v_tx.reference,
      v_booking.id, v_wallet.id, v_wallet.user_id, v_booking.professional_id, 'booking', v_booking.id,
      'platform_commission_revenue', 'booking_commission', 'commission_earned', 'credit',
      v_comm.commission_kobo, 'NGN', 'posted', 'booking.online_payment.verified',
      'EasyLife online booking commission earned on ' || v_booking.reference_code,
      v_idem_base || ':commission', p_actor_user_id,
      jsonb_build_object(
        'commission_bps', v_comm.commission_bps,
        'flat_fee_kobo', v_comm.flat_fee_kobo,
        'gross_amount_kobo', v_tx.amount_kobo
      )
    );
  END IF;

  -- 4. Professional net earnings credited DIRECTLY to available wallet liability (NON-ESCROW)
  IF v_comm.professional_net_kobo > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      booking_id, wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_tx.reference, v_tx.id, v_tx.reference,
      v_booking.id, v_wallet.id, v_wallet.user_id, v_booking.professional_id, 'booking', v_booking.id,
      'pro_available_liability', 'booking_commission', 'pro_earnings_released', 'credit',
      v_comm.professional_net_kobo, 'NGN', 'posted', 'booking.online_payment.verified',
      'Available online earnings credited directly for booking ' || v_booking.reference_code,
      v_idem_base || ':pro_available', p_actor_user_id,
      jsonb_build_object(
        'booking_reference', v_booking.reference_code,
        'gross_amount_kobo', v_tx.amount_kobo,
        'commission_kobo', v_comm.commission_kobo,
        'commission_bps', v_comm.commission_bps
      )
    );
  END IF;

  -- 5. Optional Paystack gateway processing fee (recorded once)
  IF v_fee_kobo > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      booking_id, user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_tx.reference, v_tx.id, v_tx.reference,
      v_booking.id, v_tx.user_id, v_booking.professional_id, 'payment_transaction', v_tx.id,
      'platform_gateway_fee', 'booking_commission', 'gateway_fee', 'debit',
      v_fee_kobo, 'NGN', 'posted', 'booking.online_payment.verified',
      'Paystack processing fee for online payment ' || v_tx.reference,
      v_idem_base || ':gateway_fee', p_actor_user_id
    );
  END IF;

  UPDATE public.professional_wallets
  SET
    available_balance_kobo = available_balance_kobo + v_comm.professional_net_kobo,
    total_earned_kobo = total_earned_kobo + v_comm.professional_net_kobo,
    total_online_earned_kobo = total_online_earned_kobo + v_comm.professional_net_kobo,
    total_commission_kobo = total_commission_kobo + v_comm.commission_kobo,
    updated_at = now()
  WHERE id = v_wallet.id;

  -- 6. Automatically recover any PRIOR direct-payment commission obligations in FIFO order!
  --    (Never deducts this online booking's own commission because no obligation exists for it.)
  v_recovery := public.finance_recover_outstanding_commissions(
    v_booking.professional_id,
    'future_online_earning',
    v_tx.id,
    v_booking.id,
    p_actor_user_id,
    'online_settle_rec:' || v_booking.id::text
  );

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values
  ) VALUES (
    p_actor_user_id, 'finance.online_booking_settled_direct', 'payment_transaction', v_tx.id::text,
    jsonb_build_object(
      'reference', v_tx.reference,
      'booking_id', v_booking.id,
      'wallet_id', v_wallet.id,
      'gross_kobo', v_tx.amount_kobo,
      'commission_kobo', v_comm.commission_kobo,
      'professional_net_kobo', v_comm.professional_net_kobo,
      'gateway_fee_kobo', v_fee_kobo,
      'recovered_outstanding_commission_kobo', COALESCE((v_recovery->>'recovered_kobo')::bigint, 0)
    )
  );

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'payment_transaction_id', v_tx.id,
    'booking_id', v_booking.id,
    'wallet_id', v_wallet.id,
    'gross_amount_kobo', v_tx.amount_kobo,
    'commission_kobo', v_comm.commission_kobo,
    'professional_net_kobo', v_comm.professional_net_kobo,
    'commission_recovery', v_recovery
  );
END;
$$;

-- 2. Remove obsolete public.disputes check from finance_settle_direct_booking_payment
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

  -- Strict idempotency: if obligation already exists for this booking, return it without duplicate deductions!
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

  -- Require BOTH customer and professional confirmation unless admin override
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

  SELECT public.is_revenue_stream_enabled('booking_commission') INTO v_stream_enabled;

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

  -- 1. Record Direct Booking GMV memo ONLY (NEVER EasyLife cash clearing or revenue!)
  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, booking_id, wallet_id,
    user_id, professional_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id, metadata
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_booking.reference_code, v_booking.id, v_wallet.id,
    v_booking.customer_id, v_booking.professional_id, 'booking', v_booking.id,
    'platform_direct_booking_gmv', 'booking_commission', 'direct_booking_gmv_recorded', 'credit',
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

  -- 2. Create Commission Obligation & immediately recover from available wallet balance if sufficient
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
    CASE WHEN NOT v_stream_enabled THEN 'Booking commission revenue stream disabled by Super Admin.' ELSE NULL END,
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
      'pro_commission_obligation', 'booking_commission', 'commission_obligation_created', 'credit',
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

-- 3. Remove obsolete escrow/dispute blocks from finance_release_booking_earnings
CREATE OR REPLACE FUNCTION public.finance_release_booking_earnings(
  p_booking_id UUID,
  p_actor_user_id UUID DEFAULT NULL,
  p_source_event TEXT DEFAULT 'booking.completion.confirmed'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_tx public.payment_transactions%ROWTYPE;
  v_wallet public.professional_wallets%ROWTYPE;
  v_idem_base TEXT;
  v_existing_id UUID;
  v_comm_kobo BIGINT;
  v_pro_net_kobo BIGINT;
  v_recovery JSONB := '{}'::jsonb;
  v_prev_trusted TEXT;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may release booking earnings.';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id AND deleted_at IS NULL
  FOR UPDATE;

  IF v_booking.id IS NULL THEN
    RAISE EXCEPTION 'Booking % not found.', p_booking_id;
  END IF;

  IF v_booking.payment_mode = 'direct_payment' OR v_booking.online_split_applied THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'released', true,
      'booking_id', v_booking.id,
      'reason', CASE WHEN v_booking.online_split_applied THEN 'already_settled_via_paystack_split' ELSE 'direct_payment_settled_separately' END
    );
  END IF;

  IF v_booking.professional_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'released', false, 'reason', 'no_professional_assigned');
  END IF;

  v_idem_base := 'booking_release:' || v_booking.id::text;

  SELECT id INTO v_existing_id
  FROM public.financial_ledger_entries
  WHERE idempotency_key IN (v_idem_base || ':pro_available', v_idem_base || ':commission')
  LIMIT 1;

  IF v_existing_id IS NOT NULL OR v_booking.earnings_status = 'available' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'released', true,
      'booking_id', v_booking.id,
      'message', 'Booking earnings were already released.'
    );
  END IF;

  SELECT * INTO v_tx
  FROM public.payment_transactions
  WHERE booking_id = v_booking.id
    AND status = 'successful'
  ORDER BY paid_at DESC NULLS LAST, created_at DESC
  LIMIT 1;

  IF v_tx.id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'released', false,
      'reason', 'no_verified_customer_payment'
    );
  END IF;

  -- If earnings were never posted as pending, settle directly via non-escrow RPC!
  IF v_booking.earnings_status = 'none' OR v_booking.professional_net_earnings_kobo IS NULL THEN
    RETURN public.finance_settle_online_booking_payment(v_tx.id, v_tx.gateway_fee_kobo, p_actor_user_id);
  END IF;

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  v_comm_kobo := COALESCE(v_booking.platform_commission_kobo, 0);
  v_pro_net_kobo := COALESCE(v_booking.professional_net_earnings_kobo, 0);

  v_wallet := public.ensure_professional_wallet(v_booking.professional_id);
  SELECT * INTO v_wallet FROM public.professional_wallets WHERE id = v_wallet.id FOR UPDATE;

  IF v_wallet.pending_balance_kobo < v_pro_net_kobo THEN
    PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
    RAISE EXCEPTION 'Insufficient pending wallet balance (%) to release booking earnings (%).',
      v_wallet.pending_balance_kobo, v_pro_net_kobo;
  END IF;

  IF v_pro_net_kobo > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      booking_id, wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_tx.reference, v_tx.id, v_tx.reference,
      v_booking.id, v_wallet.id, v_wallet.user_id, v_booking.professional_id, 'booking', v_booking.id,
      'pro_pending_liability', 'booking_commission', 'pro_earnings_released', 'debit',
      v_pro_net_kobo, 'NGN', 'posted', p_source_event,
      'Release pending online earnings for booking ' || v_booking.reference_code,
      v_idem_base || ':pro_pending_debit', p_actor_user_id,
      jsonb_build_object('booking_reference', v_booking.reference_code)
    );

    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      booking_id, wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_tx.reference, v_tx.id, v_tx.reference,
      v_booking.id, v_wallet.id, v_wallet.user_id, v_booking.professional_id, 'booking', v_booking.id,
      'pro_available_liability', 'booking_commission', 'pro_earnings_released', 'credit',
      v_pro_net_kobo, 'NGN', 'posted', p_source_event,
      'Available online earnings credited for booking ' || v_booking.reference_code,
      v_idem_base || ':pro_available', p_actor_user_id,
      jsonb_build_object(
        'booking_reference', v_booking.reference_code,
        'gross_amount_kobo', v_tx.amount_kobo,
        'commission_kobo', v_comm_kobo,
        'commission_bps', v_booking.commission_bps_applied
      )
    );
  END IF;

  IF v_comm_kobo > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      booking_id, wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_tx.reference, v_tx.id, v_tx.reference,
      v_booking.id, v_wallet.id, v_wallet.user_id, v_booking.professional_id, 'booking', v_booking.id,
      'platform_commission_revenue', 'booking_commission', 'commission_earned', 'credit',
      v_comm_kobo, 'NGN', 'posted', p_source_event,
      'EasyLife online booking commission earned on ' || v_booking.reference_code,
      v_idem_base || ':commission', p_actor_user_id,
      jsonb_build_object(
        'commission_bps', v_booking.commission_bps_applied,
        'flat_fee_kobo', v_booking.commission_flat_fee_kobo_applied,
        'gross_amount_kobo', v_tx.amount_kobo
      )
    );
  END IF;

  UPDATE public.professional_wallets
  SET
    pending_balance_kobo = pending_balance_kobo - v_pro_net_kobo,
    available_balance_kobo = available_balance_kobo + v_pro_net_kobo,
    total_earned_kobo = total_earned_kobo + v_pro_net_kobo,
    total_online_earned_kobo = total_online_earned_kobo + v_pro_net_kobo,
    total_commission_kobo = total_commission_kobo + v_comm_kobo,
    updated_at = now()
  WHERE id = v_wallet.id;

  UPDATE public.bookings
  SET
    payment_mode = 'online_paystack',
    commission_collection_status = 'collected',
    earnings_status = 'available',
    earnings_released_at = now(),
    updated_at = now()
  WHERE id = v_booking.id;

  v_recovery := public.finance_recover_outstanding_commissions(
    v_booking.professional_id,
    'future_online_earning',
    v_tx.id,
    v_booking.id,
    p_actor_user_id,
    'online_release_rec:' || v_booking.id::text
  );

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values, metadata
  ) VALUES (
    p_actor_user_id, 'finance.booking_earnings_released', 'booking', v_booking.id::text,
    jsonb_build_object(
      'wallet_id', v_wallet.id,
      'professional_net_kobo', v_pro_net_kobo,
      'platform_commission_kobo', v_comm_kobo,
      'payment_reference', v_tx.reference,
      'recovered_outstanding_commission_kobo', COALESCE((v_recovery->>'recovered_kobo')::bigint, 0)
    ),
    jsonb_build_object('source_event', p_source_event)
  );

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'released', true,
    'booking_id', v_booking.id,
    'wallet_id', v_wallet.id,
    'professional_net_kobo', v_pro_net_kobo,
    'platform_commission_kobo', v_comm_kobo,
    'commission_recovery', v_recovery
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.finance_settle_online_booking_payment(UUID, BIGINT, UUID) TO authenticated, service_role;
