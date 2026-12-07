-- ============================================================================
-- EasyLife Professional Dashboard — Cover Photo & Withdrawal History Support
-- Additive, idempotent migration (safe on existing databases)
-- ============================================================================

-- 1. Cover photo URL on professional_profiles
ALTER TABLE public.professional_profiles
  ADD COLUMN IF NOT EXISTS cover_image_url TEXT;

-- 2. Professional Withdrawals table for Earnings withdrawal history & requests
CREATE TABLE IF NOT EXISTS public.professional_withdrawals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  professional_id UUID NOT NULL REFERENCES public.professional_profiles(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN' CHECK (currency_code = 'NGN'),
  bank_name TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_number_masked TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'rejected')),
  notes TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_professional_withdrawals_pro_created
  ON public.professional_withdrawals (professional_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_professional_withdrawals_user_created
  ON public.professional_withdrawals (user_id, created_at DESC);

ALTER TABLE public.professional_withdrawals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS professional_withdrawals_select_own_or_admin ON public.professional_withdrawals;
CREATE POLICY professional_withdrawals_select_own_or_admin
  ON public.professional_withdrawals
  FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS professional_withdrawals_insert_own ON public.professional_withdrawals;
CREATE POLICY professional_withdrawals_insert_own
  ON public.professional_withdrawals
  FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.professional_profiles pp
      WHERE pp.id = professional_id
        AND pp.user_id = auth.uid()
        AND pp.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS professional_withdrawals_admin_update ON public.professional_withdrawals;
CREATE POLICY professional_withdrawals_admin_update
  ON public.professional_withdrawals
  FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
