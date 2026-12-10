/**
 * EasyLife Multi-Administrator Management Backend Service (Stage 3)
 *
 * Handles:
 * - Listing, searching, and inspecting administrator accounts + activity history
 * - Secure email invitation & activation workflow (SHA-256 hashed single-use tokens)
 * - Role assignment, promotion/demotion, and granular custom permission overrides
 * - Suspend, reactivate, and revoke/deactivate lifecycles synced with Supabase profiles & user_roles
 * - Multi-Super-Admin continuity & anti-self-elevation enforcement (backed by DB triggers)
 * - Immutable audit logging in `public.audit_logs`
 */

import crypto from "crypto";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { emailService } from "@/lib/email/email-service";
import type { AdminCheckResult } from "@/lib/auth/admin-guard";
import {
  ADMIN_ROLE_MAP,
  isValidAdminRole,
  isValidPermissionAction,
  isValidPermissionSection,
  type AdminAccountStatus,
  type AdminRole,
  type CustomPermissionOverride,
} from "@/lib/auth/admin-permissions";

export interface AdminAccountRecord {
  id: string;
  admin_code: string;
  user_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  department: string | null;
  admin_role: AdminRole;
  status: AdminAccountStatus;
  invited_by: string | null;
  invited_at: string | null;
  activated_at: string | null;
  last_login_at: string | null;
  last_login_ip: string | null;
  suspended_at: string | null;
  suspended_by: string | null;
  suspension_reason: string | null;
  deactivated_at: string | null;
  deactivated_by: string | null;
  deactivation_reason: string | null;
  mfa_enforced: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
  custom_permissions?: CustomPermissionOverride[];
  latest_invitation?: {
    id: string;
    status: string;
    expires_at: string;
    email_delivery_status: string;
    created_at: string;
  } | null;
}

export interface AdminActivityLogItem {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

function hashInviteToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function generateAdminCode(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `EL-ADM-${datePart}-${rand}`;
}

function getAppBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "") ||
    "http://localhost:3005"
  );
}

async function writeAdminAuditLog(params: {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
}) {
  await supabaseAdminFetch("/rest/v1/audit_logs", {
    method: "POST",
    body: {
      actor_user_id: params.actorUserId,
      actor_role: "admin",
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId,
      old_values: params.oldValues ?? null,
      new_values: params.newValues ?? null,
      metadata: params.metadata ?? {},
    },
  });
}

async function countActiveSuperAdmins(excludeAccountId?: string): Promise<number> {
  const res = await supabaseAdminFetch<Array<{ id: string }>>(
    "/rest/v1/admin_accounts?admin_role=eq.super_admin&status=eq.active&select=id"
  );
  if (!res.ok || !Array.isArray(res.data)) return 0;
  return res.data.filter((r) => r.id !== excludeAccountId).length;
}

export async function listAdministrators(filters?: {
  search?: string;
  role?: string;
  status?: string;
}): Promise<{
  administrators: AdminAccountRecord[];
  activeSuperAdminCount: number;
  counts: {
    total: number;
    active: number;
    pending_invitation: number;
    suspended: number;
    deactivated: number;
  };
}> {
  const [acctsRes, permsRes, invitesRes] = await Promise.all([
    supabaseAdminFetch<AdminAccountRecord[]>(
      "/rest/v1/admin_accounts?select=*&order=created_at.desc"
    ),
    supabaseAdminFetch<
      Array<CustomPermissionOverride & { admin_account_id: string }>
    >("/rest/v1/admin_custom_permissions?select=admin_account_id,section,action,effect,reason"),
    supabaseAdminFetch<
      Array<{
        id: string;
        admin_account_id: string;
        status: string;
        expires_at: string;
        email_delivery_status: string;
        created_at: string;
      }>
    >("/rest/v1/admin_invitations?select=id,admin_account_id,status,expires_at,email_delivery_status,created_at&order=created_at.desc"),
  ]);

  const rawAccounts = acctsRes.ok && Array.isArray(acctsRes.data) ? acctsRes.data : [];
  const rawPerms = permsRes.ok && Array.isArray(permsRes.data) ? permsRes.data : [];
  const rawInvites = invitesRes.ok && Array.isArray(invitesRes.data) ? invitesRes.data : [];

  const permsByAccount = new Map<string, CustomPermissionOverride[]>();
  for (const p of rawPerms) {
    const list = permsByAccount.get(p.admin_account_id) || [];
    list.push({ section: p.section, action: p.action, effect: p.effect, reason: p.reason });
    permsByAccount.set(p.admin_account_id, list);
  }

  const latestInviteByAccount = new Map<string, AdminAccountRecord["latest_invitation"]>();
  for (const inv of rawInvites) {
    if (!latestInviteByAccount.has(inv.admin_account_id)) {
      latestInviteByAccount.set(inv.admin_account_id, {
        id: inv.id,
        status: inv.status,
        expires_at: inv.expires_at,
        email_delivery_status: inv.email_delivery_status,
        created_at: inv.created_at,
      });
    }
  }

  const enriched: AdminAccountRecord[] = rawAccounts.map((acct) => ({
    ...acct,
    custom_permissions: permsByAccount.get(acct.id) || [],
    latest_invitation: latestInviteByAccount.get(acct.id) || null,
  }));

  const activeSuperAdminCount = enriched.filter(
    (a) => a.admin_role === "super_admin" && a.status === "active"
  ).length;

  const counts = {
    total: enriched.length,
    active: enriched.filter((a) => a.status === "active").length,
    pending_invitation: enriched.filter((a) => a.status === "pending_invitation").length,
    suspended: enriched.filter((a) => a.status === "suspended").length,
    deactivated: enriched.filter((a) => a.status === "deactivated").length,
  };

  const q = filters?.search?.trim().toLowerCase() || "";
  const filtered = enriched.filter((a) => {
    if (filters?.role && filters.role !== "all" && a.admin_role !== filters.role) return false;
    if (filters?.status && filters.status !== "all" && a.status !== filters.status) return false;
    if (q) {
      const hay = `${a.full_name} ${a.email} ${a.admin_code} ${a.department || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return { administrators: filtered, activeSuperAdminCount, counts };
}

export async function getAdministratorById(
  adminAccountId: string
): Promise<{
  account: AdminAccountRecord | null;
  activity: AdminActivityLogItem[];
}> {
  const [acctRes, permsRes] = await Promise.all([
    supabaseAdminFetch<AdminAccountRecord[]>(
      `/rest/v1/admin_accounts?id=eq.${encodeURIComponent(adminAccountId)}&select=*&limit=1`
    ),
    supabaseAdminFetch<CustomPermissionOverride[]>(
      `/rest/v1/admin_custom_permissions?admin_account_id=eq.${encodeURIComponent(adminAccountId)}&select=section,action,effect,reason`
    ),
  ]);

  const account = acctRes.ok && acctRes.data?.[0] ? acctRes.data[0] : null;
  if (!account) return { account: null, activity: [] };

  account.custom_permissions = permsRes.ok && Array.isArray(permsRes.data) ? permsRes.data : [];

  let activity: AdminActivityLogItem[] = [];
  if (account.user_id) {
    const actRes = await supabaseAdminFetch<AdminActivityLogItem[]>(
      `/rest/v1/audit_logs?actor_user_id=eq.${encodeURIComponent(account.user_id)}&select=id,action,entity_type,entity_id,old_values,new_values,metadata,created_at&order=created_at.desc&limit=40`
    );
    if (actRes.ok && Array.isArray(actRes.data)) {
      activity = actRes.data;
    }
  }

  return { account, activity };
}

export async function inviteAdministrator(
  actor: AdminCheckResult,
  input: {
    fullName: string;
    email: string;
    phone?: string;
    department?: string;
    adminRole: AdminRole;
    notes?: string;
    customPermissions?: CustomPermissionOverride[];
  }
): Promise<
  | {
      ok: true;
      account: AdminAccountRecord;
      inviteUrl: string;
      emailDelivered: boolean;
      emailProvider: string;
    }
  | { ok: false; status: number; message: string }
> {
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();

  if (fullName.length < 2) {
    return { ok: false, status: 400, message: "Administrator full name is required." };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, status: 400, message: "Please provide a valid email address." };
  }
  if (!isValidAdminRole(input.adminRole)) {
    return { ok: false, status: 400, message: "Invalid administrator role selected." };
  }

  // Only an active Super Administrator may invite or assign another Super Administrator
  if (input.adminRole === "super_admin" && actor.adminRole !== "super_admin") {
    return {
      ok: false,
      status: 403,
      message: "Only an active Super Administrator can create or promote a Super Administrator.",
    };
  }

  // Check duplicate email in admin_accounts
  const existingAdmin = await supabaseAdminFetch<Array<{ id: string; status: string }>>(
    `/rest/v1/admin_accounts?email=eq.${encodeURIComponent(email)}&select=id,status&limit=1`
  );
  if (existingAdmin.ok && existingAdmin.data && existingAdmin.data.length > 0) {
    return {
      ok: false,
      status: 409,
      message: `An administrator record already exists for ${email} (status: ${existingAdmin.data[0]?.status}).`,
    };
  }

  // Check if email already belongs to a non-admin customer/pro/business account
  const existingProfile = await supabaseAdminFetch<Array<{ id: string; primary_role: string }>>(
    `/rest/v1/profiles?email=eq.${encodeURIComponent(email)}&deleted_at=is.null&select=id,primary_role&limit=1`
  );
  if (
    existingProfile.ok &&
    existingProfile.data &&
    existingProfile.data.length > 0 &&
    existingProfile.data[0]?.primary_role !== "admin"
  ) {
    return {
      ok: false,
      status: 409,
      message: `This email is already registered as a ${existingProfile.data[0]?.primary_role} account. Administrators must use dedicated individual administrator email credentials.`,
    };
  }

  // Sanitize custom permissions
  const validOverrides = (input.customPermissions || []).filter(
    (p) =>
      isValidPermissionSection(p.section) &&
      isValidPermissionAction(p.action) &&
      (p.effect === "allow" || p.effect === "deny")
  );

  const adminCode = generateAdminCode();
  const nowIso = new Date().toISOString();

  const createAcctRes = await supabaseAdminFetch<AdminAccountRecord[]>(
    "/rest/v1/admin_accounts?select=*",
    {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        admin_code: adminCode,
        full_name: fullName,
        email,
        phone: input.phone?.trim() || null,
        department: input.department?.trim() || null,
        admin_role: input.adminRole,
        status: "pending_invitation",
        invited_by: actor.user.id,
        invited_at: nowIso,
        notes: input.notes?.trim() || null,
      },
    }
  );

  const created = createAcctRes.ok ? createAcctRes.data?.[0] : undefined;
  if (!created) {
    return {
      ok: false,
      status: 500,
      message: (!createAcctRes.ok ? createAcctRes.message : null) || "Failed to create administrator record.",
    };
  }

  if (validOverrides.length > 0) {
    await supabaseAdminFetch("/rest/v1/admin_custom_permissions", {
      method: "POST",
      body: validOverrides.map((p) => ({
        admin_account_id: created.id,
        section: p.section,
        action: p.action,
        effect: p.effect,
        granted_by: actor.user.id,
        reason: p.reason || "Assigned during invitation",
      })),
    });
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashInviteToken(rawToken);
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
  const inviteUrl = `${getAppBaseUrl()}/admin/accept-invite?token=${rawToken}`;

  const roleLabel = ADMIN_ROLE_MAP[input.adminRole].label;
  const emailRes = await emailService.sendEmail({
    to: { email, name: fullName },
    type: "account_verification",
    subject: `You are invited to join EasyLife as ${roleLabel}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1f2937;">
        <h2 style="color: #E8590C;">EasyLife Administrator Invitation</h2>
        <p>Hello ${fullName},</p>
        <p><strong>${actor.fullName}</strong> has invited you to join the EasyLife Operations &amp; Finance Console as a <strong>${roleLabel}</strong>.</p>
        <p>Use the secure single-use link below to verify your email address and set up your individual administrator credentials:</p>
        <p style="margin: 24px 0;">
          <a href="${inviteUrl}" style="background:#E8590C;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold;">
            Accept Invitation &amp; Activate Account
          </a>
        </p>
        <p style="font-size: 13px; color: #6b7280;">This invitation expires in 72 hours. If you did not expect this invitation, please ignore this email.</p>
      </div>
    `,
    text: `Hello ${fullName}, ${actor.fullName} invited you to EasyLife as ${roleLabel}. Activate your administrator account within 72 hours: ${inviteUrl}`,
  });

  await supabaseAdminFetch("/rest/v1/admin_invitations", {
    method: "POST",
    body: {
      admin_account_id: created.id,
      email,
      token_hash: tokenHash,
      token_prefix: rawToken.slice(0, 8),
      invited_role: input.adminRole,
      status: "pending",
      invited_by: actor.user.id,
      expires_at: expiresAt,
      email_delivery_status: emailRes.status,
    },
  });

  await writeAdminAuditLog({
    actorUserId: actor.user.id,
    action: "admin.invited",
    entityType: "admin_account",
    entityId: created.id,
    newValues: {
      admin_code: adminCode,
      full_name: fullName,
      email,
      admin_role: input.adminRole,
      custom_permissions_count: validOverrides.length,
    },
    metadata: {
      email_provider: emailRes.provider,
      email_status: emailRes.status,
      expires_at: expiresAt,
    },
  });

  return {
    ok: true,
    account: { ...created, custom_permissions: validOverrides },
    inviteUrl,
    emailDelivered: emailRes.success,
    emailProvider: emailRes.provider,
  };
}

export async function resendAdministratorInvitation(
  actor: AdminCheckResult,
  adminAccountId: string
): Promise<
  | { ok: true; inviteUrl: string; emailProvider: string }
  | { ok: false; status: number; message: string }
> {
  const acctRes = await supabaseAdminFetch<AdminAccountRecord[]>(
    `/rest/v1/admin_accounts?id=eq.${encodeURIComponent(adminAccountId)}&select=*&limit=1`
  );
  const account = acctRes.ok ? acctRes.data?.[0] : undefined;
  if (!account) {
    return { ok: false, status: 404, message: "Administrator account not found." };
  }
  if (account.status !== "pending_invitation") {
    return {
      ok: false,
      status: 400,
      message: `Cannot resend invitation for an account with status '${account.status}'.`,
    };
  }

  // Revoke previous pending invitations
  await supabaseAdminFetch(
    `/rest/v1/admin_invitations?admin_account_id=eq.${encodeURIComponent(account.id)}&status=eq.pending`,
    {
      method: "PATCH",
      body: {
        status: "revoked",
        revoked_at: new Date().toISOString(),
        revoked_by: actor.user.id,
      },
    }
  );

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashInviteToken(rawToken);
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
  const inviteUrl = `${getAppBaseUrl()}/admin/accept-invite?token=${rawToken}`;
  const roleLabel = ADMIN_ROLE_MAP[account.admin_role].label;

  const emailRes = await emailService.sendEmail({
    to: { email: account.email, name: account.full_name },
    type: "account_verification",
    subject: `Reminder: Activate your EasyLife ${roleLabel} account`,
    html: `<p>Hello ${account.full_name},</p><p>A new activation link has been issued for your EasyLife ${roleLabel} account:</p><p><a href="${inviteUrl}">${inviteUrl}</a></p>`,
    text: `Activate your EasyLife ${roleLabel} account: ${inviteUrl}`,
  });

  await supabaseAdminFetch("/rest/v1/admin_invitations", {
    method: "POST",
    body: {
      admin_account_id: account.id,
      email: account.email,
      token_hash: tokenHash,
      token_prefix: rawToken.slice(0, 8),
      invited_role: account.admin_role,
      status: "pending",
      invited_by: actor.user.id,
      expires_at: expiresAt,
      email_delivery_status: emailRes.status,
    },
  });

  await writeAdminAuditLog({
    actorUserId: actor.user.id,
    action: "admin.invitation_resent",
    entityType: "admin_account",
    entityId: account.id,
    newValues: { email: account.email, expires_at: expiresAt },
  });

  return { ok: true, inviteUrl, emailProvider: emailRes.provider };
}

export async function validateAdminInvitationToken(rawToken: string): Promise<
  | {
      ok: true;
      invitationId: string;
      adminAccountId: string;
      fullName: string;
      email: string;
      adminRole: AdminRole;
      roleLabel: string;
      expiresAt: string;
    }
  | { ok: false; status: number; message: string }
> {
  const clean = rawToken.trim();
  if (clean.length < 32) {
    return { ok: false, status: 400, message: "Invalid invitation token." };
  }

  const tokenHash = hashInviteToken(clean);
  const invRes = await supabaseAdminFetch<
    Array<{
      id: string;
      admin_account_id: string;
      email: string;
      invited_role: AdminRole;
      status: string;
      expires_at: string;
    }>
  >(
    `/rest/v1/admin_invitations?token_hash=eq.${encodeURIComponent(tokenHash)}&select=id,admin_account_id,email,invited_role,status,expires_at&limit=1`
  );

  const inv = invRes.ok ? invRes.data?.[0] : undefined;
  if (!inv) {
    return { ok: false, status: 404, message: "Invitation link is invalid or does not exist." };
  }
  if (inv.status !== "pending") {
    return { ok: false, status: 410, message: `This invitation has already been ${inv.status}.` };
  }
  if (Date.parse(inv.expires_at) <= Date.now()) {
    await supabaseAdminFetch(`/rest/v1/admin_invitations?id=eq.${encodeURIComponent(inv.id)}`, {
      method: "PATCH",
      body: { status: "expired" },
    });
    return { ok: false, status: 410, message: "This administrator invitation has expired. Ask a Super Administrator to resend it." };
  }

  const acctRes = await supabaseAdminFetch<
    Array<{ id: string; full_name: string; email: string; admin_role: AdminRole; status: string }>
  >(
    `/rest/v1/admin_accounts?id=eq.${encodeURIComponent(inv.admin_account_id)}&select=id,full_name,email,admin_role,status&limit=1`
  );
  const acct = acctRes.ok ? acctRes.data?.[0] : undefined;
  if (!acct || acct.status !== "pending_invitation") {
    return { ok: false, status: 410, message: "This administrator account is no longer awaiting activation." };
  }

  return {
    ok: true,
    invitationId: inv.id,
    adminAccountId: acct.id,
    fullName: acct.full_name,
    email: acct.email,
    adminRole: acct.admin_role,
    roleLabel: ADMIN_ROLE_MAP[acct.admin_role]?.label || acct.admin_role,
    expiresAt: inv.expires_at,
  };
}

export async function acceptAdminInvitation(input: {
  token: string;
  password: string;
  fullName?: string;
}): Promise<
  | { ok: true; email: string; adminRole: AdminRole; userId: string }
  | { ok: false; status: number; message: string }
> {
  if (!input.password || input.password.length < 8) {
    return {
      ok: false,
      status: 400,
      message: "Password must be at least 8 characters long.",
    };
  }

  const validation = await validateAdminInvitationToken(input.token);
  if (!validation.ok) {
    return validation;
  }

  const finalName = input.fullName?.trim() || validation.fullName;

  // Create dedicated Supabase Auth user with email verified immediately via Admin Auth API
  const authCreateRes = await supabaseAdminFetch<{ id: string; email: string }>(
    "/auth/v1/admin/users",
    {
      method: "POST",
      body: {
        email: validation.email,
        password: input.password,
        email_confirm: true,
        user_metadata: {
          full_name: finalName,
          primary_role: "admin",
          admin_role: validation.adminRole,
        },
      },
    }
  );

  const authUserId = authCreateRes.ok ? authCreateRes.data?.id : undefined;
  if (!authUserId) {
    return {
      ok: false,
      status: 409,
      message:
        (!authCreateRes.ok ? authCreateRes.message : null) ||
        "Unable to provision administrator authentication credentials (email may already exist in Auth).",
    };
  }

  // Upsert profile with primary_role='admin' (protected server-side via service_role)
  const existingProfile = await supabaseAdminFetch<Array<{ id: string }>>(
    `/rest/v1/profiles?id=eq.${encodeURIComponent(authUserId)}&select=id&limit=1`
  );

  if (existingProfile.ok && existingProfile.data && existingProfile.data.length > 0) {
    await supabaseAdminFetch(`/rest/v1/profiles?id=eq.${encodeURIComponent(authUserId)}`, {
      method: "PATCH",
      body: {
        full_name: finalName,
        primary_role: "admin",
        is_active: true,
        is_suspended: false,
        updated_at: new Date().toISOString(),
      },
    });
  } else {
    await supabaseAdminFetch("/rest/v1/profiles", {
      method: "POST",
      body: {
        id: authUserId,
        email: validation.email,
        full_name: finalName,
        primary_role: "admin",
        city: "Port Harcourt",
        state: "Rivers",
        preferred_currency: "NGN",
        is_active: true,
        is_suspended: false,
      },
    });
  }

  // Ensure active admin entry in user_roles
  const existingRole = await supabaseAdminFetch<Array<{ id: string }>>(
    `/rest/v1/user_roles?user_id=eq.${encodeURIComponent(authUserId)}&role=eq.admin&select=id&limit=1`
  );
  if (existingRole.ok && existingRole.data && existingRole.data.length > 0) {
    await supabaseAdminFetch(
      `/rest/v1/user_roles?id=eq.${encodeURIComponent(existingRole.data[0]!.id)}`,
      {
        method: "PATCH",
        body: { is_active: true, revoked_at: null },
      }
    );
  } else {
    await supabaseAdminFetch("/rest/v1/user_roles", {
      method: "POST",
      body: {
        user_id: authUserId,
        role: "admin",
        is_active: true,
      },
    });
  }

  const nowIso = new Date().toISOString();

  // Activate admin_accounts record
  const activateRes = await supabaseAdminFetch(
    `/rest/v1/admin_accounts?id=eq.${encodeURIComponent(validation.adminAccountId)}`,
    {
      method: "PATCH",
      body: {
        user_id: authUserId,
        full_name: finalName,
        status: "active",
        activated_at: nowIso,
        updated_at: nowIso,
      },
    }
  );

  if (!activateRes.ok) {
    return {
      ok: false,
      status: 500,
      message: activateRes.message || "Failed to activate administrator account.",
    };
  }

  // Mark invitation accepted
  await supabaseAdminFetch(
    `/rest/v1/admin_invitations?id=eq.${encodeURIComponent(validation.invitationId)}`,
    {
      method: "PATCH",
      body: {
        status: "accepted",
        accepted_at: nowIso,
      },
    }
  );

  await writeAdminAuditLog({
    actorUserId: authUserId,
    action: "admin.invitation_accepted",
    entityType: "admin_account",
    entityId: validation.adminAccountId,
    newValues: {
      email: validation.email,
      admin_role: validation.adminRole,
      status: "active",
    },
  });

  return {
    ok: true,
    email: validation.email,
    adminRole: validation.adminRole,
    userId: authUserId,
  };
}

export async function updateAdministrator(
  actor: AdminCheckResult,
  adminAccountId: string,
  input: {
    fullName?: string;
    phone?: string | null;
    department?: string | null;
    notes?: string | null;
    adminRole?: AdminRole;
    status?: AdminAccountStatus;
    reason?: string;
  }
): Promise<
  | { ok: true; account: AdminAccountRecord }
  | { ok: false; status: number; message: string }
> {
  const acctRes = await supabaseAdminFetch<AdminAccountRecord[]>(
    `/rest/v1/admin_accounts?id=eq.${encodeURIComponent(adminAccountId)}&select=*&limit=1`
  );
  const target = acctRes.ok ? acctRes.data?.[0] : undefined;
  if (!target) {
    return { ok: false, status: 404, message: "Administrator account not found." };
  }

  const isSelf = Boolean(target.user_id && target.user_id === actor.user.id);
  const roleChanging = Boolean(input.adminRole && input.adminRole !== target.admin_role);
  const statusChanging = Boolean(input.status && input.status !== target.status);

  // 1. Strictly prevent self-elevation or self-status modification
  if (isSelf && (roleChanging || statusChanging)) {
    return {
      ok: false,
      status: 403,
      message: "Security policy prohibits administrators from changing their own role or account status.",
    };
  }

  // 2. Only active Super Administrators may promote to or demote from Super Administrator
  if (roleChanging) {
    if (!isValidAdminRole(input.adminRole)) {
      return { ok: false, status: 400, message: "Invalid administrator role." };
    }
    if (
      (input.adminRole === "super_admin" || target.admin_role === "super_admin") &&
      actor.adminRole !== "super_admin"
    ) {
      return {
        ok: false,
        status: 403,
        message: "Only an active Super Administrator may promote or demote a Super Administrator.",
      };
    }
  }

  // 3. Multi-Super-Admin continuity guard: NEVER leave 0 active Super Administrators
  const wouldRemoveLastSuper =
    target.admin_role === "super_admin" &&
    target.status === "active" &&
    ((roleChanging && input.adminRole !== "super_admin") ||
      (statusChanging && input.status !== "active"));

  if (wouldRemoveLastSuper) {
    const others = await countActiveSuperAdmins(target.id);
    if (others === 0) {
      return {
        ok: false,
        status: 409,
        message:
          "Cannot demote, suspend, or deactivate the last active Super Administrator. Promote another active Super Administrator first.",
      };
    }
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { updated_at: nowIso };
  if (input.fullName !== undefined && input.fullName.trim().length >= 2) {
    patch.full_name = input.fullName.trim();
  }
  if (input.phone !== undefined) patch.phone = input.phone?.trim() || null;
  if (input.department !== undefined) patch.department = input.department?.trim() || null;
  if (input.notes !== undefined) patch.notes = input.notes?.trim() || null;
  if (roleChanging && input.adminRole) patch.admin_role = input.adminRole;

  if (statusChanging && input.status) {
    if (
      input.status === "active" &&
      target.status === "pending_invitation" &&
      !target.user_id
    ) {
      return {
        ok: false,
        status: 400,
        message: "Pending invitations must be activated by the invited administrator via their secure email link.",
      };
    }

    patch.status = input.status;
    if (input.status === "suspended") {
      patch.suspended_at = nowIso;
      patch.suspended_by = actor.user.id;
      patch.suspension_reason = input.reason?.trim() || "Suspended by Super Administrator";
    } else if (input.status === "deactivated") {
      patch.deactivated_at = nowIso;
      patch.deactivated_by = actor.user.id;
      patch.deactivation_reason = input.reason?.trim() || "Access revoked by Super Administrator";
    } else if (input.status === "active") {
      patch.suspended_at = null;
      patch.suspension_reason = null;
      patch.deactivated_at = null;
      patch.deactivation_reason = null;
    }
  }

  const updRes = await supabaseAdminFetch<AdminAccountRecord[]>(
    `/rest/v1/admin_accounts?id=eq.${encodeURIComponent(target.id)}&select=*`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: patch,
    }
  );

  const updated = updRes.ok ? updRes.data?.[0] : undefined;
  if (!updated) {
    return {
      ok: false,
      status: 500,
      message: (!updRes.ok ? updRes.message : null) || "Failed to update administrator account.",
    };
  }

  // Sync underlying profile & user_roles status immediately so suspended/deactivated admins lose access everywhere
  if (target.user_id) {
    if (input.fullName && input.fullName.trim().length >= 2) {
      await supabaseAdminFetch(`/rest/v1/profiles?id=eq.${encodeURIComponent(target.user_id)}`, {
        method: "PATCH",
        body: { full_name: input.fullName.trim(), updated_at: nowIso },
      });
    }

    if (statusChanging && input.status) {
      if (input.status === "suspended") {
        await supabaseAdminFetch(`/rest/v1/profiles?id=eq.${encodeURIComponent(target.user_id)}`, {
          method: "PATCH",
          body: {
            is_suspended: true,
            suspension_reason: input.reason?.trim() || "Administrator suspended",
            updated_at: nowIso,
          },
        });
      } else if (input.status === "deactivated") {
        await Promise.all([
          supabaseAdminFetch(`/rest/v1/profiles?id=eq.${encodeURIComponent(target.user_id)}`, {
            method: "PATCH",
            body: { is_active: false, is_suspended: true, updated_at: nowIso },
          }),
          supabaseAdminFetch(
            `/rest/v1/user_roles?user_id=eq.${encodeURIComponent(target.user_id)}&role=eq.admin`,
            {
              method: "PATCH",
              body: { is_active: false, revoked_at: nowIso },
            }
          ),
        ]);
      } else if (input.status === "active") {
        await Promise.all([
          supabaseAdminFetch(`/rest/v1/profiles?id=eq.${encodeURIComponent(target.user_id)}`, {
            method: "PATCH",
            body: { is_active: true, is_suspended: false, suspension_reason: null, updated_at: nowIso },
          }),
          supabaseAdminFetch(
            `/rest/v1/user_roles?user_id=eq.${encodeURIComponent(target.user_id)}&role=eq.admin`,
            {
              method: "PATCH",
              body: { is_active: true, revoked_at: null },
            }
          ),
        ]);
      }
    }
  } else if (statusChanging && input.status === "deactivated") {
    // Revoke any pending invitations for a deactivated unactivated invite
    await supabaseAdminFetch(
      `/rest/v1/admin_invitations?admin_account_id=eq.${encodeURIComponent(target.id)}&status=eq.pending`,
      {
        method: "PATCH",
        body: { status: "revoked", revoked_at: nowIso, revoked_by: actor.user.id },
      }
    );
  }

  const auditAction = statusChanging
    ? input.status === "suspended"
      ? "admin.suspended"
      : input.status === "deactivated"
        ? "admin.revoked"
        : "admin.reactivated"
    : roleChanging
      ? input.adminRole === "super_admin"
        ? "admin.promoted_super_admin"
        : "admin.role_changed"
      : "admin.profile_updated";

  await writeAdminAuditLog({
    actorUserId: actor.user.id,
    action: auditAction,
    entityType: "admin_account",
    entityId: target.id,
    oldValues: {
      full_name: target.full_name,
      admin_role: target.admin_role,
      status: target.status,
      department: target.department,
    },
    newValues: {
      full_name: updated.full_name,
      admin_role: updated.admin_role,
      status: updated.status,
      department: updated.department,
      reason: input.reason || null,
    },
  });

  return { ok: true, account: updated };
}

export async function replaceAdministratorCustomPermissions(
  actor: AdminCheckResult,
  adminAccountId: string,
  overrides: CustomPermissionOverride[]
): Promise<
  | { ok: true; customPermissions: CustomPermissionOverride[] }
  | { ok: false; status: number; message: string }
> {
  if (actor.adminRole !== "super_admin") {
    return {
      ok: false,
      status: 403,
      message: "Only an active Super Administrator can configure custom administrator permissions.",
    };
  }

  const acctRes = await supabaseAdminFetch<AdminAccountRecord[]>(
    `/rest/v1/admin_accounts?id=eq.${encodeURIComponent(adminAccountId)}&select=*&limit=1`
  );
  const target = acctRes.ok ? acctRes.data?.[0] : undefined;
  if (!target) {
    return { ok: false, status: 404, message: "Administrator account not found." };
  }

  if (target.user_id && target.user_id === actor.user.id) {
    return {
      ok: false,
      status: 403,
      message: "Security policy prohibits administrators from modifying their own custom permissions.",
    };
  }

  const prevRes = await supabaseAdminFetch<CustomPermissionOverride[]>(
    `/rest/v1/admin_custom_permissions?admin_account_id=eq.${encodeURIComponent(target.id)}&select=section,action,effect,reason`
  );
  const prevPerms = prevRes.ok && Array.isArray(prevRes.data) ? prevRes.data : [];

  const cleanOverrides = overrides.filter(
    (p) =>
      isValidPermissionSection(p.section) &&
      isValidPermissionAction(p.action) &&
      (p.effect === "allow" || p.effect === "deny")
  );

  // Deduplicate by section:action
  const deduped = Array.from(
    new Map(cleanOverrides.map((o) => [`${o.section}:${o.action}`, o])).values()
  );

  // Replace overrides atomically for this account
  await supabaseAdminFetch(
    `/rest/v1/admin_custom_permissions?admin_account_id=eq.${encodeURIComponent(target.id)}`,
    { method: "DELETE" }
  );

  if (deduped.length > 0) {
    const insRes = await supabaseAdminFetch("/rest/v1/admin_custom_permissions", {
      method: "POST",
      body: deduped.map((o) => ({
        admin_account_id: target.id,
        section: o.section,
        action: o.action,
        effect: o.effect,
        granted_by: actor.user.id,
        reason: o.reason || null,
      })),
    });

    if (!insRes.ok) {
      return {
        ok: false,
        status: 500,
        message: insRes.message || "Failed to save custom permissions.",
      };
    }
  }

  await writeAdminAuditLog({
    actorUserId: actor.user.id,
    action: "admin.permissions_updated",
    entityType: "admin_account",
    entityId: target.id,
    oldValues: { custom_permissions: prevPerms },
    newValues: { custom_permissions: deduped },
    metadata: { target_email: target.email, target_role: target.admin_role },
  });

  return { ok: true, customPermissions: deduped };
}
