-- ============================================================================
-- EasyLife Fix: PostgREST v12+ Service-Role JWT Claims Auth Check
--
-- Root Cause:
-- PostgREST v12+ (Supabase Cloud) sets `request.jwt.claims` (JSON) instead of
-- the deprecated individual GUC `request.jwt.claim.role`. Supabase's built-in
-- `auth.role()` checks BOTH `request.jwt.claim.role` and
-- `request.jwt.claims::jsonb ->> 'role'`.
--
-- Six live helper / financial functions checked only
-- `current_setting('request.jwt.claim.role', true) = 'service_role'`, causing
-- server-side `supabaseAdminFetch` calls to `rpc/get_platform_financial_summary`
-- (and other backend finance RPCs) to fail with:
--   P0001: "Unauthorised access to platform financial summary."
-- which triggered the Admin Operations Console Error on `/admin/finance`.
--
-- Fix:
-- Replace `current_setting('request.jwt.claim.role', true) = 'service_role'`
-- with `auth.role() = 'service_role'` in all 6 functions while preserving 100%
-- of existing admin, moderator, and RBAC permission checks for user sessions.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_finance_backend_caller()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
BEGIN
  IF auth.role() = 'service_role' THEN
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

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_acct_status TEXT;
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN true;
  END IF;

  IF v_uid IS NULL AND SESSION_USER IN ('postgres', 'supabase_admin') THEN
    RETURN true;
  END IF;

  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE p.id = v_uid
      AND p.primary_role = 'admin'
      AND p.is_active = true
      AND p.is_suspended = false
      AND p.deleted_at IS NULL
      AND ur.role = 'admin'
      AND ur.is_active = true
      AND ur.revoked_at IS NULL
  ) THEN
    RETURN false;
  END IF;

  SELECT status INTO v_acct_status
  FROM public.admin_accounts
  WHERE user_id = v_uid
  LIMIT 1;

  IF v_acct_status IS NOT NULL AND v_acct_status <> 'active' THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_moderator()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN true;
  END IF;

  IF auth.uid() IS NULL AND SESSION_USER IN ('postgres', 'supabase_admin') THEN
    RETURN true;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE p.id = auth.uid()
      AND p.is_active = true
      AND p.is_suspended = false
      AND p.deleted_at IS NULL
      AND ur.role IN ('admin', 'moderator')
      AND ur.is_active = true
      AND ur.revoked_at IS NULL
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN true;
  END IF;

  IF p_user_id IS NULL AND SESSION_USER IN ('postgres', 'supabase_admin') THEN
    RETURN true;
  END IF;

  RETURN public.get_admin_role(p_user_id) = 'super_admin';
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_has_permission(
  p_section TEXT,
  p_action TEXT,
  p_user_id UUID DEFAULT auth.uid()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_acct RECORD;
  v_override TEXT;
BEGIN
  IF auth.role() = 'service_role' THEN
    RETURN true;
  END IF;

  IF p_user_id IS NULL AND SESSION_USER IN ('postgres', 'supabase_admin') THEN
    RETURN true;
  END IF;

  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT aa.id, aa.admin_role INTO v_acct
  FROM public.admin_accounts aa
  JOIN public.profiles p ON p.id = aa.user_id
  JOIN public.user_roles ur ON ur.user_id = p.id AND ur.role = 'admin' AND ur.is_active = true AND ur.revoked_at IS NULL
  WHERE aa.user_id = p_user_id
    AND aa.status = 'active'
    AND p.primary_role = 'admin'
    AND p.is_active = true
    AND p.is_suspended = false
    AND p.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT acp.effect INTO v_override
  FROM public.admin_custom_permissions acp
  WHERE acp.admin_account_id = v_acct.id
    AND acp.section = p_section
    AND acp.action = p_action
  LIMIT 1;

  IF v_override = 'allow' THEN
    RETURN true;
  ELSIF v_override = 'deny' THEN
    RETURN false;
  END IF;

  RETURN public.admin_default_role_has_permission(v_acct.admin_role, p_section, p_action);
END;
$$;

CREATE OR REPLACE FUNCTION public.finance_approve_operating_expense(
  p_expense_id UUID,
  p_actor_user_id UUID DEFAULT NULL::UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_exp public.financial_expenses%ROWTYPE;
  v_ledger_id UUID;
BEGIN
  IF NOT (
    auth.role() = 'service_role'
    OR (auth.uid() IS NULL AND SESSION_USER IN ('postgres', 'supabase_admin'))
    OR public.admin_has_permission('expenses', 'approve')
    OR public.admin_has_permission('expenses', 'edit')
  ) THEN
    RAISE EXCEPTION 'Unauthorised to approve operating expenses.';
  END IF;

  SELECT * INTO v_exp
  FROM public.financial_expenses
  WHERE id = p_expense_id
  FOR UPDATE;

  IF v_exp.id IS NULL THEN
    RAISE EXCEPTION 'Operating expense % not found.', p_expense_id;
  END IF;

  IF v_exp.ledger_entry_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'expense_id', v_exp.id,
      'ledger_entry_id', v_exp.ledger_entry_id
    );
  END IF;

  INSERT INTO public.financial_ledger_entries (
    entry_code, transaction_reference, user_id, source_entity_type, source_entity_id,
    account_bucket, revenue_stream, entry_type, direction, amount_kobo, currency_code,
    status, source_event, description, idempotency_key, actor_user_id, metadata
  ) VALUES (
    public.generate_financial_entry_code('EL-LED'),
    v_exp.reference_code,
    v_exp.recorded_by,
    'expense',
    v_exp.id,
    'platform_operating_expense',
    'operating_expense',
    'operating_expense',
    'debit',
    v_exp.amount_kobo,
    'NGN',
    'posted',
    'expense.approved',
    'Operating expense (' || v_exp.category || '): ' || v_exp.title,
    'expense_post:' || v_exp.id::text,
    COALESCE(p_actor_user_id, auth.uid()),
    jsonb_build_object('vendor_name', v_exp.vendor_name, 'expense_date', v_exp.expense_date)
  ) RETURNING id INTO v_ledger_id;

  UPDATE public.financial_expenses
  SET
    status = 'approved',
    approved_by = COALESCE(p_actor_user_id, auth.uid()),
    approved_at = now(),
    ledger_entry_id = v_ledger_id,
    updated_at = now()
  WHERE id = v_exp.id;

  INSERT INTO public.audit_logs (
    actor_user_id, actor_role, action, entity_type, entity_id, new_values
  ) VALUES (
    COALESCE(p_actor_user_id, auth.uid()), 'admin', 'finance.expense_approved', 'financial_expense', v_exp.id::text,
    jsonb_build_object(
      'reference_code', v_exp.reference_code,
      'title', v_exp.title,
      'category', v_exp.category,
      'amount_kobo', v_exp.amount_kobo,
      'ledger_entry_id', v_ledger_id
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'expense_id', v_exp.id,
    'ledger_entry_id', v_ledger_id
  );
END;
$$;
