-- ============================================================================
-- EasyLife Nigerian Bank Account Management & Withdrawals — Stage 6 Migration
--
-- Additive, idempotent schema establishing:
-- 1. public.professional_bank_accounts (masked NUBAN, SHA-256 duplicate guard,
--    Paystack-verified account_name, Paystack transfer recipient_code, default flag)
-- 2. Foreign key link from public.professional_withdrawals.bank_account_id
-- 3. Configurable withdrawal policy in public.platform_settings (zero hardcoding!)
-- 4. Strict least-privilege RLS (no direct client INSERT/UPDATE/DELETE)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.professional_bank_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id UUID NOT NULL REFERENCES public.professional_profiles(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  bank_code TEXT NOT NULL CHECK (length(trim(bank_code)) >= 2),
  bank_name TEXT NOT NULL CHECK (length(trim(bank_name)) >= 2),
  account_number_hash TEXT NOT NULL,
  account_number_last4 TEXT NOT NULL CHECK (account_number_last4 ~ '^[0-9]{4}$'),
  account_number_masked TEXT NOT NULL,
  account_name TEXT NOT NULL CHECK (length(trim(account_name)) >= 2),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  paystack_recipient_code TEXT,
  paystack_recipient_id TEXT,
  verification_status TEXT NOT NULL DEFAULT 'verified' CHECK (
    verification_status IN ('pending', 'verified', 'failed', 'revoked')
  ),
  verified_at TIMESTAMPTZ,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pro_bank_accounts_pro_active
  ON public.professional_bank_accounts (professional_id, is_active, is_default DESC);

CREATE INDEX IF NOT EXISTS idx_pro_bank_accounts_user
  ON public.professional_bank_accounts (user_id);

-- Prevent duplicate active bank accounts for the same professional
CREATE UNIQUE INDEX IF NOT EXISTS idx_pro_bank_accounts_unique_active
  ON public.professional_bank_accounts (professional_id, account_number_hash)
  WHERE is_active = true;

-- Enforce at most ONE default active bank account per professional
CREATE UNIQUE INDEX IF NOT EXISTS idx_pro_bank_accounts_one_default
  ON public.professional_bank_accounts (professional_id)
  WHERE is_default = true AND is_active = true;

-- Link professional_withdrawals.bank_account_id to professional_bank_accounts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'professional_withdrawals_bank_account_id_fkey'
  ) THEN
    ALTER TABLE public.professional_withdrawals
      ADD CONSTRAINT professional_withdrawals_bank_account_id_fkey
      FOREIGN KEY (bank_account_id)
      REFERENCES public.professional_bank_accounts(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- Seed configurable Withdrawal Policy in platform_settings (never hardcoded in app code)
INSERT INTO public.platform_settings (key, value, description, is_public)
VALUES (
  'finance.withdrawal_policy',
  '{
    "withdrawals_enabled": true,
    "min_withdrawal_kobo": 100000,
    "max_withdrawal_kobo": 500000000,
    "daily_limit_kobo": 1000000000,
    "flat_fee_kobo": 5000,
    "auto_approve_below_kobo": 0,
    "require_admin_approval": true,
    "allow_live_paystack_transfers": false,
    "cooldown_minutes": 5
  }'::jsonb,
  'Configurable EasyLife professional withdrawal limits, transfer fees, approval threshold, and Paystack transfer safety guard.',
  false
)
ON CONFLICT (key) DO NOTHING;

-- Row Level Security: Professionals read ONLY their own bank accounts;
-- authorised Finance/Super Admins with wallets_payouts:read may inspect.
-- All writes MUST execute server-side after live Paystack NUBAN verification.
ALTER TABLE public.professional_bank_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pro_bank_accounts_select_own_or_admin ON public.professional_bank_accounts;
CREATE POLICY pro_bank_accounts_select_own_or_admin
  ON public.professional_bank_accounts
  FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.admin_has_permission('wallets_payouts', 'read')
  );
