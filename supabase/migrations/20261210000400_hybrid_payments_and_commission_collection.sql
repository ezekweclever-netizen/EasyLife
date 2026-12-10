-- ============================================================================
-- EasyLife Hybrid Marketplace Payment & Professional Wallet Commission
-- Collection Architecture (Unified Extension to Stages 2–7 Financial System)
--
-- Supports BOTH:
--   1. Online Payments via existing Paystack integration (with optional
--      Paystack Subaccount Payment Splitting — zero double-deduction)
--   2. Direct Payments (Cash, Bank Transfer, POS, Other) with dual confirmation,
--      immutable Commission Obligations, automatic Wallet Deductions, and
--      FIFO recovery from subsequent online earnings or Wallet Top-Ups.
--
-- Non-Escrow Principle:
--   - EasyLife operates without an escrow system.
--   - Direct payments are NEVER recorded as EasyLife payment revenue.
--   - Outstanding commission obligations are NEVER counted as collected revenue.
--   - Wallet top-ups are NEVER counted as platform revenue (only recovered
--     commissions are recognised as EasyLife commission revenue).
--   - Available cash balance can NEVER silently become negative.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXTEND EXISTING TABLES (ADDITIVE, BACKWARD-COMPATIBLE, ZERO DUPLICATION)
-- ----------------------------------------------------------------------------

-- 1a. Bookings: hybrid payment mode, direct-payment confirmation & split tracking
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS payment_mode TEXT NOT NULL DEFAULT 'unselected',
  ADD COLUMN IF NOT EXISTS direct_payment_method TEXT,
  ADD COLUMN IF NOT EXISTS direct_payment_amount_kobo BIGINT,
  ADD COLUMN IF NOT EXISTS direct_payment_notes TEXT,
  ADD COLUMN IF NOT EXISTS customer_payment_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS pro_payment_confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS commission_collection_status TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS online_split_applied BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS paystack_subaccount_code TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_payment_mode_check') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_payment_mode_check
      CHECK (payment_mode IN ('unselected', 'online_paystack', 'direct_payment'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_direct_payment_method_check') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_direct_payment_method_check
      CHECK (direct_payment_method IS NULL OR direct_payment_method IN ('cash', 'bank_transfer', 'pos', 'other'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_direct_payment_amount_check') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_direct_payment_amount_check
      CHECK (direct_payment_amount_kobo IS NULL OR direct_payment_amount_kobo > 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_commission_collection_status_check') THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_commission_collection_status_check
      CHECK (commission_collection_status IN (
        'none',
        'paystack_split',
        'collected',
        'partially_collected',
        'outstanding',
        'waived',
        'reversed'
      ));
  END IF;
END $$;

-- Backfill already-paid historical bookings to online_paystack
UPDATE public.bookings
SET payment_mode = 'online_paystack'
WHERE payment_status = 'paid'
  AND payment_mode = 'unselected';

CREATE INDEX IF NOT EXISTS idx_bookings_payment_mode_commission_status
  ON public.bookings (payment_mode, commission_collection_status, created_at DESC);

-- 1b. Professional Bank Accounts: optional Paystack subaccount code for online split
ALTER TABLE public.professional_bank_accounts
  ADD COLUMN IF NOT EXISTS paystack_subaccount_code TEXT;

CREATE INDEX IF NOT EXISTS idx_pro_bank_accounts_subaccount
  ON public.professional_bank_accounts (professional_id, paystack_subaccount_code)
  WHERE paystack_subaccount_code IS NOT NULL AND is_active = true;

-- 1c. Professional Wallets: separate non-escrow tracking for obligations, deductions, top-ups & channels
ALTER TABLE public.professional_wallets
  ADD COLUMN IF NOT EXISTS outstanding_commission_kobo BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_commission_deducted_kobo BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_top_ups_kobo BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_direct_gmv_kobo BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_online_earned_kobo BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_split_settled_kobo BIGINT NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pro_wallets_outstanding_commission_nonneg') THEN
    ALTER TABLE public.professional_wallets
      ADD CONSTRAINT pro_wallets_outstanding_commission_nonneg CHECK (outstanding_commission_kobo >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pro_wallets_total_comm_deducted_nonneg') THEN
    ALTER TABLE public.professional_wallets
      ADD CONSTRAINT pro_wallets_total_comm_deducted_nonneg CHECK (total_commission_deducted_kobo >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pro_wallets_total_top_ups_nonneg') THEN
    ALTER TABLE public.professional_wallets
      ADD CONSTRAINT pro_wallets_total_top_ups_nonneg CHECK (total_top_ups_kobo >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pro_wallets_total_direct_gmv_nonneg') THEN
    ALTER TABLE public.professional_wallets
      ADD CONSTRAINT pro_wallets_total_direct_gmv_nonneg CHECK (total_direct_gmv_kobo >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pro_wallets_total_online_earned_nonneg') THEN
    ALTER TABLE public.professional_wallets
      ADD CONSTRAINT pro_wallets_total_online_earned_nonneg CHECK (total_online_earned_kobo >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pro_wallets_total_split_settled_nonneg') THEN
    ALTER TABLE public.professional_wallets
      ADD CONSTRAINT pro_wallets_total_split_settled_nonneg CHECK (total_split_settled_kobo >= 0);
  END IF;
END $$;

-- 1d. Payment Transactions: support wallet_top_up stream & Paystack split reconciliation fields
ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS payment_mode TEXT NOT NULL DEFAULT 'online_paystack',
  ADD COLUMN IF NOT EXISTS split_applied BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS paystack_subaccount_code TEXT,
  ADD COLUMN IF NOT EXISTS split_platform_commission_kobo BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS split_pro_settlement_kobo BIGINT NOT NULL DEFAULT 0;

ALTER TABLE public.payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_revenue_stream_check;

ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_revenue_stream_check
  CHECK (revenue_stream IN (
    'booking_commission',
    'professional_subscription',
    'business_subscription',
    'employer_subscription',
    'verification_payment',
    'advertising',
    'job_posting',
    'premium_tools',
    'wallet_top_up',
    'adjustment',
    'other'
  ));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_tx_payment_mode_check') THEN
    ALTER TABLE public.payment_transactions
      ADD CONSTRAINT payment_tx_payment_mode_check
      CHECK (payment_mode IN ('online_paystack', 'wallet_top_up', 'direct_payment'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payment_tx_split_amounts_nonneg') THEN
    ALTER TABLE public.payment_transactions
      ADD CONSTRAINT payment_tx_split_amounts_nonneg
      CHECK (split_platform_commission_kobo >= 0 AND split_pro_settlement_kobo >= 0);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. COMMISSION OBLIGATIONS & DEDUCTION RECORDS (DIRECT PAYMENT COLLECTION)
-- ----------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.pro_comm_obligation_fifo_seq;

CREATE TABLE IF NOT EXISTS public.professional_commission_obligations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fifo_seq BIGINT NOT NULL DEFAULT nextval('public.pro_comm_obligation_fifo_seq'),
  obligation_code TEXT NOT NULL UNIQUE,
  booking_id UUID NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL REFERENCES public.professional_profiles(id) ON DELETE RESTRICT,
  wallet_id UUID NOT NULL REFERENCES public.professional_wallets(id) ON DELETE RESTRICT,
  payment_mode TEXT NOT NULL DEFAULT 'direct_payment' CHECK (payment_mode = 'direct_payment'),
  direct_payment_method TEXT NOT NULL CHECK (direct_payment_method IN ('cash', 'bank_transfer', 'pos', 'other')),
  booking_gross_kobo BIGINT NOT NULL CHECK (booking_gross_kobo > 0),
  commission_setting_id UUID REFERENCES public.commission_settings(id) ON DELETE SET NULL,
  commission_bps INTEGER NOT NULL CHECK (commission_bps >= 0 AND commission_bps <= 5000),
  flat_fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (flat_fee_kobo >= 0),
  commission_due_kobo BIGINT NOT NULL CHECK (commission_due_kobo >= 0),
  commission_paid_kobo BIGINT NOT NULL DEFAULT 0 CHECK (commission_paid_kobo >= 0),
  commission_outstanding_kobo BIGINT NOT NULL CHECK (commission_outstanding_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'outstanding' CHECK (status IN (
    'outstanding',
    'partially_collected',
    'collected',
    'waived',
    'reversed',
    'disputed'
  )),
  customer_confirmed_at TIMESTAMPTZ,
  pro_confirmed_at TIMESTAMPTZ,
  settled_at TIMESTAMPTZ,
  waived_or_reversed_reason TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pro_comm_obligation_balance_invariant
    CHECK (
      status IN ('waived', 'reversed')
      OR (commission_paid_kobo + commission_outstanding_kobo = commission_due_kobo)
    ),
  CONSTRAINT pro_comm_obligation_never_overpaid
    CHECK (commission_paid_kobo <= commission_due_kobo)
);

ALTER TABLE public.professional_commission_obligations
  ADD COLUMN IF NOT EXISTS fifo_seq BIGINT NOT NULL DEFAULT nextval('public.pro_comm_obligation_fifo_seq');

DROP INDEX IF EXISTS public.idx_comm_obligations_pro_fifo;
CREATE INDEX idx_comm_obligations_pro_fifo
  ON public.professional_commission_obligations (professional_id, status, created_at ASC, fifo_seq ASC)
  WHERE status IN ('outstanding', 'partially_collected');

CREATE INDEX IF NOT EXISTS idx_comm_obligations_wallet_created
  ON public.professional_commission_obligations (wallet_id, created_at DESC);

-- Extend financial_ledger_entries with obligation_id & hybrid buckets/entry_types
ALTER TABLE public.financial_ledger_entries
  ADD COLUMN IF NOT EXISTS obligation_id UUID REFERENCES public.professional_commission_obligations(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_ledger_obligation
  ON public.financial_ledger_entries (obligation_id)
  WHERE obligation_id IS NOT NULL;

ALTER TABLE public.financial_ledger_entries
  DROP CONSTRAINT IF EXISTS financial_ledger_entries_account_bucket_check;

ALTER TABLE public.financial_ledger_entries
  ADD CONSTRAINT financial_ledger_entries_account_bucket_check
  CHECK (account_bucket IN (
    'platform_cash_clearing',
    'platform_booking_gmv',
    'platform_direct_booking_gmv',
    'platform_commission_revenue',
    'platform_subscription_revenue',
    'platform_verification_revenue',
    'platform_advertising_revenue',
    'platform_job_revenue',
    'platform_tools_revenue',
    'platform_gateway_fee',
    'platform_refund_contra',
    'platform_commission_reversal',
    'platform_operating_expense',
    'pro_pending_liability',
    'pro_available_liability',
    'pro_withdrawal_reserve',
    'pro_payout_disbursed',
    'pro_commission_obligation',
    'pro_wallet_top_up',
    'pro_split_settled',
    'platform_adjustment'
  ));

ALTER TABLE public.financial_ledger_entries
  DROP CONSTRAINT IF EXISTS financial_ledger_entries_revenue_stream_check;

ALTER TABLE public.financial_ledger_entries
  ADD CONSTRAINT financial_ledger_entries_revenue_stream_check
  CHECK (revenue_stream IS NULL OR revenue_stream IN (
    'booking_commission',
    'professional_subscription',
    'business_subscription',
    'employer_subscription',
    'verification_payment',
    'advertising',
    'job_posting',
    'premium_tools',
    'wallet_top_up',
    'operating_expense',
    'payout',
    'adjustment'
  ));

ALTER TABLE public.financial_ledger_entries
  DROP CONSTRAINT IF EXISTS financial_ledger_entries_entry_type_check;

ALTER TABLE public.financial_ledger_entries
  ADD CONSTRAINT financial_ledger_entries_entry_type_check
  CHECK (entry_type IN (
    'customer_payment',
    'booking_gmv_recorded',
    'direct_booking_gmv_recorded',
    'commission_earned',
    'commission_obligation_created',
    'commission_deducted_from_wallet',
    'commission_recovered_from_earning',
    'commission_recovered_from_top_up',
    'commission_obligation_waived',
    'commission_obligation_reversed',
    'pro_earnings_pending',
    'pro_earnings_released',
    'online_split_pro_settled',
    'wallet_top_up_credited',
    'subscription_revenue',
    'verification_revenue',
    'advertising_revenue',
    'job_posting_revenue',
    'premium_tool_revenue',
    'gateway_fee',
    'withdrawal_reserved',
    'withdrawal_completed',
    'withdrawal_failed_reversal',
    'withdrawal_reversed',
    'refund_issued',
    'commission_reversed',
    'pro_earnings_clawback',
    'operating_expense',
    'admin_adjustment'
  ));

-- Update immutability trigger on financial_ledger_entries to also freeze obligation_id
CREATE OR REPLACE FUNCTION public.prevent_financial_ledger_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Financial ledger entries are immutable and cannot be deleted. Post a linked reversal entry instead.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id <> OLD.id
       OR NEW.entry_code <> OLD.entry_code
       OR NEW.transaction_reference <> OLD.transaction_reference
       OR COALESCE(NEW.payment_transaction_id::text, '') <> COALESCE(OLD.payment_transaction_id::text, '')
       OR COALESCE(NEW.payment_reference, '') <> COALESCE(OLD.payment_reference, '')
       OR COALESCE(NEW.booking_id::text, '') <> COALESCE(OLD.booking_id::text, '')
       OR COALESCE(NEW.wallet_id::text, '') <> COALESCE(OLD.wallet_id::text, '')
       OR COALESCE(NEW.withdrawal_id::text, '') <> COALESCE(OLD.withdrawal_id::text, '')
       OR COALESCE(NEW.obligation_id::text, '') <> COALESCE(OLD.obligation_id::text, '')
       OR COALESCE(NEW.user_id::text, '') <> COALESCE(OLD.user_id::text, '')
       OR COALESCE(NEW.professional_id::text, '') <> COALESCE(OLD.professional_id::text, '')
       OR NEW.source_entity_type <> OLD.source_entity_type
       OR COALESCE(NEW.source_entity_id::text, '') <> COALESCE(OLD.source_entity_id::text, '')
       OR NEW.account_bucket <> OLD.account_bucket
       OR COALESCE(NEW.revenue_stream, '') <> COALESCE(OLD.revenue_stream, '')
       OR NEW.entry_type <> OLD.entry_type
       OR NEW.direction <> OLD.direction
       OR NEW.amount_kobo <> OLD.amount_kobo
       OR NEW.currency_code <> OLD.currency_code
       OR NEW.source_event <> OLD.source_event
       OR NEW.idempotency_key <> OLD.idempotency_key
       OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'Financial ledger entries are immutable. Financial amounts, buckets, accounts, and references cannot be altered.';
    END IF;

    IF NEW.status <> OLD.status AND current_setting('easylife.trusted_finance_rpc', true) <> 'true' THEN
      RAISE EXCEPTION 'Ledger entry status can only be transitioned via authorised financial RPCs.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Immutable commission deduction audit table
CREATE TABLE IF NOT EXISTS public.commission_deduction_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deduction_code TEXT NOT NULL UNIQUE,
  obligation_id UUID NOT NULL REFERENCES public.professional_commission_obligations(id) ON DELETE RESTRICT,
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  professional_id UUID NOT NULL REFERENCES public.professional_profiles(id) ON DELETE RESTRICT,
  wallet_id UUID NOT NULL REFERENCES public.professional_wallets(id) ON DELETE RESTRICT,
  source_type TEXT NOT NULL CHECK (source_type IN (
    'wallet_available_balance',
    'future_online_earning',
    'wallet_top_up',
    'admin_settlement'
  )),
  source_payment_transaction_id UUID REFERENCES public.payment_transactions(id) ON DELETE SET NULL,
  source_booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  ledger_entry_id UUID REFERENCES public.financial_ledger_entries(id) ON DELETE RESTRICT,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  remaining_obligation_after_kobo BIGINT NOT NULL CHECK (remaining_obligation_after_kobo >= 0),
  idempotency_key TEXT NOT NULL UNIQUE,
  notes TEXT,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_comm_deductions_obligation
  ON public.commission_deduction_records (obligation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_comm_deductions_pro
  ON public.commission_deduction_records (professional_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_commission_deduction_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  RAISE EXCEPTION 'Commission deduction records are immutable and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_commission_deduction_mutation ON public.commission_deduction_records;
CREATE TRIGGER trg_prevent_commission_deduction_mutation
  BEFORE UPDATE OR DELETE ON public.commission_deduction_records
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_commission_deduction_mutation();

-- ----------------------------------------------------------------------------
-- 3. CORE HYBRID FINANCIAL RPCs (ATOMIC, IDEMPOTENT, NON-ESCROW, FIFO)
-- ----------------------------------------------------------------------------

-- 3a. FIFO Automatic Commission Recovery Engine
-- Deducts unpaid direct-payment commission obligations in FIFO order from
-- available wallet balance, NEVER driving available_balance_kobo below 0 and
-- NEVER exceeding the legal/contractual commission_outstanding_kobo due.
CREATE OR REPLACE FUNCTION public.finance_recover_outstanding_commissions(
  p_professional_id UUID,
  p_source_type TEXT,
  p_source_payment_tx_id UUID DEFAULT NULL,
  p_source_booking_id UUID DEFAULT NULL,
  p_actor_user_id UUID DEFAULT NULL,
  p_idempotency_prefix TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_wallet public.professional_wallets%ROWTYPE;
  v_ob public.professional_commission_obligations%ROWTYPE;
  v_available BIGINT;
  v_deduct BIGINT;
  v_new_paid BIGINT;
  v_new_out BIGINT;
  v_new_status TEXT;
  v_total_recovered BIGINT := 0;
  v_count INTEGER := 0;
  v_entry_type TEXT;
  v_source_event TEXT;
  v_idem_key TEXT;
  v_wallet_ledger_id UUID;
  v_prefix TEXT;
  v_prev_trusted TEXT;
  v_details JSONB := '[]'::jsonb;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may execute commission recovery.';
  END IF;

  IF p_source_type NOT IN ('wallet_available_balance', 'future_online_earning', 'wallet_top_up', 'admin_settlement') THEN
    RAISE EXCEPTION 'Invalid commission recovery source_type: %.', p_source_type;
  END IF;

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  v_wallet := public.ensure_professional_wallet(p_professional_id);
  SELECT * INTO v_wallet
  FROM public.professional_wallets
  WHERE id = v_wallet.id
  FOR UPDATE;

  v_available := v_wallet.available_balance_kobo;
  IF v_available <= 0 OR v_wallet.outstanding_commission_kobo <= 0 THEN
    PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
    RETURN jsonb_build_object(
      'ok', true,
      'recovered_kobo', 0,
      'obligations_updated', 0,
      'remaining_available_kobo', v_wallet.available_balance_kobo,
      'remaining_outstanding_kobo', v_wallet.outstanding_commission_kobo,
      'deductions', v_details
    );
  END IF;

  v_entry_type := CASE
    WHEN p_source_type = 'wallet_available_balance' THEN 'commission_deducted_from_wallet'
    WHEN p_source_type = 'future_online_earning' THEN 'commission_recovered_from_earning'
    WHEN p_source_type = 'wallet_top_up' THEN 'commission_recovered_from_top_up'
    ELSE 'commission_deducted_from_wallet'
  END;

  v_source_event := CASE
    WHEN p_source_type = 'wallet_available_balance' THEN 'commission.deducted.wallet'
    WHEN p_source_type = 'future_online_earning' THEN 'commission.recovered.online_earning'
    WHEN p_source_type = 'wallet_top_up' THEN 'commission.recovered.wallet_top_up'
    ELSE 'commission.recovered.admin'
  END;

  v_prefix := COALESCE(
    NULLIF(trim(COALESCE(p_idempotency_prefix, '')), ''),
    'comm_rec:' || p_source_type || ':' || COALESCE(p_source_payment_tx_id::text, p_source_booking_id::text, gen_random_uuid()::text)
  );

  -- Strict FIFO ordering: oldest unpaid obligations settled first (deterministic even within same transaction)
  FOR v_ob IN
    SELECT *
    FROM public.professional_commission_obligations
    WHERE professional_id = p_professional_id
      AND status IN ('outstanding', 'partially_collected')
      AND commission_outstanding_kobo > 0
    ORDER BY created_at ASC, fifo_seq ASC
    FOR UPDATE
  LOOP
    EXIT WHEN v_available <= 0;

    v_idem_key := v_prefix || ':ob:' || v_ob.id::text;

    -- Idempotency check per (source trigger, obligation)
    IF EXISTS (
      SELECT 1 FROM public.commission_deduction_records
      WHERE idempotency_key = v_idem_key
    ) THEN
      CONTINUE;
    END IF;

    v_deduct := LEAST(v_available, v_ob.commission_outstanding_kobo);
    IF v_deduct <= 0 THEN
      CONTINUE;
    END IF;

    v_new_paid := v_ob.commission_paid_kobo + v_deduct;
    v_new_out := v_ob.commission_outstanding_kobo - v_deduct;
    v_new_status := CASE WHEN v_new_out = 0 THEN 'collected' ELSE 'partially_collected' END;

    -- 1. Debit pro_available_liability (never drives balance < 0)
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, booking_id,
      wallet_id, obligation_id, user_id, professional_id,
      source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_ob.obligation_code, p_source_payment_tx_id, v_ob.booking_id,
      v_wallet.id, v_ob.id, v_wallet.user_id, p_professional_id,
      'commission_obligation', v_ob.id,
      'pro_available_liability', 'booking_commission', v_entry_type, 'debit',
      v_deduct, 'NGN', 'posted', v_source_event,
      'Automatic commission deduction (' || v_ob.obligation_code || ') from ' || replace(p_source_type, '_', ' '),
      v_idem_key || ':avail_debit', p_actor_user_id,
      jsonb_build_object(
        'source_type', p_source_type,
        'source_booking_id', p_source_booking_id,
        'remaining_after_kobo', v_new_out
      )
    ) RETURNING id INTO v_wallet_ledger_id;

    -- 2. Debit pro_commission_obligation (reduces unpaid commission liability)
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, booking_id,
      wallet_id, obligation_id, user_id, professional_id,
      source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, related_entry_id, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_ob.obligation_code, p_source_payment_tx_id, v_ob.booking_id,
      v_wallet.id, v_ob.id, v_wallet.user_id, p_professional_id,
      'commission_obligation', v_ob.id,
      'pro_commission_obligation', 'booking_commission', v_entry_type, 'debit',
      v_deduct, 'NGN', 'posted', v_source_event,
      'Reduced outstanding commission obligation ' || v_ob.obligation_code,
      v_wallet_ledger_id, v_idem_key || ':ob_debit', p_actor_user_id,
      jsonb_build_object('source_type', p_source_type, 'remaining_after_kobo', v_new_out)
    );

    -- 3. Credit platform_commission_revenue (NOW & ONLY NOW recognised as collected platform revenue!)
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, booking_id,
      wallet_id, obligation_id, user_id, professional_id,
      source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, related_entry_id, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_ob.obligation_code, p_source_payment_tx_id, v_ob.booking_id,
      v_wallet.id, v_ob.id, v_wallet.user_id, p_professional_id,
      'commission_obligation', v_ob.id,
      'platform_commission_revenue', 'booking_commission', 'commission_earned', 'credit',
      v_deduct, 'NGN', 'posted', v_source_event,
      'Collected direct-booking commission revenue (' || v_ob.obligation_code || ')',
      v_wallet_ledger_id, v_idem_key || ':platform_rev', p_actor_user_id,
      jsonb_build_object('source_type', p_source_type, 'payment_mode', 'direct_payment')
    );

    -- 4. Record immutable deduction history
    INSERT INTO public.commission_deduction_records (
      deduction_code, obligation_id, booking_id, professional_id, wallet_id,
      source_type, source_payment_transaction_id, source_booking_id,
      ledger_entry_id, amount_kobo, remaining_obligation_after_kobo,
      idempotency_key, notes, actor_user_id
    ) VALUES (
      public.generate_financial_entry_code('EL-DED'),
      v_ob.id, v_ob.booking_id, p_professional_id, v_wallet.id,
      p_source_type, p_source_payment_tx_id, p_source_booking_id,
      v_wallet_ledger_id, v_deduct, v_new_out,
      v_idem_key,
      'Recovered via ' || replace(p_source_type, '_', ' '),
      p_actor_user_id
    );

    -- 5. Update obligation & linked booking status
    UPDATE public.professional_commission_obligations
    SET
      commission_paid_kobo = v_new_paid,
      commission_outstanding_kobo = v_new_out,
      status = v_new_status,
      settled_at = CASE WHEN v_new_out = 0 THEN now() ELSE settled_at END,
      updated_at = now()
    WHERE id = v_ob.id;

    UPDATE public.bookings
    SET
      commission_collection_status = v_new_status,
      updated_at = now()
    WHERE id = v_ob.booking_id;

    v_available := v_available - v_deduct;
    v_total_recovered := v_total_recovered + v_deduct;
    v_count := v_count + 1;

    v_details := v_details || jsonb_build_array(
      jsonb_build_object(
        'obligation_id', v_ob.id,
        'obligation_code', v_ob.obligation_code,
        'booking_id', v_ob.booking_id,
        'deducted_kobo', v_deduct,
        'remaining_kobo', v_new_out,
        'status', v_new_status
      )
    );
  END LOOP;

  IF v_total_recovered > 0 THEN
    UPDATE public.professional_wallets
    SET
      available_balance_kobo = available_balance_kobo - v_total_recovered,
      outstanding_commission_kobo = GREATEST(0, outstanding_commission_kobo - v_total_recovered),
      total_commission_deducted_kobo = total_commission_deducted_kobo + v_total_recovered,
      total_commission_kobo = total_commission_kobo + v_total_recovered,
      updated_at = now()
    WHERE id = v_wallet.id
    RETURNING * INTO v_wallet;

    INSERT INTO public.audit_logs (
      actor_user_id, action, entity_type, entity_id, new_values
    ) VALUES (
      p_actor_user_id, 'finance.commission_recovered', 'professional_wallet', v_wallet.id::text,
      jsonb_build_object(
        'source_type', p_source_type,
        'recovered_kobo', v_total_recovered,
        'obligations_updated', v_count,
        'remaining_available_kobo', v_wallet.available_balance_kobo,
        'remaining_outstanding_kobo', v_wallet.outstanding_commission_kobo
      )
    );
  END IF;

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'recovered_kobo', v_total_recovered,
    'obligations_updated', v_count,
    'remaining_available_kobo', v_wallet.available_balance_kobo,
    'remaining_outstanding_kobo', v_wallet.outstanding_commission_kobo,
    'deductions', v_details
  );
END;
$$;

-- 3b. Direct Payment Settlement & Commission Obligation Creation
-- Triggered once BOTH Customer and Professional confirm direct payment
-- (or authorised admin arbitration override). Never records direct payment as
-- EasyLife payment revenue, and never counts unpaid commission as collected revenue.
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
  v_existing public.professional_commission_obligations%ROWTYPE;
  v_comm RECORD;
  v_gross BIGINT;
  v_method TEXT;
  v_stream_enabled BOOLEAN := true;
  v_comm_due BIGINT := 0;
  v_ob_code TEXT;
  v_ob_id UUID;
  v_idem_base TEXT;
  v_open_disputes INTEGER := 0;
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
    RAISE EXCEPTION 'Booking % is not configured for direct_payment (mode=%).', v_booking.reference_code, v_booking.payment_mode;
  END IF;

  -- Idempotency: return immediately if obligation already exists for this booking
  SELECT * INTO v_existing
  FROM public.professional_commission_obligations
  WHERE booking_id = v_booking.id;

  IF v_existing.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'obligation_id', v_existing.id,
      'obligation_code', v_existing.obligation_code,
      'commission_due_kobo', v_existing.commission_due_kobo,
      'commission_paid_kobo', v_existing.commission_paid_kobo,
      'commission_outstanding_kobo', v_existing.commission_outstanding_kobo,
      'status', v_existing.status
    );
  END IF;

  -- Enforce dual confirmation unless admin arbitration override is explicitly passed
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

  -- Active dispute blocks automated settlement unless admin override
  IF NOT p_override_dual_confirm THEN
    SELECT COUNT(*) INTO v_open_disputes
    FROM public.disputes d
    WHERE d.booking_id = v_booking.id
      AND d.status IN ('open', 'under_review', 'awaiting_information');

    IF v_open_disputes > 0 THEN
      RETURN jsonb_build_object(
        'ok', false,
        'settled', false,
        'reason', 'active_dispute_blocks_settlement'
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

  -- Check Super Admin Booking Commission revenue stream control
  SELECT public.is_revenue_stream_enabled('booking_commission') INTO v_stream_enabled;

  -- Calculate applicable commission via ONE central commission engine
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

  -- Update booking & wallet direct GMV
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

  -- 2. Create Commission Obligation & attempt immediate automatic deduction from available wallet balance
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
    -- Post unpaid commission obligation leg (NEVER counted as collected revenue!)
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

    -- Immediately recover from available wallet balance if sufficient (partial or full, never negative!)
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

-- 3c. Online Paystack Split Booking Payment Recorder (Non-Escrow, Zero Double-Deduction)
-- Used when Paystack payment splitting (subaccount + transaction_charge) settles
-- the professional's net earnings directly to their bank subaccount and settles
-- EasyLife's commission directly to EasyLife's Paystack balance.
CREATE OR REPLACE FUNCTION public.finance_record_online_split_booking_payment(
  p_payment_transaction_id UUID,
  p_subaccount_code TEXT,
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
  v_prev_trusted TEXT;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may record online split payments.';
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

  v_idem_base := 'booking_pay_split:' || v_tx.id::text;

  SELECT id INTO v_existing_id
  FROM public.financial_ledger_entries
  WHERE idempotency_key = v_idem_base || ':gmv'
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'payment_transaction_id', v_tx.id,
      'booking_id', v_tx.booking_id,
      'split_applied', true
    );
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = v_tx.booking_id
  FOR UPDATE;

  IF v_booking.id IS NULL OR v_booking.professional_id IS NULL THEN
    RAISE EXCEPTION 'Booking or assigned professional missing for payment %.', v_tx.reference;
  END IF;

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  v_wallet := public.ensure_professional_wallet(v_booking.professional_id);
  SELECT * INTO v_wallet FROM public.professional_wallets WHERE id = v_wallet.id FOR UPDATE;

  -- Resolve commission via ONE central engine (use pre-frozen split amount if already set on tx)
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
    split_applied = true,
    paystack_subaccount_code = NULLIF(trim(COALESCE(p_subaccount_code, '')), ''),
    split_platform_commission_kobo = v_comm.commission_kobo,
    split_pro_settlement_kobo = v_comm.professional_net_kobo,
    gateway_fee_kobo = GREATEST(gateway_fee_kobo, v_fee_kobo),
    net_settled_kobo = GREATEST(0, v_comm.commission_kobo - GREATEST(gateway_fee_kobo, v_fee_kobo)),
    updated_at = now()
  WHERE id = v_tx.id;

  UPDATE public.bookings
  SET
    payment_mode = 'online_paystack',
    payment_status = 'paid',
    online_split_applied = true,
    paystack_subaccount_code = NULLIF(trim(COALESCE(p_subaccount_code, '')), ''),
    commission_setting_id = v_comm.commission_setting_id,
    commission_bps_applied = v_comm.commission_bps,
    commission_flat_fee_kobo_applied = v_comm.flat_fee_kobo,
    platform_commission_kobo = v_comm.commission_kobo,
    professional_net_earnings_kobo = v_comm.professional_net_kobo,
    commission_collection_status = 'paystack_split',
    earnings_status = 'available',
    earnings_released_at = COALESCE(earnings_released_at, now()),
    updated_at = now()
  WHERE id = v_booking.id;

  -- 1. Online Booking GMV (memo — never summed into EasyLife revenue)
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
    v_tx.amount_kobo, 'NGN', 'posted', 'booking.online_split.verified',
    'Online Paystack split GMV recorded for booking ' || v_booking.reference_code,
    v_idem_base || ':gmv', p_actor_user_id,
    jsonb_build_object('split_applied', true, 'subaccount', p_subaccount_code)
  );

  -- 2. EasyLife Cash Clearing & Commission Revenue (ONLY the split commission share!)
  IF v_comm.commission_kobo > 0 THEN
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
      v_comm.commission_kobo, 'NGN', 'posted', 'booking.online_split.verified',
      'EasyLife split commission cash received for ' || v_booking.reference_code,
      v_idem_base || ':cash', p_actor_user_id,
      jsonb_build_object('split_applied', true, 'gross_kobo', v_tx.amount_kobo)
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
      'platform_commission_revenue', 'booking_commission', 'commission_earned', 'credit',
      v_comm.commission_kobo, 'NGN', 'posted', 'booking.online_split.verified',
      'EasyLife commission collected via Paystack split on ' || v_booking.reference_code,
      v_idem_base || ':commission', p_actor_user_id,
      jsonb_build_object(
        'split_applied', true,
        'subaccount', p_subaccount_code,
        'commission_bps', v_comm.commission_bps,
        'gross_amount_kobo', v_tx.amount_kobo
      )
    );
  END IF;

  -- 3. Professional earnings settled directly via Paystack subaccount (NOT EasyLife revenue, NOT wallet escrow)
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
      'pro_split_settled', 'booking_commission', 'online_split_pro_settled', 'credit',
      v_comm.professional_net_kobo, 'NGN', 'posted', 'booking.online_split.verified',
      'Professional net earnings settled via Paystack split for ' || v_booking.reference_code,
      v_idem_base || ':pro_split', p_actor_user_id,
      jsonb_build_object(
        'subaccount', p_subaccount_code,
        'gross_amount_kobo', v_tx.amount_kobo,
        'commission_kobo', v_comm.commission_kobo
      )
    );
  END IF;

  -- 4. Gateway processing fee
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
      v_fee_kobo, 'NGN', 'posted', 'booking.online_split.verified',
      'Paystack processing fee for split payment ' || v_tx.reference,
      v_idem_base || ':gateway_fee', p_actor_user_id
    );
  END IF;

  -- Update wallet historical totals (does NOT add to available_balance_kobo because Paystack paid pro directly!)
  UPDATE public.professional_wallets
  SET
    total_earned_kobo = total_earned_kobo + v_comm.professional_net_kobo,
    total_online_earned_kobo = total_online_earned_kobo + v_comm.professional_net_kobo,
    total_split_settled_kobo = total_split_settled_kobo + v_comm.professional_net_kobo,
    total_commission_kobo = total_commission_kobo + v_comm.commission_kobo,
    updated_at = now()
  WHERE id = v_wallet.id;

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values
  ) VALUES (
    p_actor_user_id, 'finance.online_split_booking_recorded', 'payment_transaction', v_tx.id::text,
    jsonb_build_object(
      'reference', v_tx.reference,
      'booking_id', v_booking.id,
      'subaccount', p_subaccount_code,
      'gross_kobo', v_tx.amount_kobo,
      'commission_kobo', v_comm.commission_kobo,
      'pro_split_kobo', v_comm.professional_net_kobo,
      'gateway_fee_kobo', v_fee_kobo
    )
  );

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'split_applied', true,
    'payment_transaction_id', v_tx.id,
    'booking_id', v_booking.id,
    'gross_amount_kobo', v_tx.amount_kobo,
    'commission_kobo', v_comm.commission_kobo,
    'professional_net_kobo', v_comm.professional_net_kobo
  );
END;
$$;

-- 3d. Professional Wallet Top-Up Crediting + Automatic FIFO Commission Recovery
-- Wallet top-ups are NEVER counted as platform revenue; only the recovered
-- commission portion transfers from pro_available_liability -> platform_commission_revenue!
CREATE OR REPLACE FUNCTION public.finance_credit_wallet_top_up(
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
  v_wallet public.professional_wallets%ROWTYPE;
  v_pro_id UUID;
  v_idem_base TEXT;
  v_existing_id UUID;
  v_fee_kobo BIGINT := GREATEST(0, COALESCE(p_gateway_fee_kobo, 0));
  v_recovery JSONB := '{}'::jsonb;
  v_prev_trusted TEXT;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may credit wallet top-ups.';
  END IF;

  SELECT * INTO v_tx
  FROM public.payment_transactions
  WHERE id = p_payment_transaction_id
  FOR UPDATE;

  IF v_tx.id IS NULL THEN
    RAISE EXCEPTION 'Payment transaction % not found.', p_payment_transaction_id;
  END IF;

  IF v_tx.status <> 'successful' THEN
    RAISE EXCEPTION 'Top-up payment % is not successful (status=%).', v_tx.reference, v_tx.status;
  END IF;

  v_idem_base := 'wallet_top_up:' || v_tx.id::text;

  SELECT id INTO v_existing_id
  FROM public.financial_ledger_entries
  WHERE idempotency_key = v_idem_base || ':avail_credit'
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'payment_transaction_id', v_tx.id,
      'amount_kobo', v_tx.amount_kobo
    );
  END IF;

  v_pro_id := v_tx.professional_id;
  IF v_pro_id IS NULL THEN
    SELECT id INTO v_pro_id
    FROM public.professional_profiles
    WHERE user_id = v_tx.user_id AND deleted_at IS NULL
    LIMIT 1;
  END IF;

  IF v_pro_id IS NULL THEN
    RAISE EXCEPTION 'No active professional profile found for wallet top-up user %.', v_tx.user_id;
  END IF;

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  v_wallet := public.ensure_professional_wallet(v_pro_id);
  SELECT * INTO v_wallet FROM public.professional_wallets WHERE id = v_wallet.id FOR UPDATE;

  UPDATE public.payment_transactions
  SET
    revenue_stream = 'wallet_top_up',
    payment_mode = 'wallet_top_up',
    source_entity_type = 'professional_wallet',
    source_entity_id = v_wallet.id,
    professional_id = v_pro_id,
    gateway_fee_kobo = GREATEST(gateway_fee_kobo, v_fee_kobo),
    net_settled_kobo = amount_kobo - GREATEST(gateway_fee_kobo, v_fee_kobo),
    updated_at = now()
  WHERE id = v_tx.id;

  -- 1. Cash clearing leg
  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, payment_transaction_id, payment_reference,
    wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_tx.reference, v_tx.id, v_tx.reference,
    v_wallet.id, v_wallet.user_id, v_pro_id, 'professional_wallet', v_wallet.id,
    'platform_cash_clearing', 'wallet_top_up', 'customer_payment', 'credit',
    v_tx.amount_kobo, 'NGN', 'posted', 'wallet.top_up.verified',
    'Professional wallet top-up received via Paystack (' || v_tx.reference || ')',
    v_idem_base || ':cash', p_actor_user_id
  );

  -- 2. Wallet top-up memo leg (strictly NOT platform revenue!)
  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, payment_transaction_id, payment_reference,
    wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_tx.reference, v_tx.id, v_tx.reference,
    v_wallet.id, v_wallet.user_id, v_pro_id, 'professional_wallet', v_wallet.id,
    'pro_wallet_top_up', 'wallet_top_up', 'wallet_top_up_credited', 'credit',
    v_tx.amount_kobo, 'NGN', 'posted', 'wallet.top_up.verified',
    'Wallet top-up funded (' || v_tx.reference || ')',
    v_idem_base || ':topup_memo', p_actor_user_id
  );

  -- 3. Credit pro_available_liability
  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, payment_transaction_id, payment_reference,
    wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_tx.reference, v_tx.id, v_tx.reference,
    v_wallet.id, v_wallet.user_id, v_pro_id, 'professional_wallet', v_wallet.id,
    'pro_available_liability', 'wallet_top_up', 'wallet_top_up_credited', 'credit',
    v_tx.amount_kobo, 'NGN', 'posted', 'wallet.top_up.verified',
    'Wallet top-up credited to available balance (' || v_tx.reference || ')',
    v_idem_base || ':avail_credit', p_actor_user_id
  );

  -- 4. Optional gateway fee
  IF v_fee_kobo > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_tx.reference, v_tx.id, v_tx.reference,
      v_wallet.id, v_wallet.user_id, v_pro_id, 'payment_transaction', v_tx.id,
      'platform_gateway_fee', 'wallet_top_up', 'gateway_fee', 'debit',
      v_fee_kobo, 'NGN', 'posted', 'wallet.top_up.verified',
      'Paystack processing fee for wallet top-up ' || v_tx.reference,
      v_idem_base || ':gateway_fee', p_actor_user_id
    );
  END IF;

  UPDATE public.professional_wallets
  SET
    available_balance_kobo = available_balance_kobo + v_tx.amount_kobo,
    total_top_ups_kobo = total_top_ups_kobo + v_tx.amount_kobo,
    updated_at = now()
  WHERE id = v_wallet.id;

  -- 5. Automatically recover outstanding direct-payment commissions in FIFO order
  v_recovery := public.finance_recover_outstanding_commissions(
    v_pro_id,
    'wallet_top_up',
    v_tx.id,
    NULL,
    p_actor_user_id,
    v_idem_base || ':fifo_rec'
  );

  SELECT * INTO v_wallet FROM public.professional_wallets WHERE id = v_wallet.id;

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values
  ) VALUES (
    p_actor_user_id, 'finance.wallet_top_up_credited', 'professional_wallet', v_wallet.id::text,
    jsonb_build_object(
      'reference', v_tx.reference,
      'top_up_amount_kobo', v_tx.amount_kobo,
      'recovered_commission_kobo', COALESCE((v_recovery->>'recovered_kobo')::bigint, 0),
      'available_balance_after_kobo', v_wallet.available_balance_kobo,
      'outstanding_commission_after_kobo', v_wallet.outstanding_commission_kobo
    )
  );

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'payment_transaction_id', v_tx.id,
    'wallet_id', v_wallet.id,
    'top_up_amount_kobo', v_tx.amount_kobo,
    'recovery', v_recovery,
    'available_balance_kobo', v_wallet.available_balance_kobo,
    'outstanding_commission_kobo', v_wallet.outstanding_commission_kobo
  );
END;
$$;

-- 3e. Admin Commission Obligation Waiver or Reversal (Dispute Handling)
CREATE OR REPLACE FUNCTION public.finance_waive_or_reverse_commission_obligation(
  p_obligation_id UUID,
  p_action TEXT,
  p_reason TEXT,
  p_actor_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_ob public.professional_commission_obligations%ROWTYPE;
  v_wallet public.professional_wallets%ROWTYPE;
  v_unpaid BIGINT;
  v_paid BIGINT;
  v_idem TEXT;
  v_prev_trusted TEXT;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only authorised financial administrators may waive or reverse commission obligations.';
  END IF;

  IF p_action NOT IN ('waived', 'reversed') THEN
    RAISE EXCEPTION 'Action must be waived or reversed.';
  END IF;

  SELECT * INTO v_ob
  FROM public.professional_commission_obligations
  WHERE id = p_obligation_id
  FOR UPDATE;

  IF v_ob.id IS NULL THEN
    RAISE EXCEPTION 'Commission obligation % not found.', p_obligation_id;
  END IF;

  IF v_ob.status IN ('waived', 'reversed') THEN
    RETURN jsonb_build_object('ok', true, 'idempotent', true, 'obligation_id', v_ob.id, 'status', v_ob.status);
  END IF;

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  SELECT * INTO v_wallet FROM public.professional_wallets WHERE id = v_ob.wallet_id FOR UPDATE;

  v_unpaid := v_ob.commission_outstanding_kobo;
  v_paid := v_ob.commission_paid_kobo;
  v_idem := 'ob_' || p_action || ':' || v_ob.id::text;

  -- Cancel remaining unpaid obligation leg
  IF v_unpaid > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, booking_id, wallet_id, obligation_id,
      user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_ob.obligation_code, v_ob.booking_id, v_wallet.id, v_ob.id,
      v_wallet.user_id, v_ob.professional_id, 'commission_obligation', v_ob.id,
      'pro_commission_obligation', 'booking_commission',
      CASE WHEN p_action = 'waived' THEN 'commission_obligation_waived' ELSE 'commission_obligation_reversed' END,
      'debit', v_unpaid, 'NGN', 'posted', 'commission.obligation.' || p_action,
      'Unpaid commission obligation ' || p_action || ': ' || COALESCE(NULLIF(trim(p_reason), ''), 'Admin decision'),
      v_idem || ':unpaid_cancel', p_actor_user_id
    );

    UPDATE public.professional_wallets
    SET
      outstanding_commission_kobo = GREATEST(0, outstanding_commission_kobo - v_unpaid),
      updated_at = now()
    WHERE id = v_wallet.id;
  END IF;

  -- On full reversal, also refund any already-deducted commission back to pro wallet & post platform reversal
  IF p_action = 'reversed' AND v_paid > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, booking_id, wallet_id, obligation_id,
      user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_ob.obligation_code, v_ob.booking_id, v_wallet.id, v_ob.id,
      v_wallet.user_id, v_ob.professional_id, 'commission_obligation', v_ob.id,
      'platform_commission_reversal', 'booking_commission', 'commission_reversed',
      'debit', v_paid, 'NGN', 'posted', 'commission.obligation.reversed',
      'Reversed previously collected direct-booking commission ' || v_ob.obligation_code,
      v_idem || ':rev_comm', p_actor_user_id
    );

    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, booking_id, wallet_id, obligation_id,
      user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_ob.obligation_code, v_ob.booking_id, v_wallet.id, v_ob.id,
      v_wallet.user_id, v_ob.professional_id, 'commission_obligation', v_ob.id,
      'pro_available_liability', 'booking_commission', 'commission_obligation_reversed',
      'credit', v_paid, 'NGN', 'posted', 'commission.obligation.reversed',
      'Commission deduction refunded to wallet on obligation reversal ' || v_ob.obligation_code,
      v_idem || ':wallet_refund', p_actor_user_id
    );

    UPDATE public.professional_wallets
    SET
      available_balance_kobo = available_balance_kobo + v_paid,
      total_commission_deducted_kobo = GREATEST(0, total_commission_deducted_kobo - v_paid),
      updated_at = now()
    WHERE id = v_wallet.id;
  END IF;

  UPDATE public.professional_commission_obligations
  SET
    commission_outstanding_kobo = 0,
    commission_paid_kobo = CASE WHEN p_action = 'reversed' THEN 0 ELSE commission_paid_kobo END,
    status = p_action,
    waived_or_reversed_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Admin action'),
    settled_at = now(),
    updated_at = now()
  WHERE id = v_ob.id;

  UPDATE public.bookings
  SET
    commission_collection_status = p_action,
    updated_at = now()
  WHERE id = v_ob.booking_id;

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values
  ) VALUES (
    p_actor_user_id, 'finance.commission_obligation_' || p_action, 'commission_obligation', v_ob.id::text,
    jsonb_build_object(
      'obligation_code', v_ob.obligation_code,
      'unpaid_cancelled_kobo', v_unpaid,
      'paid_refunded_kobo', CASE WHEN p_action = 'reversed' THEN v_paid ELSE 0 END,
      'reason', p_reason
    )
  );

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'obligation_id', v_ob.id,
    'status', p_action,
    'unpaid_cancelled_kobo', v_unpaid,
    'paid_refunded_kobo', CASE WHEN p_action = 'reversed' THEN v_paid ELSE 0 END
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. UPGRADE EXISTING RPCs TO INTEGRATE HYBRID RECOVERY & RECONCILIATION
-- ----------------------------------------------------------------------------

-- 4a. Upgrade finance_release_booking_earnings:
--     1) Mark online booking commission_collection_status = 'collected' (never double-deducted!)
--     2) Increment wallet.total_online_earned_kobo
--     3) Automatically trigger FIFO recovery for any PRIOR direct-payment commission obligations!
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
  v_open_disputes INTEGER := 0;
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

  -- If direct payment or already split-settled via Paystack, do not re-run online wallet release
  IF v_booking.payment_mode = 'direct_payment' OR v_booking.online_split_applied THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'released', true,
      'booking_id', v_booking.id,
      'reason', CASE WHEN v_booking.online_split_applied THEN 'already_settled_via_paystack_split' ELSE 'direct_payment_settled_separately' END
    );
  END IF;

  IF v_booking.status <> 'completed' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'released', false,
      'reason', 'booking_not_completed',
      'booking_status', v_booking.status
    );
  END IF;

  IF v_booking.professional_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'released', false, 'reason', 'no_professional_assigned');
  END IF;

  SELECT COUNT(*) INTO v_open_disputes
  FROM public.disputes d
  WHERE d.booking_id = v_booking.id
    AND d.status IN ('open', 'under_review', 'awaiting_information');

  IF v_open_disputes > 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'released', false,
      'reason', 'active_dispute_blocks_release'
    );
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

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  IF v_booking.earnings_status = 'none' OR v_booking.professional_net_earnings_kobo IS NULL THEN
    PERFORM public.finance_record_booking_payment_pending(v_tx.id, v_tx.gateway_fee_kobo, p_actor_user_id);
    SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  END IF;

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
      'Release pending online earnings for completed booking ' || v_booking.reference_code,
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
      'Available online earnings credited for completed booking ' || v_booking.reference_code,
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

  -- Automatic FIFO recovery of any PRIOR direct-payment outstanding commission obligations!
  -- (Never re-deducts this online booking's own commission because no obligation exists for it!)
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

-- 4b. Upgrade finance_reserve_wallet_withdrawal: settle any outstanding obligations BEFORE withdrawal
CREATE OR REPLACE FUNCTION public.finance_reserve_wallet_withdrawal(
  p_professional_id UUID,
  p_amount_kobo BIGINT,
  p_fee_kobo BIGINT,
  p_bank_name TEXT,
  p_bank_code TEXT,
  p_account_name TEXT,
  p_account_number_masked TEXT,
  p_idempotency_key TEXT,
  p_notes TEXT DEFAULT NULL,
  p_bank_account_id UUID DEFAULT NULL,
  p_transfer_recipient_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_wallet public.professional_wallets%ROWTYPE;
  v_existing public.professional_withdrawals%ROWTYPE;
  v_withdrawal public.professional_withdrawals%ROWTYPE;
  v_ref TEXT;
  v_reserve_entry_id UUID;
  v_fee BIGINT := GREATEST(0, COALESCE(p_fee_kobo, 0));
  v_net_payout BIGINT;
  v_actor UUID := auth.uid();
  v_prev_trusted TEXT;
BEGIN
  IF p_amount_kobo IS NULL OR p_amount_kobo <= 0 THEN
    RAISE EXCEPTION 'Withdrawal amount must be greater than zero.';
  END IF;

  v_net_payout := p_amount_kobo - v_fee;
  IF v_net_payout <= 0 THEN
    RAISE EXCEPTION 'Net withdrawal amount after fees must be greater than zero.';
  END IF;

  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 6 THEN
    RAISE EXCEPTION 'A valid idempotency key is required for withdrawal reservation.';
  END IF;

  SELECT * INTO v_existing
  FROM public.professional_withdrawals
  WHERE idempotency_key = p_idempotency_key;

  IF v_existing.id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'withdrawal_id', v_existing.id,
      'reference_code', v_existing.reference_code,
      'status', v_existing.status
    );
  END IF;

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  v_wallet := public.ensure_professional_wallet(p_professional_id);

  IF NOT public.is_finance_backend_caller() AND v_actor IS DISTINCT FROM v_wallet.user_id THEN
    PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
    RAISE EXCEPTION 'Unauthorised withdrawal request for this professional wallet.';
  END IF;

  SELECT * INTO v_wallet
  FROM public.professional_wallets
  WHERE id = v_wallet.id
  FOR UPDATE;

  IF v_wallet.status <> 'active' THEN
    PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
    RAISE EXCEPTION 'Wallet is currently % and cannot initiate withdrawals.', v_wallet.status;
  END IF;

  -- Defense-in-depth: settle any outstanding commission obligations before permitting withdrawal
  IF v_wallet.outstanding_commission_kobo > 0 AND v_wallet.available_balance_kobo > 0 THEN
    PERFORM public.finance_recover_outstanding_commissions(
      p_professional_id,
      'wallet_available_balance',
      NULL,
      NULL,
      COALESCE(v_actor, v_wallet.user_id),
      'pre_wdr_rec:' || p_idempotency_key
    );
    SELECT * INTO v_wallet FROM public.professional_wallets WHERE id = v_wallet.id FOR UPDATE;
  END IF;

  IF v_wallet.outstanding_commission_kobo > 0 THEN
    PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
    RAISE EXCEPTION 'Please settle your outstanding commission balance of % kobo before requesting a withdrawal.',
      v_wallet.outstanding_commission_kobo;
  END IF;

  IF v_wallet.available_balance_kobo < p_amount_kobo THEN
    PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
    RAISE EXCEPTION 'Insufficient available wallet balance. Available: %, Requested: %.',
      v_wallet.available_balance_kobo, p_amount_kobo;
  END IF;

  v_ref := public.generate_financial_entry_code('EL-WDR');

  INSERT INTO public.professional_withdrawals (
    reference_code, professional_id, user_id, wallet_id,
    amount_kobo, fee_kobo, net_payout_kobo, currency_code,
    bank_name, bank_code, account_name, account_number_masked,
    account_number_last4, bank_account_id, transfer_recipient_code,
    status, notes, idempotency_key
  ) VALUES (
    v_ref, v_wallet.professional_id, v_wallet.user_id, v_wallet.id,
    p_amount_kobo, v_fee, v_net_payout, 'NGN',
    trim(p_bank_name), NULLIF(trim(COALESCE(p_bank_code, '')), ''),
    trim(p_account_name), trim(p_account_number_masked),
    right(regexp_replace(p_account_number_masked, '[^0-9]', '', 'g'), 4),
    p_bank_account_id, p_transfer_recipient_code,
    'pending', NULLIF(trim(COALESCE(p_notes, '')), ''), p_idempotency_key
  ) RETURNING * INTO v_withdrawal;

  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, wallet_id, withdrawal_id,
    user_id, professional_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id, metadata
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_ref, v_wallet.id, v_withdrawal.id,
    v_wallet.user_id, v_wallet.professional_id, 'withdrawal', v_withdrawal.id,
    'pro_available_liability', 'payout', 'withdrawal_reserved', 'debit',
    p_amount_kobo, 'NGN', 'posted', 'withdrawal.requested',
    'Funds reserved from available wallet balance for withdrawal ' || v_ref,
    'wdr_reserve:' || v_withdrawal.id::text || ':avail_debit',
    COALESCE(v_actor, v_wallet.user_id),
    jsonb_build_object('bank_name', p_bank_name, 'fee_kobo', v_fee, 'net_payout_kobo', v_net_payout)
  );

  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, wallet_id, withdrawal_id,
    user_id, professional_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id, metadata
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_ref, v_wallet.id, v_withdrawal.id,
    v_wallet.user_id, v_wallet.professional_id, 'withdrawal', v_withdrawal.id,
    'pro_withdrawal_reserve', 'payout', 'withdrawal_reserved', 'credit',
    p_amount_kobo, 'NGN', 'posted', 'withdrawal.requested',
    'Withdrawal reserve held for ' || v_ref,
    'wdr_reserve:' || v_withdrawal.id::text || ':reserve_credit',
    COALESCE(v_actor, v_wallet.user_id),
    jsonb_build_object('bank_name', p_bank_name, 'fee_kobo', v_fee, 'net_payout_kobo', v_net_payout)
  ) RETURNING id INTO v_reserve_entry_id;

  UPDATE public.professional_withdrawals
  SET ledger_reserve_entry_id = v_reserve_entry_id, updated_at = now()
  WHERE id = v_withdrawal.id;

  UPDATE public.professional_wallets
  SET
    available_balance_kobo = available_balance_kobo - p_amount_kobo,
    reserved_withdrawal_kobo = reserved_withdrawal_kobo + p_amount_kobo,
    updated_at = now()
  WHERE id = v_wallet.id;

  INSERT INTO public.financial_transaction_status_history (
    entity_type, entity_id, reference, from_status, to_status, actor_user_id, source, reason
  ) VALUES (
    'withdrawal', v_withdrawal.id, v_ref, NULL, 'pending',
    COALESCE(v_actor, v_wallet.user_id), 'wallet_rpc', 'Withdrawal funds reserved atomically'
  );

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values
  ) VALUES (
    COALESCE(v_actor, v_wallet.user_id), 'finance.withdrawal_reserved', 'professional_withdrawal', v_withdrawal.id::text,
    jsonb_build_object(
      'reference_code', v_ref,
      'wallet_id', v_wallet.id,
      'amount_kobo', p_amount_kobo,
      'fee_kobo', v_fee,
      'net_payout_kobo', v_net_payout
    )
  );

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'withdrawal_id', v_withdrawal.id,
    'reference_code', v_ref,
    'status', 'pending',
    'amount_kobo', p_amount_kobo,
    'fee_kobo', v_fee,
    'net_payout_kobo', v_net_payout
  );
END;
$$;

-- 4c. Upgrade finance_reconcile_wallet: reconcile ALL 5 buckets including outstanding_commission!
CREATE OR REPLACE FUNCTION public.finance_reconcile_wallet(
  p_professional_id UUID,
  p_actor_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_wallet public.professional_wallets%ROWTYPE;
  v_ledger_pending BIGINT := 0;
  v_ledger_available BIGINT := 0;
  v_ledger_reserved BIGINT := 0;
  v_ledger_disbursed BIGINT := 0;
  v_ledger_outstanding_comm BIGINT := 0;
  v_total_discrepancy BIGINT := 0;
  v_status TEXT := 'matched';
  v_rec_id UUID;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may reconcile wallets.';
  END IF;

  SELECT * INTO v_wallet
  FROM public.professional_wallets
  WHERE professional_id = p_professional_id
  FOR UPDATE;

  IF v_wallet.id IS NULL THEN
    RAISE EXCEPTION 'Wallet not found for professional %.', p_professional_id;
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_pending_liability' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_available_liability' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_withdrawal_reserve' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_payout_disbursed' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_commission_obligation' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0)
  INTO v_ledger_pending, v_ledger_available, v_ledger_reserved, v_ledger_disbursed, v_ledger_outstanding_comm
  FROM public.financial_ledger_entries
  WHERE wallet_id = v_wallet.id
    AND status = 'posted';

  v_total_discrepancy :=
    ABS(v_wallet.pending_balance_kobo - v_ledger_pending) +
    ABS(v_wallet.available_balance_kobo - v_ledger_available) +
    ABS(v_wallet.reserved_withdrawal_kobo - v_ledger_reserved) +
    ABS(v_wallet.total_withdrawn_kobo - v_ledger_disbursed) +
    ABS(v_wallet.outstanding_commission_kobo - v_ledger_outstanding_comm);

  IF v_total_discrepancy > 0 THEN
    v_status := 'discrepancy';
  END IF;

  UPDATE public.professional_wallets
  SET
    last_reconciled_at = now(),
    reconciliation_discrepancy_kobo = v_total_discrepancy,
    updated_at = now()
  WHERE id = v_wallet.id;

  INSERT INTO public.financial_reconciliation_records (
    reconciliation_type, scope_entity_id, reference,
    expected_amount_kobo, actual_amount_kobo, discrepancy_kobo,
    status, details, performed_by
  ) VALUES (
    'wallet_ledger', v_wallet.id, 'WALLET-' || v_wallet.id::text,
    v_ledger_pending + v_ledger_available + v_ledger_reserved,
    v_wallet.pending_balance_kobo + v_wallet.available_balance_kobo + v_wallet.reserved_withdrawal_kobo,
    v_total_discrepancy,
    v_status,
    jsonb_build_object(
      'wallet_pending_kobo', v_wallet.pending_balance_kobo,
      'ledger_pending_kobo', v_ledger_pending,
      'wallet_available_kobo', v_wallet.available_balance_kobo,
      'ledger_available_kobo', v_ledger_available,
      'wallet_reserved_kobo', v_wallet.reserved_withdrawal_kobo,
      'ledger_reserved_kobo', v_ledger_reserved,
      'wallet_withdrawn_kobo', v_wallet.total_withdrawn_kobo,
      'ledger_disbursed_kobo', v_ledger_disbursed,
      'wallet_outstanding_commission_kobo', v_wallet.outstanding_commission_kobo,
      'ledger_outstanding_commission_kobo', v_ledger_outstanding_comm
    ),
    p_actor_user_id
  ) RETURNING id INTO v_rec_id;

  RETURN jsonb_build_object(
    'ok', true,
    'reconciliation_id', v_rec_id,
    'wallet_id', v_wallet.id,
    'status', v_status,
    'discrepancy_kobo', v_total_discrepancy,
    'ledger', jsonb_build_object(
      'pending_kobo', v_ledger_pending,
      'available_kobo', v_ledger_available,
      'reserved_kobo', v_ledger_reserved,
      'disbursed_kobo', v_ledger_disbursed,
      'outstanding_commission_kobo', v_ledger_outstanding_comm
    ),
    'wallet', jsonb_build_object(
      'pending_kobo', v_wallet.pending_balance_kobo,
      'available_kobo', v_wallet.available_balance_kobo,
      'reserved_kobo', v_wallet.reserved_withdrawal_kobo,
      'withdrawn_kobo', v_wallet.total_withdrawn_kobo,
      'outstanding_commission_kobo', v_wallet.outstanding_commission_kobo
    )
  );
END;
$$;

-- 4d. Upgrade get_platform_financial_summary:
--     Separates Online GMV, Direct GMV, Collected Commissions (revenue),
--     Outstanding Commission Obligations (NOT revenue), Wallet Top-Ups (NOT revenue),
--     and Paystack Split Pro Settlements (NOT revenue).
CREATE OR REPLACE FUNCTION public.get_platform_financial_summary(
  p_start_at TIMESTAMPTZ DEFAULT NULL,
  p_end_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_cash_collected BIGINT := 0;
  v_online_booking_gmv BIGINT := 0;
  v_direct_booking_gmv BIGINT := 0;
  v_booking_comm BIGINT := 0;
  v_outstanding_comm BIGINT := 0;
  v_wallet_top_ups BIGINT := 0;
  v_pro_split_settled BIGINT := 0;
  v_sub_rev BIGINT := 0;
  v_ver_rev BIGINT := 0;
  v_ad_rev BIGINT := 0;
  v_job_rev BIGINT := 0;
  v_tools_rev BIGINT := 0;
  v_gross_rev BIGINT := 0;
  v_refunds_contra BIGINT := 0;
  v_comm_reversals BIGINT := 0;
  v_net_rev BIGINT := 0;
  v_gateway_fees BIGINT := 0;
  v_operating_expenses BIGINT := 0;
  v_pro_pending BIGINT := 0;
  v_pro_available BIGINT := 0;
  v_pro_reserved BIGINT := 0;
  v_pro_disbursed BIGINT := 0;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Unauthorised access to platform financial summary.';
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_cash_clearing' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_booking_gmv' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_direct_booking_gmv' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_commission_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_commission_obligation' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_wallet_top_up' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_split_settled' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_subscription_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_verification_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_advertising_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_job_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_tools_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_refund_contra' THEN amount_kobo ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_commission_reversal' THEN amount_kobo ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_gateway_fee' THEN amount_kobo ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_operating_expense' THEN amount_kobo ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_pending_liability' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_available_liability' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_withdrawal_reserve' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_payout_disbursed' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0)
  INTO
    v_cash_collected, v_online_booking_gmv, v_direct_booking_gmv, v_booking_comm,
    v_outstanding_comm, v_wallet_top_ups, v_pro_split_settled,
    v_sub_rev, v_ver_rev, v_ad_rev, v_job_rev, v_tools_rev,
    v_refunds_contra, v_comm_reversals, v_gateway_fees, v_operating_expenses,
    v_pro_pending, v_pro_available, v_pro_reserved, v_pro_disbursed
  FROM public.financial_ledger_entries
  WHERE status = 'posted'
    AND (p_start_at IS NULL OR created_at >= p_start_at)
    AND (p_end_at IS NULL OR created_at <= p_end_at);

  -- Strict Accounting: ONLY collected commission + other platform revenues count toward Gross Platform Revenue!
  -- Direct booking GMV, Outstanding Commission Obligations, Wallet Top-Ups, and Split Pro Settlements are NEVER counted as revenue!
  v_gross_rev := v_booking_comm + v_sub_rev + v_ver_rev + v_ad_rev + v_job_rev + v_tools_rev;
  v_net_rev := v_gross_rev - v_refunds_contra - v_comm_reversals;

  RETURN jsonb_build_object(
    'currency_code', 'NGN',
    'cash_collected_kobo', v_cash_collected,
    'online_booking_gmv_kobo', v_online_booking_gmv,
    'direct_booking_gmv_kobo', v_direct_booking_gmv,
    'booking_gmv_kobo', v_online_booking_gmv + v_direct_booking_gmv,
    'booking_commission_revenue_kobo', v_booking_comm,
    'outstanding_commission_obligations_kobo', v_outstanding_comm,
    'wallet_top_ups_kobo', v_wallet_top_ups,
    'pro_split_settled_kobo', v_pro_split_settled,
    'subscription_revenue_kobo', v_sub_rev,
    'verification_revenue_kobo', v_ver_rev,
    'advertising_revenue_kobo', v_ad_rev,
    'job_posting_revenue_kobo', v_job_rev,
    'premium_tools_revenue_kobo', v_tools_rev,
    'gross_platform_revenue_kobo', v_gross_rev,
    'refunds_and_reversals_kobo', v_refunds_contra + v_comm_reversals,
    'net_platform_revenue_kobo', v_net_rev,
    'gateway_fees_kobo', v_gateway_fees,
    'operating_expenses_kobo', v_operating_expenses,
    'operating_profit_kobo', v_net_rev - v_gateway_fees - v_operating_expenses,
    'pro_pending_liability_kobo', v_pro_pending,
    'pro_available_liability_kobo', v_pro_available,
    'pro_withdrawal_reserve_kobo', v_pro_reserved,
    'total_pro_wallet_liability_kobo', v_pro_pending + v_pro_available + v_pro_reserved,
    'total_pro_payouts_disbursed_kobo', v_pro_disbursed
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) FOR COMMISSION OBLIGATIONS & DEDUCTION RECORDS
-- ----------------------------------------------------------------------------

ALTER TABLE public.professional_commission_obligations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pro_comm_obligations_select_own_or_admin ON public.professional_commission_obligations;
CREATE POLICY pro_comm_obligations_select_own_or_admin
  ON public.professional_commission_obligations
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.professional_wallets pw
      WHERE pw.id = professional_commission_obligations.wallet_id
        AND pw.user_id = auth.uid()
    )
    OR public.admin_has_permission('wallets_payouts', 'read')
    OR public.admin_has_permission('financial_reports', 'read')
    OR public.admin_has_permission('finance_transactions', 'read')
  );

ALTER TABLE public.commission_deduction_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS comm_deductions_select_own_or_admin ON public.commission_deduction_records;
CREATE POLICY comm_deductions_select_own_or_admin
  ON public.commission_deduction_records
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.professional_wallets pw
      WHERE pw.id = commission_deduction_records.wallet_id
        AND pw.user_id = auth.uid()
    )
    OR public.admin_has_permission('wallets_payouts', 'read')
    OR public.admin_has_permission('financial_reports', 'read')
    OR public.admin_has_permission('finance_transactions', 'read')
  );
