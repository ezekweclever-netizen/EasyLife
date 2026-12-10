-- ============================================================================
-- EasyLife Customer Support Enquiries Extension (Stage 2)
--
-- Reuses existing `public.support_tickets` table cleanly (no duplicate tables,
-- no dispute-resolution workflow recreated).
-- Adds structured enquiry metadata: sender details, account_type,
-- issue_category, booking_reference, transaction_reference, optional attachment,
-- and straightforward support statuses ('received', 'in_progress', 'resolved').
-- ============================================================================

ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS sender_name TEXT,
  ADD COLUMN IF NOT EXISTS sender_email TEXT,
  ADD COLUMN IF NOT EXISTS sender_phone TEXT,
  ADD COLUMN IF NOT EXISTS account_type TEXT DEFAULT 'customer',
  ADD COLUMN IF NOT EXISTS issue_category TEXT DEFAULT 'other_enquiry',
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS booking_reference TEXT,
  ADD COLUMN IF NOT EXISTS transaction_reference TEXT,
  ADD COLUMN IF NOT EXISTS attachment_bucket TEXT,
  ADD COLUMN IF NOT EXISTS attachment_path TEXT,
  ADD COLUMN IF NOT EXISTS attachment_name TEXT,
  ADD COLUMN IF NOT EXISTS internal_notes TEXT,
  ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

-- Relax/update status check if present to allow clean support enquiry lifecycle
ALTER TABLE public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_status_check;

ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_status_check
  CHECK (status IN ('open', 'received', 'in_progress', 'resolved', 'closed'));

ALTER TABLE public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_category_check;

ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_category_check
  CHECK (category IN (
    'general',
    'booking',
    'verification',
    'quotation',
    'account',
    'escalation',
    'booking_issue',
    'payment_issue',
    'professional_service_issue',
    'customer_account_issue',
    'business_account_issue',
    'bank_withdrawal_issue',
    'technical_issue',
    'verification_issue',
    'other_enquiry'
  ));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'support_tickets_account_type_check') THEN
    ALTER TABLE public.support_tickets
      ADD CONSTRAINT support_tickets_account_type_check
      CHECK (account_type IS NULL OR account_type IN ('customer', 'professional', 'business_employer', 'visitor'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_support_tickets_status_created
  ON public.support_tickets (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_tickets_booking_ref
  ON public.support_tickets (booking_reference)
  WHERE booking_reference IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_support_tickets_tx_ref
  ON public.support_tickets (transaction_reference)
  WHERE transaction_reference IS NOT NULL;

-- Ensure RLS protects customer support enquiries strictly
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_tickets_select_own_or_admin ON public.support_tickets;
CREATE POLICY support_tickets_select_own_or_admin
  ON public.support_tickets
  FOR SELECT
  USING (
    (user_id IS NOT NULL AND user_id = auth.uid())
    OR public.admin_has_permission('disputes_support', 'read')
    OR public.is_admin()
  );
