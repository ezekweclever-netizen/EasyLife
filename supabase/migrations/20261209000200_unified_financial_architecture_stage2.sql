-- ============================================================================
-- EasyLife Unified Financial Architecture — Stage 2 Migration
-- Shared Financial Database, Immutable Accounting Ledger, Central Commission
-- Engine, Professional Wallet Foundation, Atomic Financial RPCs & RLS Security
--
-- Backward-compatible, additive, and idempotent.
-- Preserves all existing tables, accounts, bookings, commission_settings,
-- payment_transactions, verification records, and audit_logs.
-- Corporate Contract Revenue Management is explicitly excluded.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EXTEND EXISTING TABLES (REUSE, DO NOT DUPLICATE)
-- ----------------------------------------------------------------------------

-- 1a. Extend commission_settings to support per-professional overrides & labels
ALTER TABLE public.commission_settings
  ADD COLUMN IF NOT EXISTS professional_id UUID REFERENCES public.professional_profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS rule_label TEXT,
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_commission_settings_pro_active
  ON public.commission_settings (professional_id, is_active)
  WHERE professional_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_commission_settings_scope_active
  ON public.commission_settings (is_active, professional_id, service_id, category_id, city);

-- Update one-active-per-scope unique index to include professional_id so per-professional
-- overrides do not collide with global (NULL, NULL, NULL) commission rules!
DROP INDEX IF EXISTS public.idx_commission_settings_one_active_per_scope;
CREATE UNIQUE INDEX idx_commission_settings_one_active_per_scope
  ON public.commission_settings (
    COALESCE(professional_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(category_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(service_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(city, '__GLOBAL__'::text)
  )
  WHERE is_active = true;

-- 1b. Extend bookings with payment status & frozen commission/earnings snapshots
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS commission_setting_id UUID REFERENCES public.commission_settings(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS commission_bps_applied INTEGER,
  ADD COLUMN IF NOT EXISTS commission_flat_fee_kobo_applied BIGINT,
  ADD COLUMN IF NOT EXISTS platform_commission_kobo BIGINT,
  ADD COLUMN IF NOT EXISTS professional_net_earnings_kobo BIGINT,
  ADD COLUMN IF NOT EXISTS earnings_status TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS earnings_released_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_payment_status_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_payment_status_check
      CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'partially_refunded', 'refunded', 'failed'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_commission_bps_applied_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_commission_bps_applied_check
      CHECK (commission_bps_applied IS NULL OR (commission_bps_applied >= 0 AND commission_bps_applied <= 5000));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_commission_flat_fee_kobo_applied_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_commission_flat_fee_kobo_applied_check
      CHECK (commission_flat_fee_kobo_applied IS NULL OR commission_flat_fee_kobo_applied >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_platform_commission_kobo_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_platform_commission_kobo_check
      CHECK (platform_commission_kobo IS NULL OR platform_commission_kobo >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_professional_net_earnings_kobo_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_professional_net_earnings_kobo_check
      CHECK (professional_net_earnings_kobo IS NULL OR professional_net_earnings_kobo >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_earnings_status_check'
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_earnings_status_check
      CHECK (earnings_status IN ('none', 'pending', 'available', 'reversed', 'refunded'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_bookings_payment_earnings_status
  ON public.bookings (payment_status, earnings_status, status);

-- 1c. Extend payment_transactions (the ONE central payment record table)
ALTER TABLE public.payment_transactions
  ADD COLUMN IF NOT EXISTS revenue_stream TEXT NOT NULL DEFAULT 'booking_commission',
  ADD COLUMN IF NOT EXISTS source_entity_type TEXT,
  ADD COLUMN IF NOT EXISTS source_entity_id UUID,
  ADD COLUMN IF NOT EXISTS professional_id UUID REFERENCES public.professional_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS gateway_fee_kobo BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_settled_kobo BIGINT,
  ADD COLUMN IF NOT EXISTS initiated_before_stream_disable BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reconciled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reconciliation_status TEXT NOT NULL DEFAULT 'unreconciled';

ALTER TABLE public.payment_transactions
  DROP CONSTRAINT IF EXISTS payment_transactions_status_check;

ALTER TABLE public.payment_transactions
  ADD CONSTRAINT payment_transactions_status_check
  CHECK (status IN ('pending', 'processing', 'successful', 'failed', 'refunded', 'partially_refunded', 'abandoned'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payment_transactions_revenue_stream_check'
  ) THEN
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
        'adjustment',
        'other'
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payment_transactions_gateway_fee_check'
  ) THEN
    ALTER TABLE public.payment_transactions
      ADD CONSTRAINT payment_transactions_gateway_fee_check
      CHECK (gateway_fee_kobo >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'payment_transactions_reconciliation_status_check'
  ) THEN
    ALTER TABLE public.payment_transactions
      ADD CONSTRAINT payment_transactions_reconciliation_status_check
      CHECK (reconciliation_status IN ('unreconciled', 'matched', 'mismatch', 'resolved'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_payment_transactions_stream_status
  ON public.payment_transactions (revenue_stream, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_booking
  ON public.payment_transactions (booking_id)
  WHERE booking_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_transactions_pro
  ON public.payment_transactions (professional_id)
  WHERE professional_id IS NOT NULL;

-- Backfill revenue_stream & source_entity metadata on existing paid verification rows
UPDATE public.payment_transactions
SET
  revenue_stream = 'verification_payment',
  source_entity_type = 'verification_application',
  source_entity_id = CASE
    WHEN (metadata->>'application_id') ~* '^[0-9a-f-]{36}$' THEN (metadata->>'application_id')::uuid
    ELSE source_entity_id
  END,
  net_settled_kobo = COALESCE(net_settled_kobo, amount_kobo - gateway_fee_kobo)
WHERE (metadata->>'payment_purpose' = 'paid_verification' OR reference LIKE 'EL-VER-%')
  AND revenue_stream <> 'verification_payment';

-- ----------------------------------------------------------------------------
-- 2. PROFESSIONAL WALLET FOUNDATION
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.professional_wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id UUID NOT NULL UNIQUE REFERENCES public.professional_profiles(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  pending_balance_kobo BIGINT NOT NULL DEFAULT 0 CHECK (pending_balance_kobo >= 0),
  available_balance_kobo BIGINT NOT NULL DEFAULT 0 CHECK (available_balance_kobo >= 0),
  reserved_withdrawal_kobo BIGINT NOT NULL DEFAULT 0 CHECK (reserved_withdrawal_kobo >= 0),
  total_earned_kobo BIGINT NOT NULL DEFAULT 0 CHECK (total_earned_kobo >= 0),
  total_commission_kobo BIGINT NOT NULL DEFAULT 0 CHECK (total_commission_kobo >= 0),
  total_withdrawn_kobo BIGINT NOT NULL DEFAULT 0 CHECK (total_withdrawn_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen', 'suspended')),
  frozen_reason TEXT,
  last_reconciled_at TIMESTAMPTZ,
  reconciliation_discrepancy_kobo BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_professional_wallets_user_id
  ON public.professional_wallets (user_id);

CREATE INDEX IF NOT EXISTS idx_professional_wallets_status
  ON public.professional_wallets (status);

-- Provision wallets for all existing active professional profiles
INSERT INTO public.professional_wallets (professional_id, user_id, currency_code)
SELECT pp.id, pp.user_id, 'NGN'
FROM public.professional_profiles pp
WHERE pp.deleted_at IS NULL
ON CONFLICT (professional_id) DO NOTHING;

-- Extend professional_withdrawals to link with wallet, atomic reservation & Paystack Transfers
ALTER TABLE public.professional_withdrawals
  ADD COLUMN IF NOT EXISTS wallet_id UUID REFERENCES public.professional_wallets(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS bank_code TEXT,
  ADD COLUMN IF NOT EXISTS account_number_last4 TEXT,
  ADD COLUMN IF NOT EXISTS bank_account_id UUID,
  ADD COLUMN IF NOT EXISTS transfer_recipient_code TEXT,
  ADD COLUMN IF NOT EXISTS paystack_transfer_code TEXT,
  ADD COLUMN IF NOT EXISTS paystack_transfer_id TEXT,
  ADD COLUMN IF NOT EXISTS fee_kobo BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_payout_kobo BIGINT,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS executed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS executed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT,
  ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

ALTER TABLE public.professional_withdrawals
  DROP CONSTRAINT IF EXISTS professional_withdrawals_status_check;

ALTER TABLE public.professional_withdrawals
  ADD CONSTRAINT professional_withdrawals_status_check
  CHECK (status IN ('pending', 'approved', 'processing', 'completed', 'failed', 'reversed', 'rejected', 'cancelled'));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'professional_withdrawals_fee_kobo_check'
  ) THEN
    ALTER TABLE public.professional_withdrawals
      ADD CONSTRAINT professional_withdrawals_fee_kobo_check
      CHECK (fee_kobo >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'professional_withdrawals_net_payout_check'
  ) THEN
    ALTER TABLE public.professional_withdrawals
      ADD CONSTRAINT professional_withdrawals_net_payout_check
      CHECK (net_payout_kobo IS NULL OR net_payout_kobo > 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'professional_withdrawals_idempotency_key_key'
  ) THEN
    ALTER TABLE public.professional_withdrawals
      ADD CONSTRAINT professional_withdrawals_idempotency_key_key
      UNIQUE (idempotency_key);
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. CENTRAL IMMUTABLE FINANCIAL LEDGER
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.financial_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_code TEXT NOT NULL UNIQUE,
  transaction_reference TEXT NOT NULL,
  payment_transaction_id UUID REFERENCES public.payment_transactions(id) ON DELETE RESTRICT,
  payment_reference TEXT,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE RESTRICT,
  wallet_id UUID REFERENCES public.professional_wallets(id) ON DELETE RESTRICT,
  withdrawal_id UUID REFERENCES public.professional_withdrawals(id) ON DELETE RESTRICT,
  user_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  professional_id UUID REFERENCES public.professional_profiles(id) ON DELETE RESTRICT,
  source_entity_type TEXT NOT NULL,
  source_entity_id UUID,
  account_bucket TEXT NOT NULL CHECK (account_bucket IN (
    'platform_cash_clearing',
    'platform_booking_gmv',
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
    'platform_adjustment'
  )),
  revenue_stream TEXT CHECK (revenue_stream IS NULL OR revenue_stream IN (
    'booking_commission',
    'professional_subscription',
    'business_subscription',
    'employer_subscription',
    'verification_payment',
    'advertising',
    'job_posting',
    'premium_tools',
    'operating_expense',
    'payout',
    'adjustment'
  )),
  entry_type TEXT NOT NULL CHECK (entry_type IN (
    'customer_payment',
    'booking_gmv_recorded',
    'commission_earned',
    'pro_earnings_pending',
    'pro_earnings_released',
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
  )),
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('pending', 'posted', 'reversed', 'voided')),
  source_event TEXT NOT NULL,
  description TEXT NOT NULL,
  related_entry_id UUID REFERENCES public.financial_ledger_entries(id) ON DELETE RESTRICT,
  reversal_reference TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ledger_tx_ref
  ON public.financial_ledger_entries (transaction_reference, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ledger_wallet_created
  ON public.financial_ledger_entries (wallet_id, created_at DESC)
  WHERE wallet_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ledger_pro_created
  ON public.financial_ledger_entries (professional_id, created_at DESC)
  WHERE professional_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ledger_booking
  ON public.financial_ledger_entries (booking_id)
  WHERE booking_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ledger_payment_tx
  ON public.financial_ledger_entries (payment_transaction_id)
  WHERE payment_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ledger_bucket_status_created
  ON public.financial_ledger_entries (account_bucket, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ledger_stream_created
  ON public.financial_ledger_entries (revenue_stream, created_at DESC)
  WHERE revenue_stream IS NOT NULL;

-- Immutability guard on financial_ledger_entries:
-- Never allow DELETE, and never allow mutating amounts, directions, buckets, accounts, or references.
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

    -- Allow only valid status transitions when triggered by trusted server RPC
    IF NEW.status <> OLD.status AND current_setting('easylife.trusted_finance_rpc', true) <> 'true' THEN
      RAISE EXCEPTION 'Ledger entry status can only be transitioned via authorised financial RPCs.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_financial_ledger_mutation ON public.financial_ledger_entries;
CREATE TRIGGER trg_prevent_financial_ledger_mutation
  BEFORE UPDATE OR DELETE ON public.financial_ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_financial_ledger_mutation();

-- Link withdrawal reserve entry FK now that ledger table exists
ALTER TABLE public.professional_withdrawals
  ADD COLUMN IF NOT EXISTS ledger_reserve_entry_id UUID REFERENCES public.financial_ledger_entries(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- 4. TRANSACTION STATUS HISTORY, UNIFIED REFUNDS, EXPENSES & RECONCILIATION
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.financial_transaction_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('payment_transaction', 'withdrawal', 'refund')),
  entity_id UUID NOT NULL,
  reference TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'system',
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_status_history_entity
  ON public.financial_transaction_status_history (entity_type, entity_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_fin_status_history_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  RAISE EXCEPTION 'Financial transaction status history is append-only and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_fin_status_history_mutation ON public.financial_transaction_status_history;
CREATE TRIGGER trg_prevent_fin_status_history_mutation
  BEFORE UPDATE OR DELETE ON public.financial_transaction_status_history
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_fin_status_history_mutation();

-- Unified Refunds table anchored on payment_transactions (superseding unused legacy payments FK)
CREATE TABLE IF NOT EXISTS public.financial_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE,
  payment_transaction_id UUID NOT NULL REFERENCES public.payment_transactions(id) ON DELETE RESTRICT,
  booking_id UUID REFERENCES public.bookings(id) ON DELETE SET NULL,
  dispute_id UUID REFERENCES public.disputes(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  commission_reversed_kobo BIGINT NOT NULL DEFAULT 0 CHECK (commission_reversed_kobo >= 0),
  pro_clawback_kobo BIGINT NOT NULL DEFAULT 0 CHECK (pro_clawback_kobo >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'processing', 'processed', 'failed', 'rejected')),
  paystack_refund_id TEXT,
  initiated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  processed_at TIMESTAMPTZ,
  idempotency_key TEXT NOT NULL UNIQUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_financial_refunds_payment
  ON public.financial_refunds (payment_transaction_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_refunds_status
  ON public.financial_refunds (status, created_at DESC);

-- Operating Expenses foundation table
CREATE TABLE IF NOT EXISTS public.financial_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'infrastructure',
    'marketing',
    'operations',
    'staff',
    'legal_compliance',
    'support',
    'gateway_fees',
    'office',
    'other'
  )),
  vendor_name TEXT,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid', 'rejected', 'voided')),
  receipt_url TEXT,
  notes TEXT,
  recorded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  ledger_entry_id UUID REFERENCES public.financial_ledger_entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_financial_expenses_date_status
  ON public.financial_expenses (expense_date DESC, status);

-- Reconciliation records table
CREATE TABLE IF NOT EXISTS public.financial_reconciliation_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_type TEXT NOT NULL CHECK (reconciliation_type IN (
    'wallet_ledger',
    'paystack_payment',
    'paystack_transfer',
    'platform_summary'
  )),
  scope_entity_id UUID,
  reference TEXT,
  expected_amount_kobo BIGINT NOT NULL DEFAULT 0,
  actual_amount_kobo BIGINT NOT NULL DEFAULT 0,
  discrepancy_kobo BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'matched' CHECK (status IN ('matched', 'discrepancy', 'resolved')),
  notes TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  performed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fin_reconciliation_type_created
  ON public.financial_reconciliation_records (reconciliation_type, status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. HELPER: TRUSTED FINANCE CALLER CHECK & ENTRY CODE GENERATOR
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_finance_backend_caller()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
BEGIN
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
    RETURN true;
  END IF;

  IF auth.uid() IS NULL AND SESSION_USER IN ('postgres', 'supabase_admin') THEN
    RETURN true;
  END IF;

  IF current_setting('easylife.trusted_finance_rpc', true) = 'true' THEN
    RETURN true;
  END IF;

  RETURN public.is_admin();
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_financial_entry_code(p_prefix TEXT DEFAULT 'EL-LED')
RETURNS TEXT
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  RETURN p_prefix || '-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' ||
         upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. CENTRAL COMMISSION CALCULATION ENGINE (SQL AUTHORITATIVE SOURCE)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.resolve_applicable_commission(
  p_gross_amount_kobo BIGINT,
  p_professional_id UUID DEFAULT NULL,
  p_service_id UUID DEFAULT NULL,
  p_category_id UUID DEFAULT NULL,
  p_city TEXT DEFAULT NULL
)
RETURNS TABLE (
  commission_setting_id UUID,
  commission_bps INTEGER,
  flat_fee_kobo BIGINT,
  commission_kobo BIGINT,
  professional_net_kobo BIGINT,
  rule_source TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_setting RECORD;
  v_bps INTEGER := NULL;
  v_flat BIGINT := 0;
  v_setting_id UUID := NULL;
  v_source TEXT := 'platform_default';
  v_platform_bps_json JSONB;
  v_calc_commission BIGINT := 0;
BEGIN
  IF p_gross_amount_kobo IS NULL OR p_gross_amount_kobo <= 0 THEN
    RAISE EXCEPTION 'Gross booking amount must be greater than zero kobo.';
  END IF;

  -- Priority 1: Active Professional-specific override
  IF p_professional_id IS NOT NULL THEN
    SELECT cs.id, cs.commission_bps, cs.flat_fee_kobo
    INTO v_setting
    FROM public.commission_settings cs
    WHERE cs.is_active = true
      AND cs.professional_id = p_professional_id
      AND (cs.effective_from IS NULL OR cs.effective_from <= now())
      AND (cs.effective_to IS NULL OR cs.effective_to > now())
    ORDER BY cs.effective_from DESC, cs.created_at DESC
    LIMIT 1;

    IF FOUND THEN
      v_setting_id := v_setting.id;
      v_bps := v_setting.commission_bps;
      v_flat := COALESCE(v_setting.flat_fee_kobo, 0);
      v_source := 'professional_override';
    END IF;
  END IF;

  -- Priority 2: Active Service-specific rule (city-matched first, then any city)
  IF v_bps IS NULL AND p_service_id IS NOT NULL THEN
    SELECT cs.id, cs.commission_bps, cs.flat_fee_kobo
    INTO v_setting
    FROM public.commission_settings cs
    WHERE cs.is_active = true
      AND cs.professional_id IS NULL
      AND cs.service_id = p_service_id
      AND (cs.city IS NULL OR (p_city IS NOT NULL AND lower(cs.city) = lower(p_city)))
      AND (cs.effective_from IS NULL OR cs.effective_from <= now())
      AND (cs.effective_to IS NULL OR cs.effective_to > now())
    ORDER BY (CASE WHEN cs.city IS NOT NULL THEN 0 ELSE 1 END), cs.effective_from DESC, cs.created_at DESC
    LIMIT 1;

    IF FOUND THEN
      v_setting_id := v_setting.id;
      v_bps := v_setting.commission_bps;
      v_flat := COALESCE(v_setting.flat_fee_kobo, 0);
      v_source := 'service_rule';
    END IF;
  END IF;

  -- Priority 3: Active Category-specific rule (city-matched first, then any city)
  IF v_bps IS NULL AND p_category_id IS NOT NULL THEN
    SELECT cs.id, cs.commission_bps, cs.flat_fee_kobo
    INTO v_setting
    FROM public.commission_settings cs
    WHERE cs.is_active = true
      AND cs.professional_id IS NULL
      AND cs.service_id IS NULL
      AND cs.category_id = p_category_id
      AND (cs.city IS NULL OR (p_city IS NOT NULL AND lower(cs.city) = lower(p_city)))
      AND (cs.effective_from IS NULL OR cs.effective_from <= now())
      AND (cs.effective_to IS NULL OR cs.effective_to > now())
    ORDER BY (CASE WHEN cs.city IS NOT NULL THEN 0 ELSE 1 END), cs.effective_from DESC, cs.created_at DESC
    LIMIT 1;

    IF FOUND THEN
      v_setting_id := v_setting.id;
      v_bps := v_setting.commission_bps;
      v_flat := COALESCE(v_setting.flat_fee_kobo, 0);
      v_source := 'category_rule';
    END IF;
  END IF;

  -- Priority 4: Active City-level rule
  IF v_bps IS NULL AND p_city IS NOT NULL AND length(trim(p_city)) > 0 THEN
    SELECT cs.id, cs.commission_bps, cs.flat_fee_kobo
    INTO v_setting
    FROM public.commission_settings cs
    WHERE cs.is_active = true
      AND cs.professional_id IS NULL
      AND cs.service_id IS NULL
      AND cs.category_id IS NULL
      AND lower(cs.city) = lower(p_city)
      AND (cs.effective_from IS NULL OR cs.effective_from <= now())
      AND (cs.effective_to IS NULL OR cs.effective_to > now())
    ORDER BY cs.effective_from DESC, cs.created_at DESC
    LIMIT 1;

    IF FOUND THEN
      v_setting_id := v_setting.id;
      v_bps := v_setting.commission_bps;
      v_flat := COALESCE(v_setting.flat_fee_kobo, 0);
      v_source := 'city_rule';
    END IF;
  END IF;

  -- Priority 5: Active Global commission_settings rule
  IF v_bps IS NULL THEN
    SELECT cs.id, cs.commission_bps, cs.flat_fee_kobo
    INTO v_setting
    FROM public.commission_settings cs
    WHERE cs.is_active = true
      AND cs.professional_id IS NULL
      AND cs.service_id IS NULL
      AND cs.category_id IS NULL
      AND cs.city IS NULL
      AND (cs.effective_from IS NULL OR cs.effective_from <= now())
      AND (cs.effective_to IS NULL OR cs.effective_to > now())
    ORDER BY cs.effective_from DESC, cs.created_at DESC
    LIMIT 1;

    IF FOUND THEN
      v_setting_id := v_setting.id;
      v_bps := v_setting.commission_bps;
      v_flat := COALESCE(v_setting.flat_fee_kobo, 0);
      v_source := 'global_commission_setting';
    END IF;
  END IF;

  -- Priority 6: Service / Category default_commission_bps fallback
  IF v_bps IS NULL AND p_service_id IS NOT NULL THEN
    SELECT s.default_commission_bps INTO v_bps
    FROM public.services s
    WHERE s.id = p_service_id AND s.default_commission_bps IS NOT NULL;
    IF v_bps IS NOT NULL THEN
      v_source := 'service_default';
    END IF;
  END IF;

  IF v_bps IS NULL AND p_category_id IS NOT NULL THEN
    SELECT sc.default_commission_bps INTO v_bps
    FROM public.service_categories sc
    WHERE sc.id = p_category_id AND sc.default_commission_bps IS NOT NULL;
    IF v_bps IS NOT NULL THEN
      v_source := 'category_default';
    END IF;
  END IF;

  -- Priority 7: Configurable platform_settings fallback (never hardcoded in app code)
  IF v_bps IS NULL THEN
    SELECT ps.value INTO v_platform_bps_json
    FROM public.platform_settings ps
    WHERE ps.key = 'marketplace.default_commission_bps'
    LIMIT 1;

    IF v_platform_bps_json IS NOT NULL THEN
      v_bps := LEAST(5000, GREATEST(0, (v_platform_bps_json #>> '{}')::integer));
      v_source := 'platform_setting_default';
    ELSE
      v_bps := 1000; -- Suggested 10% initial fallback only if DB setting row is absent
      v_source := 'initial_default_10pct';
    END IF;
  END IF;

  -- Calculate percentage + flat fee in integer kobo, capped safely at gross amount
  v_calc_commission := ROUND((p_gross_amount_kobo::numeric * v_bps::numeric) / 10000.0)::bigint + COALESCE(v_flat, 0);
  v_calc_commission := LEAST(p_gross_amount_kobo, GREATEST(0, v_calc_commission));

  RETURN QUERY SELECT
    v_setting_id,
    v_bps,
    COALESCE(v_flat, 0)::bigint,
    v_calc_commission,
    (p_gross_amount_kobo - v_calc_commission)::bigint,
    v_source;
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. ATOMIC WALLET & LEDGER RPCs
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ensure_professional_wallet(p_professional_id UUID)
RETURNS public.professional_wallets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_pro RECORD;
  v_wallet public.professional_wallets%ROWTYPE;
BEGIN
  SELECT id, user_id INTO v_pro
  FROM public.professional_profiles
  WHERE id = p_professional_id AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Professional profile % not found.', p_professional_id;
  END IF;

  IF NOT public.is_finance_backend_caller() AND auth.uid() IS DISTINCT FROM v_pro.user_id THEN
    RAISE EXCEPTION 'Unauthorised wallet access.';
  END IF;

  INSERT INTO public.professional_wallets (professional_id, user_id, currency_code)
  VALUES (v_pro.id, v_pro.user_id, 'NGN')
  ON CONFLICT (professional_id) DO NOTHING;

  SELECT * INTO v_wallet
  FROM public.professional_wallets
  WHERE professional_id = v_pro.id;

  RETURN v_wallet;
END;
$$;

-- 7a. Record verified customer booking payment -> Pending Earnings (Liability)
CREATE OR REPLACE FUNCTION public.finance_record_booking_payment_pending(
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
  v_prev_trusted TEXT;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may record booking payments.';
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

  v_idem_base := 'booking_pay_pending:' || v_tx.id::text;

  -- Strict idempotency check
  SELECT id INTO v_existing_id
  FROM public.financial_ledger_entries
  WHERE idempotency_key = v_idem_base || ':cash'
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'payment_transaction_id', v_tx.id,
      'booking_id', v_tx.booking_id,
      'message', 'Booking payment already posted to financial ledger.'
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

  -- Resolve & freeze applicable commission snapshot at time of payment
  SELECT * INTO v_comm
  FROM public.resolve_applicable_commission(
    v_tx.amount_kobo,
    v_booking.professional_id,
    v_booking.service_id,
    v_booking.category_id,
    v_booking.city
  );

  -- Update payment transaction classification & fee
  UPDATE public.payment_transactions
  SET
    revenue_stream = 'booking_commission',
    source_entity_type = 'booking',
    source_entity_id = v_booking.id,
    professional_id = v_booking.professional_id,
    gateway_fee_kobo = GREATEST(gateway_fee_kobo, v_fee_kobo),
    net_settled_kobo = amount_kobo - GREATEST(gateway_fee_kobo, v_fee_kobo),
    updated_at = now()
  WHERE id = v_tx.id;

  -- Freeze commission snapshot on booking and mark earnings pending
  UPDATE public.bookings
  SET
    payment_status = 'paid',
    commission_setting_id = v_comm.commission_setting_id,
    commission_bps_applied = v_comm.commission_bps,
    commission_flat_fee_kobo_applied = v_comm.flat_fee_kobo,
    platform_commission_kobo = v_comm.commission_kobo,
    professional_net_earnings_kobo = v_comm.professional_net_kobo,
    earnings_status = CASE WHEN earnings_status = 'none' THEN 'pending' ELSE earnings_status END,
    updated_at = now()
  WHERE id = v_booking.id;

  -- 1. Cash collected clearing entry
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
    v_tx.amount_kobo, 'NGN', 'posted', 'booking.payment.verified',
    'Verified customer booking payment collected for ' || v_booking.reference_code,
    v_idem_base || ':cash', p_actor_user_id,
    jsonb_build_object(
      'rule_source', v_comm.rule_source,
      'commission_bps', v_comm.commission_bps,
      'flat_fee_kobo', v_comm.flat_fee_kobo
    )
  );

  -- 2. Booking GMV memo entry (never summed into platform revenue)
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
    v_tx.amount_kobo, 'NGN', 'posted', 'booking.payment.verified',
    'Booking GMV recorded for ' || v_booking.reference_code,
    v_idem_base || ':gmv', p_actor_user_id,
    jsonb_build_object('booking_reference', v_booking.reference_code)
  );

  -- 3. Professional pending earnings liability (escrowed until confirmed completion)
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
      'pro_pending_liability', 'booking_commission', 'pro_earnings_pending', 'credit',
      v_comm.professional_net_kobo, 'NGN', 'posted', 'booking.payment.verified',
      'Pending professional earnings held for booking ' || v_booking.reference_code,
      v_idem_base || ':pro_pending', p_actor_user_id,
      jsonb_build_object(
        'gross_amount_kobo', v_tx.amount_kobo,
        'commission_kobo', v_comm.commission_kobo,
        'commission_bps', v_comm.commission_bps,
        'flat_fee_kobo', v_comm.flat_fee_kobo
      )
    );

    UPDATE public.professional_wallets
    SET
      pending_balance_kobo = pending_balance_kobo + v_comm.professional_net_kobo,
      updated_at = now()
    WHERE id = v_wallet.id;
  END IF;

  -- 4. Optional gateway processing fee (recorded once, never double-counted)
  IF v_fee_kobo > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      booking_id, user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_tx.reference, v_tx.id, v_tx.reference,
      v_booking.id, v_tx.user_id, v_booking.professional_id, 'payment_transaction', v_tx.id,
      'platform_gateway_fee', 'booking_commission', 'gateway_fee', 'debit',
      v_fee_kobo, 'NGN', 'posted', 'booking.payment.verified',
      'Paystack processing fee for ' || v_tx.reference,
      v_idem_base || ':gateway_fee', p_actor_user_id,
      jsonb_build_object('channel', v_tx.channel)
    );
  END IF;

  INSERT INTO public.financial_transaction_status_history (
    entity_type, entity_id, reference, from_status, to_status, actor_user_id, source, reason, metadata
  ) VALUES (
    'payment_transaction', v_tx.id, v_tx.reference, 'pending', 'successful',
    p_actor_user_id, 'finance_ledger', 'Booking payment verified and posted to pending ledger',
    jsonb_build_object(
      'booking_id', v_booking.id,
      'commission_kobo', v_comm.commission_kobo,
      'professional_net_kobo', v_comm.professional_net_kobo
    )
  );

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values, metadata
  ) VALUES (
    p_actor_user_id, 'finance.booking_payment_recorded', 'payment_transaction', v_tx.id::text,
    jsonb_build_object(
      'reference', v_tx.reference,
      'booking_id', v_booking.id,
      'gross_kobo', v_tx.amount_kobo,
      'commission_kobo', v_comm.commission_kobo,
      'professional_net_kobo', v_comm.professional_net_kobo,
      'gateway_fee_kobo', v_fee_kobo
    ),
    jsonb_build_object('rule_source', v_comm.rule_source)
  );

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'payment_transaction_id', v_tx.id,
    'booking_id', v_booking.id,
    'wallet_id', v_wallet.id,
    'gross_amount_kobo', v_tx.amount_kobo,
    'commission_bps', v_comm.commission_bps,
    'commission_kobo', v_comm.commission_kobo,
    'professional_net_kobo', v_comm.professional_net_kobo
  );
END;
$$;

-- 7b. Release Pending Earnings -> Available Balance + Recognise Commission Revenue
-- Runs ONLY when booking is completed, verified payment exists, and NO active dispute exists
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

  -- Check for any open dispute blocking release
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

  -- Strict idempotency check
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

  -- Confirm a verified successful customer payment exists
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

  -- Ensure pending booking payment entries were recorded first (idempotent!)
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

  -- Move pending -> available in ledger & wallet atomically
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
      'Release pending earnings for completed booking ' || v_booking.reference_code,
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
      'Available earnings credited for completed booking ' || v_booking.reference_code,
      v_idem_base || ':pro_available', p_actor_user_id,
      jsonb_build_object(
        'booking_reference', v_booking.reference_code,
        'gross_amount_kobo', v_tx.amount_kobo,
        'commission_kobo', v_comm_kobo,
        'commission_bps', v_booking.commission_bps_applied
      )
    );
  END IF;

  -- Recognise EasyLife Booking Commission Revenue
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
      'EasyLife booking commission earned on ' || v_booking.reference_code,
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
    total_commission_kobo = total_commission_kobo + v_comm_kobo,
    updated_at = now()
  WHERE id = v_wallet.id;

  UPDATE public.bookings
  SET
    earnings_status = 'available',
    earnings_released_at = now(),
    updated_at = now()
  WHERE id = v_booking.id;

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values, metadata
  ) VALUES (
    p_actor_user_id, 'finance.booking_earnings_released', 'booking', v_booking.id::text,
    jsonb_build_object(
      'wallet_id', v_wallet.id,
      'professional_net_kobo', v_pro_net_kobo,
      'platform_commission_kobo', v_comm_kobo,
      'payment_reference', v_tx.reference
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
    'platform_commission_kobo', v_comm_kobo
  );
END;
$$;

-- 7c. Record Non-Booking Platform Revenue (Verification, Subscriptions, Ads, Jobs, Premium Tools)
CREATE OR REPLACE FUNCTION public.finance_post_platform_revenue(
  p_payment_transaction_id UUID,
  p_revenue_stream TEXT,
  p_account_bucket TEXT,
  p_entry_type TEXT,
  p_source_entity_type TEXT,
  p_source_entity_id UUID,
  p_description TEXT,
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
  v_idem_base TEXT;
  v_existing_id UUID;
  v_fee_kobo BIGINT := GREATEST(0, COALESCE(p_gateway_fee_kobo, 0));
  v_rev_entry_id UUID;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may post platform revenue.';
  END IF;

  SELECT * INTO v_tx
  FROM public.payment_transactions
  WHERE id = p_payment_transaction_id
  FOR UPDATE;

  IF v_tx.id IS NULL THEN
    RAISE EXCEPTION 'Payment transaction % not found.', p_payment_transaction_id;
  END IF;

  IF v_tx.status <> 'successful' THEN
    RAISE EXCEPTION 'Payment transaction % is not successful (status=%).', v_tx.reference, v_tx.status;
  END IF;

  v_idem_base := 'platform_rev:' || v_tx.id::text;

  SELECT id INTO v_existing_id
  FROM public.financial_ledger_entries
  WHERE idempotency_key = v_idem_base || ':revenue'
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'ledger_entry_id', v_existing_id,
      'payment_transaction_id', v_tx.id
    );
  END IF;

  UPDATE public.payment_transactions
  SET
    revenue_stream = p_revenue_stream,
    source_entity_type = COALESCE(p_source_entity_type, source_entity_type),
    source_entity_id = COALESCE(p_source_entity_id, source_entity_id),
    gateway_fee_kobo = GREATEST(gateway_fee_kobo, v_fee_kobo),
    net_settled_kobo = amount_kobo - GREATEST(gateway_fee_kobo, v_fee_kobo),
    updated_at = now()
  WHERE id = v_tx.id;

  -- Cash clearing leg
  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, payment_transaction_id, payment_reference,
    user_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id, metadata
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_tx.reference, v_tx.id, v_tx.reference,
    v_tx.user_id, COALESCE(p_source_entity_type, 'payment_transaction'), COALESCE(p_source_entity_id, v_tx.id),
    'platform_cash_clearing', p_revenue_stream, 'customer_payment', 'credit',
    v_tx.amount_kobo, 'NGN', 'posted', 'payment.verified',
    p_description, v_idem_base || ':cash', p_actor_user_id,
    jsonb_build_object('channel', v_tx.channel)
  );

  -- Platform revenue recognition leg
  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, payment_transaction_id, payment_reference,
    user_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id, metadata
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_tx.reference, v_tx.id, v_tx.reference,
    v_tx.user_id, COALESCE(p_source_entity_type, 'payment_transaction'), COALESCE(p_source_entity_id, v_tx.id),
    p_account_bucket, p_revenue_stream, p_entry_type, 'credit',
    v_tx.amount_kobo, 'NGN', 'posted', 'payment.verified',
    p_description, v_idem_base || ':revenue', p_actor_user_id,
    jsonb_build_object('channel', v_tx.channel)
  ) RETURNING id INTO v_rev_entry_id;

  IF v_fee_kobo > 0 THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      user_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, idempotency_key, actor_user_id, metadata
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_tx.reference, v_tx.id, v_tx.reference,
      v_tx.user_id, 'payment_transaction', v_tx.id,
      'platform_gateway_fee', p_revenue_stream, 'gateway_fee', 'debit',
      v_fee_kobo, 'NGN', 'posted', 'payment.verified',
      'Paystack processing fee for ' || v_tx.reference,
      v_idem_base || ':gateway_fee', p_actor_user_id,
      jsonb_build_object('channel', v_tx.channel)
    );
  END IF;

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values
  ) VALUES (
    p_actor_user_id, 'finance.platform_revenue_recorded', 'payment_transaction', v_tx.id::text,
    jsonb_build_object(
      'reference', v_tx.reference,
      'revenue_stream', p_revenue_stream,
      'account_bucket', p_account_bucket,
      'amount_kobo', v_tx.amount_kobo,
      'gateway_fee_kobo', v_fee_kobo
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'ledger_entry_id', v_rev_entry_id,
    'payment_transaction_id', v_tx.id,
    'amount_kobo', v_tx.amount_kobo
  );
END;
$$;

-- 7d. Atomic Withdrawal Reservation (fixes concurrent race condition & negative balance risk!)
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

  -- Check existing idempotent withdrawal request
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

  -- Enforce caller ownership or backend/admin privilege
  IF NOT public.is_finance_backend_caller() AND v_actor IS DISTINCT FROM v_wallet.user_id THEN
    PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
    RAISE EXCEPTION 'Unauthorised withdrawal request for this professional wallet.';
  END IF;

  -- Lock wallet row atomically to prevent concurrent double-spend
  SELECT * INTO v_wallet
  FROM public.professional_wallets
  WHERE id = v_wallet.id
  FOR UPDATE;

  IF v_wallet.status <> 'active' THEN
    PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
    RAISE EXCEPTION 'Wallet is currently % and cannot initiate withdrawals.', v_wallet.status;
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

  -- Debit pro_available_liability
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

  -- Credit pro_withdrawal_reserve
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

-- 7e. Finalize Withdrawal (completed / failed / reversed / rejected / cancelled)
CREATE OR REPLACE FUNCTION public.finance_finalize_wallet_withdrawal(
  p_withdrawal_id UUID,
  p_outcome TEXT,
  p_actor_user_id UUID DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_paystack_transfer_code TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_wdr public.professional_withdrawals%ROWTYPE;
  v_wallet public.professional_wallets%ROWTYPE;
  v_prev_status TEXT;
  v_prev_trusted TEXT;
  v_idem TEXT;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may finalize withdrawals.';
  END IF;

  IF p_outcome NOT IN ('completed', 'failed', 'reversed', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Unsupported withdrawal finalization outcome: %.', p_outcome;
  END IF;

  SELECT * INTO v_wdr
  FROM public.professional_withdrawals
  WHERE id = p_withdrawal_id
  FOR UPDATE;

  IF v_wdr.id IS NULL THEN
    RAISE EXCEPTION 'Withdrawal % not found.', p_withdrawal_id;
  END IF;

  v_prev_status := v_wdr.status;

  -- Idempotency if already in target terminal state
  IF v_wdr.status = p_outcome THEN
    RETURN jsonb_build_object('ok', true, 'idempotent', true, 'withdrawal_id', v_wdr.id, 'status', v_wdr.status);
  END IF;

  SELECT * INTO v_wallet
  FROM public.professional_wallets
  WHERE id = v_wdr.wallet_id
  FOR UPDATE;

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  v_idem := 'wdr_final:' || v_wdr.id::text || ':' || p_outcome;

  IF p_outcome = 'completed' THEN
    IF v_prev_status NOT IN ('pending', 'approved', 'processing') THEN
      PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
      RAISE EXCEPTION 'Cannot complete withdrawal from status %.', v_prev_status;
    END IF;

    IF v_wallet.reserved_withdrawal_kobo < v_wdr.amount_kobo THEN
      PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
      RAISE EXCEPTION 'Wallet reserved balance (%) is below withdrawal amount (%).',
        v_wallet.reserved_withdrawal_kobo, v_wdr.amount_kobo;
    END IF;

    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, wallet_id, withdrawal_id,
      user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, related_entry_id, idempotency_key, actor_user_id
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_wdr.reference_code, v_wallet.id, v_wdr.id,
      v_wallet.user_id, v_wallet.professional_id, 'withdrawal', v_wdr.id,
      'pro_withdrawal_reserve', 'payout', 'withdrawal_completed', 'debit',
      v_wdr.amount_kobo, 'NGN', 'posted', 'withdrawal.completed',
      'Release withdrawal reserve on successful payout ' || v_wdr.reference_code,
      v_wdr.ledger_reserve_entry_id, v_idem || ':reserve_debit', p_actor_user_id
    );

    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, wallet_id, withdrawal_id,
      user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, related_entry_id, idempotency_key, actor_user_id
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_wdr.reference_code, v_wallet.id, v_wdr.id,
      v_wallet.user_id, v_wallet.professional_id, 'withdrawal', v_wdr.id,
      'pro_payout_disbursed', 'payout', 'withdrawal_completed', 'credit',
      v_wdr.amount_kobo, 'NGN', 'posted', 'withdrawal.completed',
      'Successful bank payout disbursed for ' || v_wdr.reference_code,
      v_wdr.ledger_reserve_entry_id, v_idem || ':disbursed_credit', p_actor_user_id
    );

    UPDATE public.professional_wallets
    SET
      reserved_withdrawal_kobo = reserved_withdrawal_kobo - v_wdr.amount_kobo,
      total_withdrawn_kobo = total_withdrawn_kobo + v_wdr.amount_kobo,
      updated_at = now()
    WHERE id = v_wallet.id;

    UPDATE public.professional_withdrawals
    SET
      status = 'completed',
      paystack_transfer_code = COALESCE(p_paystack_transfer_code, paystack_transfer_code),
      processed_at = now(),
      updated_at = now()
    WHERE id = v_wdr.id;

  ELSE
    -- Failed, rejected, cancelled (from reserved) OR reversed (post-completion!)
    IF v_prev_status IN ('pending', 'approved', 'processing') THEN
      INSERT INTO public.financial_ledger_entries (
        entry_code, transaction_reference, wallet_id, withdrawal_id,
        user_id, professional_id, source_entity_type, source_entity_id,
        account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
        status, source_event, description, related_entry_id, reversal_reference, idempotency_key, actor_user_id
      ) VALUES (
        public.generate_financial_entry_code('EL-LED'),
        v_wdr.reference_code, v_wallet.id, v_wdr.id,
        v_wallet.user_id, v_wallet.professional_id, 'withdrawal', v_wdr.id,
        'pro_withdrawal_reserve', 'payout', 'withdrawal_failed_reversal', 'debit',
        v_wdr.amount_kobo, 'NGN', 'posted', 'withdrawal.' || p_outcome,
        'Release reserved funds after withdrawal ' || p_outcome || ' (' || v_wdr.reference_code || ')',
        v_wdr.ledger_reserve_entry_id, v_wdr.reference_code, v_idem || ':reserve_debit', p_actor_user_id
      );

      INSERT INTO public.financial_ledger_entries (
        entry_code, transaction_reference, wallet_id, withdrawal_id,
        user_id, professional_id, source_entity_type, source_entity_id,
        account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
        status, source_event, description, related_entry_id, reversal_reference, idempotency_key, actor_user_id
      ) VALUES (
        public.generate_financial_entry_code('EL-LED'),
        v_wdr.reference_code, v_wallet.id, v_wdr.id,
        v_wallet.user_id, v_wallet.professional_id, 'withdrawal', v_wdr.id,
        'pro_available_liability', 'payout', 'withdrawal_failed_reversal', 'credit',
        v_wdr.amount_kobo, 'NGN', 'posted', 'withdrawal.' || p_outcome,
        'Restored funds to available wallet balance after withdrawal ' || p_outcome || ' (' || v_wdr.reference_code || ')',
        v_wdr.ledger_reserve_entry_id, v_wdr.reference_code, v_idem || ':avail_restore', p_actor_user_id
      );

      UPDATE public.professional_wallets
      SET
        reserved_withdrawal_kobo = reserved_withdrawal_kobo - v_wdr.amount_kobo,
        available_balance_kobo = available_balance_kobo + v_wdr.amount_kobo,
        updated_at = now()
      WHERE id = v_wallet.id;

    ELSIF v_prev_status = 'completed' AND p_outcome = 'reversed' THEN
      INSERT INTO public.financial_ledger_entries (
        entry_code, transaction_reference, wallet_id, withdrawal_id,
        user_id, professional_id, source_entity_type, source_entity_id,
        account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
        status, source_event, description, related_entry_id, reversal_reference, idempotency_key, actor_user_id
      ) VALUES (
        public.generate_financial_entry_code('EL-LED'),
        v_wdr.reference_code, v_wallet.id, v_wdr.id,
        v_wallet.user_id, v_wallet.professional_id, 'withdrawal', v_wdr.id,
        'pro_payout_disbursed', 'payout', 'withdrawal_reversed', 'debit',
        v_wdr.amount_kobo, 'NGN', 'posted', 'withdrawal.reversed',
        'Bank transfer reversal for ' || v_wdr.reference_code,
        v_wdr.ledger_reserve_entry_id, v_wdr.reference_code, v_idem || ':disbursed_debit', p_actor_user_id
      );

      INSERT INTO public.financial_ledger_entries (
        entry_code, transaction_reference, wallet_id, withdrawal_id,
        user_id, professional_id, source_entity_type, source_entity_id,
        account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
        status, source_event, description, related_entry_id, reversal_reference, idempotency_key, actor_user_id
      ) VALUES (
        public.generate_financial_entry_code('EL-LED'),
        v_wdr.reference_code, v_wallet.id, v_wdr.id,
        v_wallet.user_id, v_wallet.professional_id, 'withdrawal', v_wdr.id,
        'pro_available_liability', 'payout', 'withdrawal_reversed', 'credit',
        v_wdr.amount_kobo, 'NGN', 'posted', 'withdrawal.reversed',
        'Restored reversed payout funds to available balance (' || v_wdr.reference_code || ')',
        v_wdr.ledger_reserve_entry_id, v_wdr.reference_code, v_idem || ':avail_restore', p_actor_user_id
      );

      UPDATE public.professional_wallets
      SET
        total_withdrawn_kobo = GREATEST(0, total_withdrawn_kobo - v_wdr.amount_kobo),
        available_balance_kobo = available_balance_kobo + v_wdr.amount_kobo,
        updated_at = now()
      WHERE id = v_wallet.id;
    ELSE
      PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);
      RAISE EXCEPTION 'Invalid withdrawal transition from % to %.', v_prev_status, p_outcome;
    END IF;

    UPDATE public.professional_withdrawals
    SET
      status = p_outcome,
      failure_reason = COALESCE(p_reason, failure_reason),
      reversed_at = CASE WHEN p_outcome = 'reversed' THEN now() ELSE reversed_at END,
      updated_at = now()
    WHERE id = v_wdr.id;
  END IF;

  INSERT INTO public.financial_transaction_status_history (
    entity_type, entity_id, reference, from_status, to_status, actor_user_id, source, reason
  ) VALUES (
    'withdrawal', v_wdr.id, v_wdr.reference_code, v_prev_status, p_outcome,
    p_actor_user_id, 'wallet_rpc', p_reason
  );

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, old_values, new_values
  ) VALUES (
    p_actor_user_id, 'finance.withdrawal_' || p_outcome, 'professional_withdrawal', v_wdr.id::text,
    jsonb_build_object('status', v_prev_status),
    jsonb_build_object('status', p_outcome, 'reason', p_reason, 'amount_kobo', v_wdr.amount_kobo)
  );

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'withdrawal_id', v_wdr.id,
    'from_status', v_prev_status,
    'status', p_outcome
  );
END;
$$;

-- 7f. Refund & Commission Reversal Adjustment RPC
CREATE OR REPLACE FUNCTION public.finance_record_refund_adjustment(
  p_refund_id UUID,
  p_actor_user_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_refund public.financial_refunds%ROWTYPE;
  v_tx public.payment_transactions%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_wallet public.professional_wallets%ROWTYPE;
  v_idem_base TEXT;
  v_existing_id UUID;
  v_ratio NUMERIC := 1;
  v_comm_rev BIGINT := 0;
  v_pro_clawback BIGINT := 0;
  v_deduct_pending BIGINT := 0;
  v_deduct_avail BIGINT := 0;
  v_shortfall BIGINT := 0;
  v_prev_trusted TEXT;
BEGIN
  IF NOT public.is_finance_backend_caller() THEN
    RAISE EXCEPTION 'Only backend financial services or authorised administrators may record refund adjustments.';
  END IF;

  SELECT * INTO v_refund FROM public.financial_refunds WHERE id = p_refund_id FOR UPDATE;
  IF v_refund.id IS NULL THEN
    RAISE EXCEPTION 'Refund % not found.', p_refund_id;
  END IF;

  v_idem_base := 'refund_adj:' || v_refund.id::text;

  SELECT id INTO v_existing_id
  FROM public.financial_ledger_entries
  WHERE idempotency_key = v_idem_base || ':refund_contra'
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'idempotent', true, 'refund_id', v_refund.id);
  END IF;

  SELECT * INTO v_tx FROM public.payment_transactions WHERE id = v_refund.payment_transaction_id FOR UPDATE;
  IF v_tx.id IS NULL THEN
    RAISE EXCEPTION 'Payment transaction % not found for refund.', v_refund.payment_transaction_id;
  END IF;

  IF v_refund.amount_kobo > (v_tx.amount_kobo - v_tx.refund_amount_kobo) THEN
    RAISE EXCEPTION 'Refund amount (%) exceeds remaining refundable payment balance (%).',
      v_refund.amount_kobo, (v_tx.amount_kobo - v_tx.refund_amount_kobo);
  END IF;

  v_prev_trusted := current_setting('easylife.trusted_finance_rpc', true);
  PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);

  -- 1. Cash outflow / refund contra entry
  IF v_tx.revenue_stream <> 'booking_commission' THEN
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      user_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, reversal_reference, idempotency_key, actor_user_id
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_refund.reference, v_tx.id, v_tx.reference,
      v_tx.user_id, 'refund', v_refund.id,
      'platform_refund_contra', v_tx.revenue_stream, 'refund_issued', 'debit',
      v_refund.amount_kobo, 'NGN', 'posted', 'refund.processed',
      'Customer refund issued for ' || v_tx.reference || ': ' || v_refund.reason,
      v_tx.reference, v_idem_base || ':refund_contra', p_actor_user_id
    );
  ELSE
    -- Booking refund: reverse proportional EasyLife commission and pro liability (never double-count full GMV as platform refund contra)
    SELECT * INTO v_booking FROM public.bookings WHERE id = v_tx.booking_id FOR UPDATE;

    v_ratio := v_refund.amount_kobo::numeric / GREATEST(1, v_tx.amount_kobo)::numeric;
    v_comm_rev := ROUND(COALESCE(v_booking.platform_commission_kobo, 0)::numeric * v_ratio)::bigint;
    v_pro_clawback := GREATEST(0, v_refund.amount_kobo - v_comm_rev);

    -- Marker contra for cash clearing
    INSERT INTO public.financial_ledger_entries (
      entry_code, transaction_reference, payment_transaction_id, payment_reference,
      booking_id, user_id, professional_id, source_entity_type, source_entity_id,
      account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
      status, source_event, description, reversal_reference, idempotency_key, actor_user_id
    ) VALUES (
      public.generate_financial_entry_code('EL-LED'),
      v_refund.reference, v_tx.id, v_tx.reference,
      v_booking.id, v_tx.user_id, v_booking.professional_id, 'refund', v_refund.id,
      'platform_cash_clearing', 'booking_commission', 'refund_issued', 'debit',
      v_refund.amount_kobo, 'NGN', 'posted', 'refund.processed',
      'Booking refund disbursed to customer for ' || v_booking.reference_code,
      v_tx.reference, v_idem_base || ':refund_contra', p_actor_user_id
    );

    -- Only reverse commission revenue if commission was already recognised (earnings_status = 'available')
    IF v_comm_rev > 0 AND v_booking.earnings_status = 'available' THEN
      INSERT INTO public.financial_ledger_entries (
        entry_code, transaction_reference, payment_transaction_id, payment_reference,
        booking_id, user_id, professional_id, source_entity_type, source_entity_id,
        account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
        status, source_event, description, reversal_reference, idempotency_key, actor_user_id
      ) VALUES (
        public.generate_financial_entry_code('EL-LED'),
        v_refund.reference, v_tx.id, v_tx.reference,
        v_booking.id, v_tx.user_id, v_booking.professional_id, 'refund', v_refund.id,
        'platform_commission_reversal', 'booking_commission', 'commission_reversed', 'debit',
        v_comm_rev, 'NGN', 'posted', 'refund.processed',
        'Booking commission reversed for refunded booking ' || v_booking.reference_code,
        v_tx.reference, v_idem_base || ':comm_rev', p_actor_user_id
      );
    ELSE
      v_comm_rev := 0;
    END IF;

    -- Clawback pro liability without ever driving wallet balance negative
    IF v_pro_clawback > 0 AND v_booking.professional_id IS NOT NULL THEN
      SELECT * INTO v_wallet FROM public.professional_wallets WHERE professional_id = v_booking.professional_id FOR UPDATE;
      IF v_wallet.id IS NOT NULL THEN
        v_deduct_pending := LEAST(v_wallet.pending_balance_kobo, v_pro_clawback);
        v_deduct_avail := LEAST(v_wallet.available_balance_kobo, v_pro_clawback - v_deduct_pending);
        v_shortfall := v_pro_clawback - v_deduct_pending - v_deduct_avail;

        IF v_deduct_pending > 0 THEN
          INSERT INTO public.financial_ledger_entries (
            entry_code, transaction_reference, payment_transaction_id, payment_reference,
            booking_id, wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
            account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
            status, source_event, description, reversal_reference, idempotency_key, actor_user_id
          ) VALUES (
            public.generate_financial_entry_code('EL-LED'),
            v_refund.reference, v_tx.id, v_tx.reference,
            v_booking.id, v_wallet.id, v_wallet.user_id, v_booking.professional_id, 'refund', v_refund.id,
            'pro_pending_liability', 'booking_commission', 'pro_earnings_clawback', 'debit',
            v_deduct_pending, 'NGN', 'posted', 'refund.processed',
            'Pending earnings reversed due to booking refund (' || v_booking.reference_code || ')',
            v_tx.reference, v_idem_base || ':clawback_pending', p_actor_user_id
          );
        END IF;

        IF v_deduct_avail > 0 THEN
          INSERT INTO public.financial_ledger_entries (
            entry_code, transaction_reference, payment_transaction_id, payment_reference,
            booking_id, wallet_id, user_id, professional_id, source_entity_type, source_entity_id,
            account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
            status, source_event, description, reversal_reference, idempotency_key, actor_user_id
          ) VALUES (
            public.generate_financial_entry_code('EL-LED'),
            v_refund.reference, v_tx.id, v_tx.reference,
            v_booking.id, v_wallet.id, v_wallet.user_id, v_booking.professional_id, 'refund', v_refund.id,
            'pro_available_liability', 'booking_commission', 'pro_earnings_clawback', 'debit',
            v_deduct_avail, 'NGN', 'posted', 'refund.processed',
            'Available earnings reversed due to booking refund (' || v_booking.reference_code || ')',
            v_tx.reference, v_idem_base || ':clawback_avail', p_actor_user_id
          );
        END IF;

        UPDATE public.professional_wallets
        SET
          pending_balance_kobo = pending_balance_kobo - v_deduct_pending,
          available_balance_kobo = available_balance_kobo - v_deduct_avail,
          updated_at = now()
        WHERE id = v_wallet.id;
      END IF;
    END IF;

    UPDATE public.bookings
    SET
      payment_status = CASE WHEN (v_tx.refund_amount_kobo + v_refund.amount_kobo) >= v_tx.amount_kobo THEN 'refunded' ELSE 'partially_refunded' END,
      earnings_status = CASE WHEN (v_tx.refund_amount_kobo + v_refund.amount_kobo) >= v_tx.amount_kobo THEN 'refunded' ELSE earnings_status END,
      updated_at = now()
    WHERE id = v_booking.id;
  END IF;

  UPDATE public.payment_transactions
  SET
    refund_amount_kobo = refund_amount_kobo + v_refund.amount_kobo,
    refunded_at = now(),
    refund_reason = v_refund.reason,
    status = CASE WHEN (refund_amount_kobo + v_refund.amount_kobo) >= amount_kobo THEN 'refunded' ELSE 'partially_refunded' END,
    updated_at = now()
  WHERE id = v_tx.id;

  UPDATE public.financial_refunds
  SET
    commission_reversed_kobo = v_comm_rev,
    pro_clawback_kobo = v_deduct_pending + v_deduct_avail,
    status = 'processed',
    processed_at = now(),
    metadata = metadata || jsonb_build_object('clawback_shortfall_kobo', v_shortfall),
    updated_at = now()
  WHERE id = v_refund.id;

  INSERT INTO public.financial_transaction_status_history (
    entity_type, entity_id, reference, from_status, to_status, actor_user_id, source, reason
  ) VALUES (
    'refund', v_refund.id, v_refund.reference, v_refund.status, 'processed',
    p_actor_user_id, 'finance_rpc', v_refund.reason
  );

  INSERT INTO public.audit_logs (
    actor_user_id, action, entity_type, entity_id, new_values
  ) VALUES (
    p_actor_user_id, 'finance.refund_recorded', 'financial_refund', v_refund.id::text,
    jsonb_build_object(
      'payment_reference', v_tx.reference,
      'refund_amount_kobo', v_refund.amount_kobo,
      'commission_reversed_kobo', v_comm_rev,
      'pro_clawback_kobo', v_deduct_pending + v_deduct_avail,
      'clawback_shortfall_kobo', v_shortfall
    )
  );

  PERFORM set_config('easylife.trusted_finance_rpc', COALESCE(NULLIF(v_prev_trusted, ''), 'false'), true);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'refund_id', v_refund.id,
    'commission_reversed_kobo', v_comm_rev,
    'pro_clawback_kobo', v_deduct_pending + v_deduct_avail,
    'clawback_shortfall_kobo', v_shortfall
  );
END;
$$;

-- 7g. Wallet-to-Ledger Reconciliation RPC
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
    COALESCE(SUM(CASE WHEN account_bucket = 'pro_payout_disbursed' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0)
  INTO v_ledger_pending, v_ledger_available, v_ledger_reserved, v_ledger_disbursed
  FROM public.financial_ledger_entries
  WHERE wallet_id = v_wallet.id
    AND status = 'posted';

  v_total_discrepancy :=
    ABS(v_wallet.pending_balance_kobo - v_ledger_pending) +
    ABS(v_wallet.available_balance_kobo - v_ledger_available) +
    ABS(v_wallet.reserved_withdrawal_kobo - v_ledger_reserved) +
    ABS(v_wallet.total_withdrawn_kobo - v_ledger_disbursed);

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
      'ledger_disbursed_kobo', v_ledger_disbursed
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
      'disbursed_kobo', v_ledger_disbursed
    ),
    'wallet', jsonb_build_object(
      'pending_kobo', v_wallet.pending_balance_kobo,
      'available_kobo', v_wallet.available_balance_kobo,
      'reserved_kobo', v_wallet.reserved_withdrawal_kobo,
      'withdrawn_kobo', v_wallet.total_withdrawn_kobo
    )
  );
END;
$$;

-- 7h. Authoritative Platform Accounting Summary RPC (Strictly separates Revenue vs GMV vs Pro Liabilities)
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
  v_booking_gmv BIGINT := 0;
  v_booking_comm BIGINT := 0;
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
    COALESCE(SUM(CASE WHEN account_bucket = 'platform_commission_revenue' THEN CASE WHEN direction = 'credit' THEN amount_kobo ELSE -amount_kobo END ELSE 0 END), 0),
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
    v_cash_collected, v_booking_gmv, v_booking_comm, v_sub_rev, v_ver_rev,
    v_ad_rev, v_job_rev, v_tools_rev, v_refunds_contra, v_comm_reversals,
    v_gateway_fees, v_operating_expenses, v_pro_pending, v_pro_available,
    v_pro_reserved, v_pro_disbursed
  FROM public.financial_ledger_entries
  WHERE status = 'posted'
    AND (p_start_at IS NULL OR created_at >= p_start_at)
    AND (p_end_at IS NULL OR created_at <= p_end_at);

  v_gross_rev := v_booking_comm + v_sub_rev + v_ver_rev + v_ad_rev + v_job_rev + v_tools_rev;
  v_net_rev := v_gross_rev - v_refunds_contra - v_comm_reversals;

  RETURN jsonb_build_object(
    'currency_code', 'NGN',
    'cash_collected_kobo', v_cash_collected,
    'booking_gmv_kobo', v_booking_gmv,
    'booking_commission_revenue_kobo', v_booking_comm,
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
-- 8. ROW LEVEL SECURITY (RLS) & LEAST-PRIVILEGE ACCESS PROTECTION
-- ----------------------------------------------------------------------------

-- professional_wallets: Pro reads OWN wallet only; Admin reads all; NO direct client writes!
ALTER TABLE public.professional_wallets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS professional_wallets_select_own_or_admin ON public.professional_wallets;
CREATE POLICY professional_wallets_select_own_or_admin
  ON public.professional_wallets
  FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.is_admin()
  );

-- financial_ledger_entries: Pro reads ONLY entries attached to their own wallet; Admin reads all; NO client writes!
ALTER TABLE public.financial_ledger_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS financial_ledger_select_pro_wallet_or_admin ON public.financial_ledger_entries;
CREATE POLICY financial_ledger_select_pro_wallet_or_admin
  ON public.financial_ledger_entries
  FOR SELECT
  USING (
    public.is_admin()
    OR (
      wallet_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.professional_wallets pw
        WHERE pw.id = financial_ledger_entries.wallet_id
          AND pw.user_id = auth.uid()
      )
    )
  );

-- financial_transaction_status_history: Admin or owner of linked payment/withdrawal
ALTER TABLE public.financial_transaction_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fin_status_history_select_own_or_admin ON public.financial_transaction_status_history;
CREATE POLICY fin_status_history_select_own_or_admin
  ON public.financial_transaction_status_history
  FOR SELECT
  USING (
    public.is_admin()
    OR (
      entity_type = 'payment_transaction'
      AND EXISTS (
        SELECT 1 FROM public.payment_transactions pt
        WHERE pt.id = financial_transaction_status_history.entity_id
          AND pt.user_id = auth.uid()
      )
    )
    OR (
      entity_type = 'withdrawal'
      AND EXISTS (
        SELECT 1 FROM public.professional_withdrawals pw
        WHERE pw.id = financial_transaction_status_history.entity_id
          AND pw.user_id = auth.uid()
      )
    )
  );

-- financial_refunds: User reads own refunds; Admin reads all; NO direct client writes
ALTER TABLE public.financial_refunds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS financial_refunds_select_own_or_admin ON public.financial_refunds;
CREATE POLICY financial_refunds_select_own_or_admin
  ON public.financial_refunds
  FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.is_admin()
  );

-- financial_expenses: Strictly Admin only
ALTER TABLE public.financial_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS financial_expenses_select_admin_only ON public.financial_expenses;
CREATE POLICY financial_expenses_select_admin_only
  ON public.financial_expenses
  FOR SELECT
  USING (public.is_admin());

-- financial_reconciliation_records: Strictly Admin only
ALTER TABLE public.financial_reconciliation_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fin_reconciliation_select_admin_only ON public.financial_reconciliation_records;
CREATE POLICY fin_reconciliation_select_admin_only
  ON public.financial_reconciliation_records
  FOR SELECT
  USING (public.is_admin());

-- Harden professional_withdrawals: Remove direct client INSERT policy so ALL withdrawals
-- MUST go through atomic finance_reserve_wallet_withdrawal() RPC!
DROP POLICY IF EXISTS professional_withdrawals_insert_own ON public.professional_withdrawals;

-- Ensure payment_transactions RLS protects user records
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_transactions_select_own_or_admin ON public.payment_transactions;
CREATE POLICY payment_transactions_select_own_or_admin
  ON public.payment_transactions
  FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.is_admin()
    OR (
      professional_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.professional_profiles pp
        WHERE pp.id = payment_transactions.professional_id
          AND pp.user_id = auth.uid()
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 9. BACKFILL EXISTING VERIFIED PAYMENT TRANSACTIONS INTO CENTRAL LEDGER
--    (Preserves real historical revenue with strict idempotency!)
-- ----------------------------------------------------------------------------

DO $$
DECLARE
  v_rec RECORD;
BEGIN
  FOR v_rec IN
    SELECT id, reference, amount_kobo, metadata
    FROM public.payment_transactions
    WHERE status = 'successful'
      AND (revenue_stream = 'verification_payment' OR reference LIKE 'EL-VER-%')
  LOOP
    PERFORM public.finance_post_platform_revenue(
      v_rec.id,
      'verification_payment',
      'platform_verification_revenue',
      'verification_revenue',
      'verification_application',
      CASE
        WHEN (v_rec.metadata->>'application_id') ~* '^[0-9a-f-]{36}$' THEN (v_rec.metadata->>'application_id')::uuid
        ELSE NULL
      END,
      'Verified badge application payment (' || COALESCE(v_rec.metadata->>'category', 'account') || '): ' || v_rec.reference,
      0,
      NULL
    );
  END LOOP;
END $$;

-- Align platform_settings financial default key consistently (configurable 10% default)
UPDATE public.platform_settings
SET
  value = jsonb_set(
    jsonb_set(value, '{default_commission_percent}', '10'::jsonb, true),
    '{commission_enabled}',
    'true'::jsonb,
    true
  ),
  updated_at = now()
WHERE key = 'settings.financial'
  AND (value->>'default_commission_percent' = '0' OR value->>'commission_enabled' = 'false');

-- ----------------------------------------------------------------------------
-- 10. HOOK confirm_booking_completion INTO CENTRAL LEDGER RELEASE (ATOMIC)
--     Preserves 100% of existing behavior; releases earnings ONLY if verified
--     customer payment exists and no active dispute blocks release.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.confirm_booking_completion(p_booking_id uuid)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor_id UUID := auth.uid();
  v_booking public.bookings%ROWTYPE;
  v_pro_name TEXT;
  v_prev_trusted TEXT;
  v_prev_fin_trusted TEXT;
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

  IF v_booking.customer_id <> v_actor_id THEN
    RAISE EXCEPTION 'Only the booking customer can confirm final job completion.';
  END IF;

  IF v_booking.status NOT IN ('in_progress', 'pro_marked_complete', 'scheduled') THEN
    RAISE EXCEPTION 'Booking cannot be completed from status %.', v_booking.status;
  END IF;

  UPDATE public.bookings
  SET status = 'completed',
      customer_confirmed_at = now(),
      completed_at = now(),
      updated_at = now()
  WHERE id = v_booking.id
  RETURNING * INTO v_booking;

  IF v_booking.professional_id IS NOT NULL THEN
    v_prev_trusted := current_setting('easylife.trusted_admin_rpc', true);
    PERFORM set_config('easylife.trusted_admin_rpc', 'true', true);

    UPDATE public.professional_profiles
    SET completed_jobs_count = completed_jobs_count + 1,
        updated_at = now()
    WHERE id = v_booking.professional_id
    RETURNING business_name INTO v_pro_name;

    PERFORM set_config('easylife.trusted_admin_rpc', coalesce(nullif(v_prev_trusted, ''), 'false'), true);
  END IF;

  IF v_booking.business_id IS NOT NULL AND v_booking.property_id IS NOT NULL THEN
    INSERT INTO public.maintenance_records (
      business_id,
      property_id,
      asset_id,
      maintenance_schedule_id,
      booking_id,
      performed_by_professional_id,
      performed_by_name,
      recorded_by_user_id,
      maintenance_type,
      summary,
      work_performed,
      cost_kobo,
      currency_code,
      performed_at
    ) VALUES (
      v_booking.business_id,
      v_booking.property_id,
      v_booking.asset_id,
      v_booking.maintenance_schedule_id,
      v_booking.id,
      v_booking.professional_id,
      coalesce(v_pro_name, 'Verified Professional'),
      v_actor_id,
      CASE WHEN v_booking.maintenance_schedule_id IS NOT NULL THEN 'preventive'::public.maintenance_type ELSE 'corrective'::public.maintenance_type END,
      v_booking.title,
      coalesce(v_booking.pro_completion_notes, v_booking.description),
      coalesce(v_booking.agreed_amount_kobo, 0),
      v_booking.currency_code,
      now()
    );
  END IF;

  IF v_booking.maintenance_schedule_id IS NOT NULL THEN
    UPDATE public.maintenance_schedules
    SET last_completed_at = now(),
        next_due_date = (current_date + (interval_days || ' days')::interval)::date,
        updated_at = now()
    WHERE id = v_booking.maintenance_schedule_id;
  END IF;

  INSERT INTO public.audit_logs (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    new_values
  ) VALUES (
    v_actor_id,
    'booking.completed',
    'booking',
    v_booking.id::text,
    jsonb_build_object(
      'professional_id', v_booking.professional_id,
      'agreed_amount_kobo', v_booking.agreed_amount_kobo
    )
  );

  -- Atomically release verified booking earnings from pending -> available if eligible
  IF v_booking.professional_id IS NOT NULL THEN
    v_prev_fin_trusted := current_setting('easylife.trusted_finance_rpc', true);
    PERFORM set_config('easylife.trusted_finance_rpc', 'true', true);
    PERFORM public.finance_release_booking_earnings(v_booking.id, v_actor_id, 'booking.completion.confirmed');
    PERFORM set_config('easylife.trusted_finance_rpc', coalesce(nullif(v_prev_fin_trusted, ''), 'false'), true);

    SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
  END IF;

  RETURN v_booking;
END;
$function$;
