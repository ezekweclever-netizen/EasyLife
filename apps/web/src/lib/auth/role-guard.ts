/**
 * Authoritative One Account = One Primary Role Server Guard
 *
 * Enforces strict role separation across protected routes, API route handlers,
 * and Server Actions using the authoritative `public.profiles.primary_role` column.
 */

import type { PrimaryAccountRole } from "@easylife/shared-types";
import { getAuthenticatedUser, type AuthenticatedUser } from "@/lib/auth/session";
import { supabaseAdminFetch } from "@/lib/supabase/admin";

export const PRIMARY_ACCOUNT_ROLES: readonly PrimaryAccountRole[] = [
  "customer",
  "professional",
  "business",
  "employer",
  "admin",
] as const;

export interface AuthoritativeProfile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  primary_role: PrimaryAccountRole;
  is_active: boolean;
  is_suspended: boolean;
  deleted_at: string | null;
}

export type RoleGuardResult =
  | {
      ok: true;
      user: AuthenticatedUser;
      accessToken: string;
      role: PrimaryAccountRole;
      profile: AuthoritativeProfile;
      dashboardPath: string;
    }
  | {
      ok: false;
      reason: "unauthenticated" | "suspended" | "forbidden";
      user?: AuthenticatedUser;
      role?: PrimaryAccountRole;
      redirectPath: string;
      message: string;
    };

export function normalizePrimaryRole(rawRole: string | null | undefined): PrimaryAccountRole {
  if (rawRole === "admin" || rawRole === "moderator") return "admin";
  if (rawRole === "professional") return "professional";
  if (
    rawRole === "business" ||
    rawRole === "business_client" ||
    rawRole === "employer" ||
    rawRole === "business_employer"
  ) {
    return "business";
  }
  return "customer";
}

export function dashboardPathForRole(role: PrimaryAccountRole): string {
  switch (role) {
    case "admin":
      return "/admin";
    case "professional":
      return "/pro/dashboard";
    case "business":
    case "employer":
      return "/business";
    case "customer":
    default:
      return "/dashboard";
  }
}

export async function getAuthoritativeProfile(
  userId: string
): Promise<AuthoritativeProfile | null> {
  const res = await supabaseAdminFetch<
    Array<{
      id: string;
      email: string;
      full_name: string | null;
      avatar_url: string | null;
      primary_role: string | null;
      is_active: boolean | null;
      is_suspended: boolean | null;
      deleted_at: string | null;
    }>
  >(
    `/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&limit=1&select=id,email,full_name,avatar_url,primary_role,is_active,is_suspended,deleted_at`
  );

  if (!res.ok || !Array.isArray(res.data) || !res.data[0]) {
    return null;
  }

  const row = res.data[0];
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    avatar_url: row.avatar_url,
    primary_role: normalizePrimaryRole(row.primary_role),
    is_active: row.is_active === true,
    is_suspended: Boolean(row.is_suspended),
    deleted_at: row.deleted_at,
  };
}

/**
 * Verifies the caller is authenticated, active, and holds one of the allowed
 * authoritative primary roles. Returns a clean redirect destination when denied.
 */
export async function requirePrimaryRole(
  allowedRoles: readonly PrimaryAccountRole[],
  loginNextPath?: string
): Promise<RoleGuardResult> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    const nextSuffix = loginNextPath ? `?next=${encodeURIComponent(loginNextPath)}` : "";
    return {
      ok: false,
      reason: "unauthenticated",
      redirectPath: `/login${nextSuffix}`,
      message: "Authentication required. Please sign in to continue.",
    };
  }

  const profile = await getAuthoritativeProfile(auth.user.id);
  if (!profile || !profile.is_active || profile.is_suspended || profile.deleted_at) {
    return {
      ok: false,
      reason: "suspended",
      user: auth.user,
      redirectPath: "/login",
      message: "Your account is inactive or suspended. Please contact EasyLife support.",
    };
  }

  const role = profile.primary_role;
  const dashboardPath = dashboardPathForRole(role);

  if (!allowedRoles.includes(role)) {
    return {
      ok: false,
      reason: "forbidden",
      user: auth.user,
      role,
      redirectPath: dashboardPath,
      message: `Access restricted: your account holds the "${role}" primary role and cannot access this area.`,
    };
  }

  return {
    ok: true,
    user: auth.user,
    accessToken: auth.accessToken,
    role,
    profile,
    dashboardPath,
  };
}
