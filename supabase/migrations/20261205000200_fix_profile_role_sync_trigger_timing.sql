-- ============================================================================
-- Migration: 20261205000200_fix_profile_role_sync_trigger_timing.sql
-- Fix: Separate BEFORE UPDATE role immutability guard from AFTER UPDATE
--      user_roles synchronization so legitimate service_role/admin primary_role
--      updates (e.g. fresh Google OAuth signup role assignment) do not collide
--      with enforce_single_primary_role_on_user_roles reading the pre-update row.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.enforce_single_primary_role_on_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_caller_uid uuid := auth.uid();
  v_is_service boolean := (
    session_user IN ('postgres', 'supabase_admin')
    OR COALESCE(auth.role(), '') = 'service_role'
  );
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.primary_role IS DISTINCT FROM OLD.primary_role THEN
    IF v_caller_uid IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'PRIMARY_ROLE_IMMUTABLE: Users cannot modify their own primary role. One account may hold only one primary role.';
    END IF;

    IF v_caller_uid IS NULL AND NOT v_is_service THEN
      RAISE EXCEPTION 'PRIMARY_ROLE_IMMUTABLE: Unauthorised primary role modification.';
    END IF;

    IF OLD.primary_role = 'admin'::public.user_role AND NEW.primary_role <> 'admin'::public.user_role AND NOT v_is_service THEN
      RAISE EXCEPTION 'ADMIN_ROLE_EXCLUSIVE: Cannot downgrade an Admin account primary_role directly.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_user_roles_after_profile_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.primary_role IS DISTINCT FROM OLD.primary_role THEN
    UPDATE public.user_roles
    SET is_active = false,
        revoked_at = COALESCE(revoked_at, now())
    WHERE user_id = NEW.id
      AND is_active = true
      AND revoked_at IS NULL
      AND role <> NEW.primary_role
      AND role IN (
        'customer'::public.user_role,
        'professional'::public.user_role,
        'business'::public.user_role,
        'employer'::public.user_role,
        'admin'::public.user_role
      );

    INSERT INTO public.user_roles (user_id, role, is_active, revoked_at)
    VALUES (NEW.id, NEW.primary_role, true, NULL)
    ON CONFLICT (user_id, role) DO UPDATE SET
      is_active = true,
      revoked_at = NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_sync_user_roles ON public.profiles;
CREATE TRIGGER trg_profiles_sync_user_roles
  AFTER UPDATE OF primary_role ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_user_roles_after_profile_role_change();

COMMIT;

NOTIFY pgrst, 'reload schema';
