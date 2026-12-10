-- ============================================================================
-- EasyLife Multi-Administrator Management & Permission System — Stage 3
--
-- Unified RBAC & Custom Permissions powering the ENTIRE EasyLife platform
-- (including Revenue & Monetisation Management and Professional Wallet admin).
--
-- Features:
-- 1. Multiple independent administrator accounts (admin_accounts)
-- 2. Six structured roles: super_admin, finance_admin, operations_admin,
--    support_admin, content_marketing_admin, view_only_admin
-- 3. Granular per-section x per-action custom permission overrides
-- 4. Secure hashed single-use invitation workflow (admin_invitations)
-- 5. Multi-Super-Admin continuity & anti-self-elevation database triggers
-- 6. Immutable audit_logs enforcement trigger
-- 7. Unified SQL permission checks wired into Stage 2 financial RPCs & RLS
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ADMINISTRATOR ACCOUNTS, CUSTOM PERMISSIONS & INVITATIONS TABLES
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.admin_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_code TEXT NOT NULL UNIQUE,
  user_id UUID UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE CHECK (email = lower(trim(email))),
  phone TEXT,
  department TEXT,
  admin_role TEXT NOT NULL CHECK (admin_role IN (
    'super_admin',
    'finance_admin',
    'operations_admin',
    'support_admin',
    'content_marketing_admin',
    'view_only_admin'
  )),
  status TEXT NOT NULL DEFAULT 'pending_invitation' CHECK (status IN (
    'active',
    'pending_invitation',
    'suspended',
    'deactivated'
  )),
  invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  invited_at TIMESTAMPTZ,
  activated_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  last_login_ip TEXT,
  suspended_at TIMESTAMPTZ,
  suspended_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  suspension_reason TEXT,
  deactivated_at TIMESTAMPTZ,
  deactivated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  deactivation_reason TEXT,
  mfa_enforced BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_accounts_status_role
  ON public.admin_accounts (status, admin_role);

CREATE INDEX IF NOT EXISTS idx_admin_accounts_user_id
  ON public.admin_accounts (user_id)
  WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.admin_custom_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_account_id UUID NOT NULL REFERENCES public.admin_accounts(id) ON DELETE CASCADE,
  section TEXT NOT NULL CHECK (section IN (
    'overview',
    'administrators',
    'users',
    'professionals',
    'businesses',
    'bookings',
    'services_catalogue',
    'jobs',
    'verifications',
    'disputes_support',
    'content_marketing',
    'revenue_controls',
    'finance_transactions',
    'refunds',
    'wallets_payouts',
    'expenses',
    'financial_reports',
    'subscriptions',
    'notifications',
    'settings',
    'audit_logs'
  )),
  action TEXT NOT NULL CHECK (action IN (
    'read',
    'create',
    'edit',
    'delete',
    'approve',
    'export',
    'financial_execute'
  )),
  effect TEXT NOT NULL CHECK (effect IN ('allow', 'deny')),
  granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (admin_account_id, section, action)
);

CREATE INDEX IF NOT EXISTS idx_admin_custom_perms_account
  ON public.admin_custom_permissions (admin_account_id);

CREATE TABLE IF NOT EXISTS public.admin_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_account_id UUID NOT NULL REFERENCES public.admin_accounts(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (email = lower(trim(email))),
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  invited_role TEXT NOT NULL CHECK (invited_role IN (
    'super_admin',
    'finance_admin',
    'operations_admin',
    'support_admin',
    'content_marketing_admin',
    'view_only_admin'
  )),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending',
    'accepted',
    'revoked',
    'expired'
  )),
  invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '72 hours'),
  accepted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  email_delivery_status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_invitations_account_status
  ON public.admin_invitations (admin_account_id, status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. BACKFILL EXISTING ACTIVE ADMINISTRATORS AS SUPER ADMINISTRATORS
--    (Zero hardcoded emails; preserves existing admin access seamlessly)
-- ----------------------------------------------------------------------------

INSERT INTO public.admin_accounts (
  admin_code,
  user_id,
  full_name,
  email,
  phone,
  admin_role,
  status,
  activated_at,
  last_login_at
)
SELECT
  'EL-ADM-' || to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || upper(substr(replace(p.id::text, '-', ''), 1, 6)),
  p.id,
  COALESCE(NULLIF(trim(p.full_name), ''), split_part(p.email, '@', 1)),
  lower(trim(p.email)),
  p.phone,
  'super_admin',
  'active',
  COALESCE(p.created_at, now()),
  p.last_sign_in_at
FROM public.profiles p
JOIN public.user_roles ur
  ON ur.user_id = p.id
 AND ur.role = 'admin'
 AND ur.is_active = true
 AND ur.revoked_at IS NULL
WHERE p.primary_role = 'admin'
  AND p.is_active = true
  AND p.is_suspended = false
  AND p.deleted_at IS NULL
ON CONFLICT (user_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. SECURITY TRIGGERS: MULTI-SUPER-ADMIN CONTINUITY, ANTI-SELF-ELEVATION &
--    IMMUTABLE AUDIT LOGS
-- ----------------------------------------------------------------------------

-- 3a. Prevent deleting, suspending, deactivating, or demoting the LAST active Super Administrator
CREATE OR REPLACE FUNCTION public.guard_last_super_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE
  v_remaining_supers INTEGER := 0;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.admin_role = 'super_admin' AND OLD.status = 'active' THEN
      SELECT COUNT(*) INTO v_remaining_supers
      FROM public.admin_accounts
      WHERE admin_role = 'super_admin'
        AND status = 'active'
        AND id <> OLD.id;

      IF v_remaining_supers = 0 THEN
        RAISE EXCEPTION 'Cannot remove the last active Super Administrator. Promote another active Super Administrator first.';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.admin_role = 'super_admin' AND OLD.status = 'active'
       AND (NEW.admin_role <> 'super_admin' OR NEW.status <> 'active') THEN
      SELECT COUNT(*) INTO v_remaining_supers
      FROM public.admin_accounts
      WHERE admin_role = 'super_admin'
        AND status = 'active'
        AND id <> OLD.id;

      IF v_remaining_supers = 0 THEN
        RAISE EXCEPTION 'Cannot demote, suspend, or deactivate the last active Super Administrator. Promote another active Super Administrator first.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_last_super_admin ON public.admin_accounts;
CREATE TRIGGER trg_guard_last_super_admin
  BEFORE UPDATE OR DELETE ON public.admin_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_last_super_admin();

-- 3b. Prevent self-elevation on admin_accounts (role or status changes to own account)
CREATE OR REPLACE FUNCTION public.prevent_admin_self_elevation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_actor UUID := COALESCE(
    NULLIF(current_setting('easylife.actor_user_id', true), '')::uuid,
    auth.uid()
  );
BEGIN
  IF v_actor IS NOT NULL AND OLD.user_id IS NOT NULL AND OLD.user_id = v_actor THEN
    IF NEW.admin_role IS DISTINCT FROM OLD.admin_role THEN
      RAISE EXCEPTION 'Administrators cannot change or elevate their own role.';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Administrators cannot change their own account status.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_admin_self_elevation ON public.admin_accounts;
CREATE TRIGGER trg_prevent_admin_self_elevation
  BEFORE UPDATE ON public.admin_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_admin_self_elevation();

-- 3c. Prevent self-modification of custom permissions
CREATE OR REPLACE FUNCTION public.prevent_admin_self_permission_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_actor UUID := COALESCE(
    NULLIF(current_setting('easylife.actor_user_id', true), '')::uuid,
    auth.uid()
  );
  v_target_account_id UUID := COALESCE(NEW.admin_account_id, OLD.admin_account_id);
  v_target_user_id UUID;
BEGIN
  IF v_actor IS NOT NULL AND v_target_account_id IS NOT NULL THEN
    SELECT user_id INTO v_target_user_id
    FROM public.admin_accounts
    WHERE id = v_target_account_id;

    IF v_target_user_id IS NOT NULL AND v_target_user_id = v_actor THEN
      RAISE EXCEPTION 'Administrators cannot modify their own custom permissions.';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_admin_self_permission_change ON public.admin_custom_permissions;
CREATE TRIGGER trg_prevent_admin_self_permission_change
  BEFORE INSERT OR UPDATE OR DELETE ON public.admin_custom_permissions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_admin_self_permission_change();

-- 3d. Enforce audit_logs immutability so NO administrator can alter or delete audit history
CREATE OR REPLACE FUNCTION public.prevent_audit_logs_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are immutable and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_audit_logs_mutation ON public.audit_logs;
CREATE TRIGGER trg_prevent_audit_logs_mutation
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_logs_mutation();

-- ----------------------------------------------------------------------------
-- 4. AUTHORITATIVE SQL RBAC & PERMISSION RESOLVER FUNCTIONS
-- ----------------------------------------------------------------------------

-- 4a. Default least-privilege role permission matrix (mirrors TypeScript matrix)
CREATE OR REPLACE FUNCTION public.admin_default_role_has_permission(
  p_role TEXT,
  p_section TEXT,
  p_action TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $$
BEGIN
  IF p_role = 'super_admin' THEN
    RETURN true;
  END IF;

  IF p_role = 'finance_admin' THEN
    RETURN (
      (p_section = 'overview' AND p_action = 'read')
      OR (p_section = 'finance_transactions' AND p_action IN ('read', 'export'))
      OR (p_section = 'refunds' AND p_action IN ('read', 'approve', 'export'))
      OR (p_section = 'wallets_payouts' AND p_action IN ('read', 'approve', 'export'))
      OR (p_section = 'expenses' AND p_action IN ('read', 'create', 'edit', 'export'))
      OR (p_section = 'financial_reports' AND p_action IN ('read', 'export'))
      OR (p_section = 'subscriptions' AND p_action IN ('read', 'export'))
      OR (p_section = 'verifications' AND p_action = 'read')
      OR (p_section = 'bookings' AND p_action = 'read')
      OR (p_section = 'audit_logs' AND p_action = 'read')
    );
  END IF;

  IF p_role = 'operations_admin' THEN
    RETURN (
      (p_section = 'overview' AND p_action = 'read')
      OR (p_section = 'bookings' AND p_action IN ('read', 'edit', 'approve'))
      OR (p_section = 'professionals' AND p_action IN ('read', 'edit', 'approve'))
      OR (p_section = 'businesses' AND p_action IN ('read', 'edit', 'approve'))
      OR (p_section = 'verifications' AND p_action IN ('read', 'approve', 'edit'))
      OR (p_section = 'services_catalogue' AND p_action IN ('read', 'create', 'edit'))
      OR (p_section = 'jobs' AND p_action IN ('read', 'edit', 'approve'))
      OR (p_section = 'subscriptions' AND p_action = 'read')
      OR (p_section = 'content_marketing' AND p_action IN ('read', 'approve'))
      OR (p_section = 'disputes_support' AND p_action IN ('read', 'edit'))
      OR (p_section = 'notifications' AND p_action IN ('read', 'create'))
      OR (p_section = 'users' AND p_action = 'read')
    );
  END IF;

  IF p_role = 'support_admin' THEN
    RETURN (
      (p_section = 'overview' AND p_action = 'read')
      OR (p_section = 'users' AND p_action = 'read')
      OR (p_section = 'professionals' AND p_action = 'read')
      OR (p_section = 'businesses' AND p_action = 'read')
      OR (p_section = 'bookings' AND p_action = 'read')
      OR (p_section = 'disputes_support' AND p_action IN ('read', 'create', 'edit'))
      OR (p_section = 'notifications' AND p_action IN ('read', 'create'))
    );
  END IF;

  IF p_role = 'content_marketing_admin' THEN
    RETURN (
      (p_section = 'overview' AND p_action = 'read')
      OR (p_section = 'content_marketing' AND p_action IN ('read', 'create', 'edit', 'approve'))
      OR (p_section = 'services_catalogue' AND p_action IN ('read', 'edit'))
      OR (p_section = 'businesses' AND p_action = 'read')
      OR (p_section = 'jobs' AND p_action = 'read')
      OR (p_section = 'notifications' AND p_action IN ('read', 'create'))
    );
  END IF;

  IF p_role = 'view_only_admin' THEN
    RETURN (
      p_action = 'read'
      AND p_section IN (
        'overview',
        'users',
        'professionals',
        'businesses',
        'bookings',
        'services_catalogue',
        'jobs',
        'verifications',
        'disputes_support',
        'content_marketing',
        'financial_reports'
      )
    );
  END IF;

  RETURN false;
END;
$$;

-- 4b. Update public.is_admin() so suspended/deactivated admin_accounts are IMMEDIATELY blocked everywhere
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
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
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

  -- If an admin_accounts record exists, it MUST be active!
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

-- 4c. Resolve active admin_role for any user
CREATE OR REPLACE FUNCTION public.get_admin_role(p_user_id UUID DEFAULT auth.uid())
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT aa.admin_role INTO v_role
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

  RETURN v_role;
END;
$$;

-- 4d. Check Super Administrator status
CREATE OR REPLACE FUNCTION public.is_super_admin(p_user_id UUID DEFAULT auth.uid())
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

  IF p_user_id IS NULL AND SESSION_USER IN ('postgres', 'supabase_admin') THEN
    RETURN true;
  END IF;

  RETURN public.get_admin_role(p_user_id) = 'super_admin';
END;
$$;

-- 4e. Authoritative granular permission checker (role defaults + custom allow/deny overrides)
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
  IF current_setting('request.jwt.claim.role', true) = 'service_role' THEN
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

  -- Check custom override first (explicit allow or deny)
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

  -- Fall back to least-privilege role default
  RETURN public.admin_default_role_has_permission(v_acct.admin_role, p_section, p_action);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. WIRE GRANULAR RBAC INTO STAGE 2 FINANCIAL RPCs & TABLES
--    (ONE unified permission system across Revenue & Professional Wallet!)
-- ----------------------------------------------------------------------------

-- Update get_platform_financial_summary to require finance_transactions:read OR financial_reports:read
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
  IF NOT (
    current_setting('request.jwt.claim.role', true) = 'service_role'
    OR (auth.uid() IS NULL AND SESSION_USER IN ('postgres', 'supabase_admin'))
    OR public.admin_has_permission('finance_transactions', 'read')
    OR public.admin_has_permission('financial_reports', 'read')
  ) THEN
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

-- Tighten RLS on Stage 2 sensitive finance tables to respect granular RBAC!
DROP POLICY IF EXISTS financial_expenses_select_admin_only ON public.financial_expenses;
CREATE POLICY financial_expenses_select_admin_only
  ON public.financial_expenses
  FOR SELECT
  USING (public.admin_has_permission('expenses', 'read'));

DROP POLICY IF EXISTS fin_reconciliation_select_admin_only ON public.financial_reconciliation_records;
CREATE POLICY fin_reconciliation_select_admin_only
  ON public.financial_reconciliation_records
  FOR SELECT
  USING (
    public.admin_has_permission('finance_transactions', 'read')
    OR public.admin_has_permission('wallets_payouts', 'read')
  );

DROP POLICY IF EXISTS financial_ledger_select_pro_wallet_or_admin ON public.financial_ledger_entries;
CREATE POLICY financial_ledger_select_pro_wallet_or_admin
  ON public.financial_ledger_entries
  FOR SELECT
  USING (
    public.admin_has_permission('finance_transactions', 'read')
    OR public.admin_has_permission('wallets_payouts', 'read')
    OR public.admin_has_permission('financial_reports', 'read')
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

-- ----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY FOR ADMIN MANAGEMENT TABLES
-- ----------------------------------------------------------------------------

ALTER TABLE public.admin_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_accounts_select_own_or_permitted ON public.admin_accounts;
CREATE POLICY admin_accounts_select_own_or_permitted
  ON public.admin_accounts
  FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.admin_has_permission('administrators', 'read')
  );

ALTER TABLE public.admin_custom_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_custom_perms_select_own_or_permitted ON public.admin_custom_permissions;
CREATE POLICY admin_custom_perms_select_own_or_permitted
  ON public.admin_custom_permissions
  FOR SELECT
  USING (
    public.admin_has_permission('administrators', 'read')
    OR EXISTS (
      SELECT 1 FROM public.admin_accounts aa
      WHERE aa.id = admin_custom_permissions.admin_account_id
        AND aa.user_id = auth.uid()
    )
  );

ALTER TABLE public.admin_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_invitations_select_permitted ON public.admin_invitations;
CREATE POLICY admin_invitations_select_permitted
  ON public.admin_invitations
  FOR SELECT
  USING (public.admin_has_permission('administrators', 'read'));
