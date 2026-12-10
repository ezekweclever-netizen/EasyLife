-- ============================================================================
-- EasyLife Admin Payouts, Transfer Webhooks & Reconciliation — Stage 7
--
-- Additive, idempotent migration completing the 7-stage unified financial
-- architecture:
-- 1. public.paystack_webhook_events (idempotent log for charge.*, refund.*,
--    and transfer.* Paystack webhooks)
-- 2. Payout queue & transfer code lookup indexes on public.professional_withdrawals
-- 3. Strict least-privilege RLS restricted to authorised finance/payout admins
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.paystack_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  reference TEXT,
  paystack_event_id TEXT,
  signature_valid BOOLEAN NOT NULL DEFAULT true,
  processing_status TEXT NOT NULL DEFAULT 'received' CHECK (
    processing_status IN ('received', 'processed', 'ignored', 'failed')
  ),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_paystack_webhook_events_type_created
  ON public.paystack_webhook_events (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_paystack_webhook_events_ref
  ON public.paystack_webhook_events (reference)
  WHERE reference IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_professional_withdrawals_status_created
  ON public.professional_withdrawals (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_professional_withdrawals_transfer_code
  ON public.professional_withdrawals (paystack_transfer_code)
  WHERE paystack_transfer_code IS NOT NULL;

ALTER TABLE public.paystack_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS paystack_webhook_events_select_admin ON public.paystack_webhook_events;
CREATE POLICY paystack_webhook_events_select_admin
  ON public.paystack_webhook_events
  FOR SELECT
  USING (
    public.admin_has_permission('finance_transactions', 'read')
    OR public.admin_has_permission('wallets_payouts', 'read')
  );
