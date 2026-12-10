/**
 * Server-only Administrator Verification, Multi-Admin RBAC & Role Resolution Helpers.
 * Ensures only active verified administrators with required granular permissions
 * can access /admin routes or execute privileged administrative APIs & Server Actions.
 */

import { getAuthenticatedUser, type AuthenticatedUser } from "@/lib/auth/session";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";
import {
  buildResolvedPermissionMatrix,
  evaluateAdminPermission,
  isValidAdminRole,
  type AdminAccountStatus,
  type AdminPermissionAction,
  type AdminPermissionSection,
  type AdminRole,
  type CustomPermissionOverride,
  type ResolvedPermissionMatrix,
} from "./admin-permissions";

export interface AdminCheckResult {
  ok: true;
  user: AuthenticatedUser;
  accessToken: string;
  fullName: string;
  adminAccountId: string | null;
  adminCode: string | null;
  adminRole: AdminRole;
  adminStatus: AdminAccountStatus;
  customPermissions: CustomPermissionOverride[];
  permissions: ResolvedPermissionMatrix;
}

export interface AdminCheckFailure {
  ok: false;
  reason: "unauthenticated" | "forbidden" | "suspended" | "deactivated" | "pending_invitation";
  user?: AuthenticatedUser;
  message?: string;
}

/**
 * Verifies that the current caller has an active authenticated Supabase session,
 * holds active `admin` role in `profiles` & `user_roles`, AND has an `active`
 * record in `public.admin_accounts` (if present). Resolves full RBAC permissions.
 */
export async function verifyAdminSession(): Promise<AdminCheckResult | AdminCheckFailure> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, reason: "unauthenticated", message: "Administrator authentication required." };
  }

  const [profileRes, roleRes, adminAcctRes] = await Promise.all([
    supabaseAdminFetch<
      Array<{
        id: string;
        full_name: string | null;
        primary_role: string | null;
        is_active: boolean | null;
        is_suspended: boolean;
        deleted_at: string | null;
      }>
    >(
      `/rest/v1/profiles?id=eq.${auth.user.id}&limit=1&select=id,full_name,primary_role,is_active,is_suspended,deleted_at`
    ),
    supabaseAdminFetch<Array<{ role: string; is_active: boolean; revoked_at: string | null }>>(
      `/rest/v1/user_roles?user_id=eq.${auth.user.id}&role=eq.admin&is_active=eq.true&revoked_at=is.null&limit=1&select=role,is_active,revoked_at`
    ),
    supabaseAdminFetch<
      Array<{
        id: string;
        admin_code: string;
        full_name: string;
        admin_role: string;
        status: AdminAccountStatus;
        last_login_at: string | null;
      }>
    >(
      `/rest/v1/admin_accounts?user_id=eq.${auth.user.id}&limit=1&select=id,admin_code,full_name,admin_role,status,last_login_at`
    ),
  ]);

  const profile =
    profileRes.ok && Array.isArray(profileRes.data) && profileRes.data.length > 0
      ? profileRes.data[0]
      : null;

  const hasAdminRoleRecord =
    roleRes.ok &&
    Array.isArray(roleRes.data) &&
    roleRes.data.some((r) => r.role === "admin" && r.is_active === true && r.revoked_at === null);

  const adminAcct =
    adminAcctRes.ok && Array.isArray(adminAcctRes.data) && adminAcctRes.data.length > 0
      ? adminAcctRes.data[0]
      : null;

  // Explicit status rejections for suspended / deactivated / pending invitation admins
  if (adminAcct && adminAcct.status !== "active") {
    return {
      ok: false,
      reason: adminAcct.status,
      user: auth.user,
      message:
        adminAcct.status === "suspended"
          ? "Your administrator account has been suspended."
          : adminAcct.status === "deactivated"
            ? "Your administrator access has been revoked."
            : "Your administrator invitation has not been activated yet.",
    };
  }

  const isActive = profile?.is_active === true;
  const isSuspended = Boolean(profile?.is_suspended);
  const isDeleted = Boolean(profile?.deleted_at);
  const isAdmin =
    Boolean(profile) &&
    isActive &&
    !isSuspended &&
    !isDeleted &&
    hasAdminRoleRecord &&
    profile?.primary_role === "admin";

  if (!isAdmin) {
    return {
      ok: false,
      reason: isSuspended ? "suspended" : "forbidden",
      user: auth.user,
      message: "Administrator privileges are required.",
    };
  }

  const adminRole: AdminRole =
    adminAcct && isValidAdminRole(adminAcct.admin_role) ? adminAcct.admin_role : "super_admin";

  // Load granular custom permission overrides
  let customPermissions: CustomPermissionOverride[] = [];
  if (adminAcct?.id) {
    const permsRes = await supabaseAdminFetch<CustomPermissionOverride[]>(
      `/rest/v1/admin_custom_permissions?admin_account_id=eq.${encodeURIComponent(adminAcct.id)}&select=section,action,effect,reason`
    );
    if (permsRes.ok && Array.isArray(permsRes.data)) {
      customPermissions = permsRes.data;
    }

    // Track last_login_at (throttled to avoid unnecessary writes on every request)
    const lastLoginMs = adminAcct.last_login_at ? Date.parse(adminAcct.last_login_at) : 0;
    if (!lastLoginMs || Date.now() - lastLoginMs > 15 * 60 * 1000) {
      void supabaseAdminFetch(
        `/rest/v1/admin_accounts?id=eq.${encodeURIComponent(adminAcct.id)}`,
        {
          method: "PATCH",
          body: { last_login_at: new Date().toISOString(), updated_at: new Date().toISOString() },
        }
      );
    }
  }

  const permissions = buildResolvedPermissionMatrix(adminRole, customPermissions);

  return {
    ok: true,
    user: auth.user,
    accessToken: auth.accessToken,
    fullName:
      adminAcct?.full_name ||
      profile?.full_name ||
      auth.user.email?.split("@")[0]?.toUpperCase() ||
      "Platform Administrator",
    adminAccountId: adminAcct?.id ?? null,
    adminCode: adminAcct?.admin_code ?? null,
    adminRole,
    adminStatus: adminAcct?.status ?? "active",
    customPermissions,
    permissions,
  };
}

/**
 * Server-side permission gate for sensitive API routes, Server Actions, and Admin Pages.
 * NEVER rely on frontend UI hiding alone — always validate permissions here on the server.
 */
export async function requireAdminPermission(
  section: AdminPermissionSection,
  action: AdminPermissionAction
): Promise<
  | { ok: true; admin: AdminCheckResult }
  | { ok: false; status: 401 | 403; message: string; reason: string }
> {
  const session = await verifyAdminSession();
  if (!session.ok) {
    return {
      ok: false,
      status: session.reason === "unauthenticated" ? 401 : 403,
      reason: session.reason,
      message: session.message || "Administrator authentication required.",
    };
  }

  const allowed = evaluateAdminPermission(
    session.adminRole,
    session.customPermissions,
    section,
    action
  );

  if (!allowed) {
    return {
      ok: false,
      status: 403,
      reason: "insufficient_permission",
      message: `Permission denied: requires '${section}:${action}' capability.`,
    };
  }

  return { ok: true, admin: session };
}

/**
 * Determines the primary destination route for an authenticated user strictly
 * from their single authoritative `profiles.primary_role`.
 */
export async function resolveUserDashboardPath(
  userId: string,
  accessToken?: string
): Promise<string> {
  const config = getSupabasePublicConfig();

  const profileRes =
    config && accessToken
      ? await supabaseFetch<Array<{ primary_role: string | null }>>(
          config,
          `/rest/v1/profiles?id=eq.${userId}&limit=1&select=primary_role`,
          { accessToken }
        )
      : await supabaseAdminFetch<Array<{ primary_role: string | null }>>(
          `/rest/v1/profiles?id=eq.${userId}&limit=1&select=primary_role`
        );

  const primaryRole =
    profileRes.ok && Array.isArray(profileRes.data) && profileRes.data[0]?.primary_role
      ? profileRes.data[0].primary_role
      : null;

  if (primaryRole === "admin" || primaryRole === "moderator") return "/admin";
  if (primaryRole === "professional") return "/pro/dashboard";
  if (primaryRole === "employer") return "/business?tab=jobs";
  if (primaryRole === "business") return "/business";

  return "/dashboard";
}
