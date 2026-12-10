"use client";

import React, { useMemo, useState } from "react";
import {
  ADMIN_PERMISSION_ACTIONS,
  ADMIN_PERMISSION_SECTIONS,
  ADMIN_ROLE_MAP,
  ADMIN_ROLES,
  defaultRoleHasPermission,
  type AdminAccountStatus,
  type AdminPermissionAction,
  type AdminPermissionSection,
  type AdminRole,
  type CustomPermissionOverride,
} from "@/lib/auth/admin-permissions";
import type {
  AdminAccountRecord,
  AdminActivityLogItem,
} from "@/lib/admin/admin-management-service";

interface AdminManagementClientProps {
  initialAdministrators: AdminAccountRecord[];
  initialCounts: {
    total: number;
    active: number;
    pending_invitation: number;
    suspended: number;
    deactivated: number;
  };
  initialActiveSuperAdminCount: number;
  currentAdminAccountId: string | null;
  currentAdminUserId: string;
  currentAdminRole: AdminRole;
  canCreate: boolean;
  canEdit: boolean;
}

const STATUS_BADGES: Record<AdminAccountStatus, { label: string; cls: string }> = {
  active: {
    label: "Active",
    cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
  pending_invitation: {
    label: "Pending Invitation",
    cls: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  suspended: {
    label: "Suspended",
    cls: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30",
  },
  deactivated: {
    label: "Deactivated",
    cls: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30",
  },
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "Never";
  try {
    return new Date(iso).toLocaleString("en-NG", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

export function AdminManagementClient({
  initialAdministrators,
  initialCounts,
  initialActiveSuperAdminCount,
  currentAdminUserId,
  currentAdminRole,
  canCreate,
  canEdit,
}: AdminManagementClientProps) {
  const [admins, setAdmins] = useState<AdminAccountRecord[]>(initialAdministrators);
  const [counts, setCounts] = useState(initialCounts);
  const [activeSuperCount, setActiveSuperCount] = useState(initialActiveSuperAdminCount);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string; inviteUrl?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Invite modal state
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    fullName: "",
    email: "",
    phone: "",
    department: "",
    adminRole: "finance_admin" as AdminRole,
    notes: "",
  });

  // Edit profile / role modal state
  const [editingAdmin, setEditingAdmin] = useState<AdminAccountRecord | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: "",
    phone: "",
    department: "",
    adminRole: "finance_admin" as AdminRole,
    notes: "",
    confirmRoleChange: false,
  });

  // Custom permissions modal state
  const [permAdmin, setPermAdmin] = useState<AdminAccountRecord | null>(null);
  const [permDraft, setPermDraft] = useState<Record<string, "allow" | "deny">>({});

  // Status confirmation modal (suspend / reactivate / deactivate)
  const [statusTarget, setStatusTarget] = useState<{
    admin: AdminAccountRecord;
    nextStatus: AdminAccountStatus;
  } | null>(null);
  const [statusReason, setStatusReason] = useState("");

  // Activity modal state
  const [activityAdmin, setActivityAdmin] = useState<AdminAccountRecord | null>(null);
  const [activityLogs, setActivityLogs] = useState<AdminActivityLogItem[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);

  const filteredAdmins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return admins.filter((a) => {
      if (roleFilter !== "all" && a.admin_role !== roleFilter) return false;
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (q) {
        const hay = `${a.full_name} ${a.email} ${a.admin_code} ${a.department || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [admins, search, roleFilter, statusFilter]);

  async function refreshList() {
    const res = await fetch("/api/admin/administrators", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setAdmins(data.administrators || []);
    if (data.counts) setCounts(data.counts);
    if (typeof data.activeSuperAdminCount === "number") {
      setActiveSuperCount(data.activeSuperAdminCount);
    }
  }

  async function handleInviteSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/administrators", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(inviteForm),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to send administrator invitation." });
        return;
      }
      setShowInviteModal(false);
      setInviteForm({
        fullName: "",
        email: "",
        phone: "",
        department: "",
        adminRole: "finance_admin",
        notes: "",
      });
      setBanner({
        type: "success",
        text: `Invitation created for ${json.account?.full_name} (${json.account?.email}) via ${json.emailProvider}.`,
        inviteUrl: json.inviteUrl,
      });
      await refreshList();
    } finally {
      setBusy(false);
    }
  }

  function openEditModal(admin: AdminAccountRecord) {
    setEditingAdmin(admin);
    setEditForm({
      fullName: admin.full_name,
      phone: admin.phone || "",
      department: admin.department || "",
      adminRole: admin.admin_role,
      notes: admin.notes || "",
      confirmRoleChange: false,
    });
  }

  async function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingAdmin) return;
    const roleChanged = editForm.adminRole !== editingAdmin.admin_role;
    if (roleChanged && !editForm.confirmRoleChange) {
      setBanner({
        type: "error",
        text: "Please tick the confirmation checkbox before changing an administrator role.",
      });
      return;
    }

    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/administrators/${editingAdmin.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: editForm.fullName,
          phone: editForm.phone || null,
          department: editForm.department || null,
          notes: editForm.notes || null,
          adminRole: roleChanged ? editForm.adminRole : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to update administrator." });
        return;
      }
      setEditingAdmin(null);
      setBanner({ type: "success", text: `Updated administrator ${json.account?.full_name}.` });
      await refreshList();
    } finally {
      setBusy(false);
    }
  }

  function openPermissionsModal(admin: AdminAccountRecord) {
    const draft: Record<string, "allow" | "deny"> = {};
    for (const o of admin.custom_permissions || []) {
      draft[`${o.section}:${o.action}`] = o.effect;
    }
    setPermDraft(draft);
    setPermAdmin(admin);
  }

  function cyclePermission(section: AdminPermissionSection, action: AdminPermissionAction) {
    const key = `${section}:${action}`;
    setPermDraft((prev) => {
      const next = { ...prev };
      const cur = next[key];
      if (!cur) next[key] = "allow";
      else if (cur === "allow") next[key] = "deny";
      else delete next[key];
      return next;
    });
  }

  async function savePermissions() {
    if (!permAdmin) return;
    setBusy(true);
    setBanner(null);
    try {
      const customPermissions: CustomPermissionOverride[] = Object.entries(permDraft).map(
        ([key, effect]) => {
          const [section, action] = key.split(":") as [
            AdminPermissionSection,
            AdminPermissionAction,
          ];
          return { section, action, effect };
        }
      );

      const res = await fetch(`/api/admin/administrators/${permAdmin.id}/permissions`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customPermissions }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to update permissions." });
        return;
      }
      setPermAdmin(null);
      setBanner({
        type: "success",
        text: `Saved ${customPermissions.length} custom permission override(s) for ${permAdmin.full_name}.`,
      });
      await refreshList();
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChangeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!statusTarget) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/administrators/${statusTarget.admin.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: statusTarget.nextStatus,
          reason: statusReason.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to update administrator status." });
        return;
      }
      setStatusTarget(null);
      setStatusReason("");
      setBanner({
        type: "success",
        text: `Updated ${statusTarget.admin.full_name} to status: ${STATUS_BADGES[statusTarget.nextStatus].label}.`,
      });
      await refreshList();
    } finally {
      setBusy(false);
    }
  }

  async function handleResendInvite(admin: AdminAccountRecord) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/admin/administrators/${admin.id}/resend-invite`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to resend invitation." });
        return;
      }
      setBanner({
        type: "success",
        text: `Fresh activation link issued for ${admin.email} (${json.emailProvider}).`,
        inviteUrl: json.inviteUrl,
      });
      await refreshList();
    } finally {
      setBusy(false);
    }
  }

  async function openActivityModal(admin: AdminAccountRecord) {
    setActivityAdmin(admin);
    setActivityLogs([]);
    setLoadingActivity(true);
    try {
      const res = await fetch(`/api/admin/administrators/${admin.id}`, { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setActivityLogs(json.activity || []);
      }
    } finally {
      setLoadingActivity(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#E8590C]">
            🛡️ Governance &amp; Access Control
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
            Administrator Management
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Manage individual administrator accounts, least-privilege roles, custom financial permissions, and audit trails.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => setShowInviteModal(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-sm font-bold shadow-xs transition shrink-0"
          >
            <span>+ Invite Administrator</span>
          </button>
        )}
      </div>

      {/* Multi-Super-Admin Continuity Advisory */}
      <div
        className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          activeSuperCount < 2
            ? "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60"
            : "bg-emerald-50 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/50"
        }`}
      >
        <div className="space-y-1">
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            {activeSuperCount < 2
              ? `Continuity Advisory: ${activeSuperCount} Active Super Administrator`
              : `Continuity Healthy: ${activeSuperCount} Active Super Administrators`}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {activeSuperCount < 2
              ? "Maintain at least two active Super Administrators with individual logins so EasyLife never depends on a single account. Database safeguards block removing or demoting the last active Super Administrator."
              : "Multiple independent Super Administrators are active. Self-elevation and removing the final Super Administrator are blocked at both API and PostgreSQL trigger layers."}
          </p>
        </div>
        <span className="text-xs font-mono font-bold px-3 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0 self-start sm:self-center">
          Super Admins: {activeSuperCount}
        </span>
      </div>

      {/* Action Feedback Banner */}
      {banner && (
        <div
          className={`rounded-xl border p-4 text-sm space-y-2 ${
            banner.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
              : "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <span className="font-semibold">{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs font-bold opacity-70 hover:opacity-100"
            >
              ✕
            </button>
          </div>
          {banner.inviteUrl && (
            <div className="bg-white/80 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-800 rounded-lg p-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
              <code className="text-xs break-all flex-1 text-slate-800 dark:text-slate-200">
                {banner.inviteUrl}
              </code>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(banner.inviteUrl || "")}
                className="px-3 py-1.5 rounded-lg bg-[#E8590C] text-white text-xs font-bold shrink-0"
              >
                Copy Link
              </button>
            </div>
          )}
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total Admins</div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">{counts.total}</div>
        </div>
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Active</div>
          <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">{counts.active}</div>
        </div>
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Pending Invites</div>
          <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1">{counts.pending_invitation}</div>
        </div>
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Suspended / Revoked</div>
          <div className="text-2xl font-extrabold text-red-600 dark:text-red-400 mt-1">
            {counts.suspended + counts.deactivated}
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 flex flex-col md:flex-row gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, email, admin ID, or department..."
          className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
        />
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          aria-label="Filter by role"
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
        >
          <option value="all">All Roles</option>
          {ADMIN_ROLES.map((r) => (
            <option key={r.role} value={r.role}>
              {r.label}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="pending_invitation">Pending Invitation</option>
          <option value="suspended">Suspended</option>
          <option value="deactivated">Deactivated</option>
        </select>
      </div>

      {/* Administrators List (Mobile-First Cards + Structured Columns) */}
      <div className="space-y-3">
        {filteredAdmins.length === 0 ? (
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No administrator accounts match your current filter.
          </div>
        ) : (
          filteredAdmins.map((admin) => {
            const roleMeta = ADMIN_ROLE_MAP[admin.admin_role];
            const statusMeta = STATUS_BADGES[admin.status];
            const isSelf = Boolean(admin.user_id && admin.user_id === currentAdminUserId);
            const customCount = admin.custom_permissions?.length || 0;

            return (
              <div
                key={admin.id}
                className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-base text-slate-900 dark:text-white">
                      {admin.full_name}
                    </span>
                    {isSelf && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-900 text-white dark:bg-white dark:text-slate-900">
                        You
                      </span>
                    )}
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${roleMeta.badgeColor}`}
                    >
                      {roleMeta.label}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${statusMeta.cls}`}
                    >
                      {statusMeta.label}
                    </span>
                    {customCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20">
                        +{customCount} Custom Rule{customCount === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>

                  <div className="text-sm text-slate-600 dark:text-slate-300 break-all">
                    {admin.email}
                    {admin.department ? ` • ${admin.department}` : ""}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono">{admin.admin_code}</span>
                    <span>Added: {formatDateTime(admin.created_at)}</span>
                    <span>Last login: {formatDateTime(admin.last_login_at)}</span>
                  </div>
                </div>

                {/* Action Controls */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openActivityModal(admin)}
                    className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                  >
                    Activity
                  </button>

                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditModal(admin)}
                      className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    >
                      Edit &amp; Role
                    </button>
                  )}

                  {canEdit && currentAdminRole === "super_admin" && !isSelf && (
                    <button
                      type="button"
                      onClick={() => openPermissionsModal(admin)}
                      className="px-3 py-2 rounded-xl border border-[#E8590C]/40 bg-[#E8590C]/10 text-[#E8590C] text-xs font-bold hover:bg-[#E8590C]/20 transition"
                    >
                      Permissions
                    </button>
                  )}

                  {canCreate && admin.status === "pending_invitation" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleResendInvite(admin)}
                      className="px-3 py-2 rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/30 text-xs font-bold hover:bg-amber-500/25 transition"
                    >
                      Resend Invite
                    </button>
                  )}

                  {canEdit && !isSelf && admin.status === "active" && (
                    <button
                      type="button"
                      onClick={() => setStatusTarget({ admin, nextStatus: "suspended" })}
                      className="px-3 py-2 rounded-xl border border-orange-400/50 text-orange-700 dark:text-orange-300 text-xs font-bold hover:bg-orange-500/10 transition"
                    >
                      Suspend
                    </button>
                  )}

                  {canEdit && !isSelf && (admin.status === "suspended" || admin.status === "deactivated") && admin.user_id && (
                    <button
                      type="button"
                      onClick={() => setStatusTarget({ admin, nextStatus: "active" })}
                      className="px-3 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-500/20 transition"
                    >
                      Reactivate
                    </button>
                  )}

                  {canEdit && !isSelf && admin.status !== "deactivated" && (
                    <button
                      type="button"
                      onClick={() => setStatusTarget({ admin, nextStatus: "deactivated" })}
                      className="px-3 py-2 rounded-xl border border-red-400/50 text-red-700 dark:text-red-300 text-xs font-bold hover:bg-red-500/10 transition"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Role Reference Legend */}
      <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-3">
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
          Administrator Roles &amp; Least-Privilege Architecture
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {ADMIN_ROLES.map((r) => (
            <div
              key={r.role}
              className="rounded-xl border border-slate-200 dark:border-slate-700/70 p-3.5 space-y-1.5"
            >
              <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold border ${r.badgeColor}`}>
                {r.label}
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {r.description}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* MODAL 1: INVITE ADMINISTRATOR */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl my-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Invite New Administrator
              </h2>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleInviteSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Full Name *
                </label>
                <input
                  required
                  value={inviteForm.fullName}
                  onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })}
                  placeholder="e.g. Amaka Okafor"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Work Email Address *
                </label>
                <input
                  required
                  type="email"
                  value={inviteForm.email}
                  onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                  placeholder="finance@easylife.ng"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Department
                  </label>
                  <input
                    value={inviteForm.department}
                    onChange={(e) => setInviteForm({ ...inviteForm, department: e.target.value })}
                    placeholder="Finance / Operations"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Phone (optional)
                  </label>
                  <input
                    value={inviteForm.phone}
                    onChange={(e) => setInviteForm({ ...inviteForm, phone: e.target.value })}
                    placeholder="+234..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Assigned Administrator Role *
                </label>
                <select
                  value={inviteForm.adminRole}
                  onChange={(e) =>
                    setInviteForm({ ...inviteForm, adminRole: e.target.value as AdminRole })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                >
                  {ADMIN_ROLES.filter(
                    (r) => r.role !== "super_admin" || currentAdminRole === "super_admin"
                  ).map((r) => (
                    <option key={r.role} value={r.role}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                  {ADMIN_ROLE_MAP[inviteForm.adminRole].description}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Notes (optional)
                </label>
                <textarea
                  rows={2}
                  value={inviteForm.notes}
                  onChange={(e) => setInviteForm({ ...inviteForm, notes: e.target.value })}
                  placeholder="Scope or onboarding notes..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-xs font-bold disabled:opacity-50"
                >
                  {busy ? "Sending Invitation..." : "Send Secure Invitation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: EDIT PROFILE & ROLE */}
      {editingAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl my-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Edit Administrator — {editingAdmin.full_name}
              </h2>
              <button
                type="button"
                onClick={() => setEditingAdmin(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  required
                  value={editForm.fullName}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Department
                  </label>
                  <input
                    value={editForm.department}
                    onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Phone
                  </label>
                  <input
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Administrator Role
                </label>
                <select
                  disabled={Boolean(editingAdmin.user_id && editingAdmin.user_id === currentAdminUserId)}
                  value={editForm.adminRole}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      adminRole: e.target.value as AdminRole,
                      confirmRoleChange: false,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm disabled:opacity-60"
                >
                  {ADMIN_ROLES.filter(
                    (r) => r.role !== "super_admin" || currentAdminRole === "super_admin"
                  ).map((r) => (
                    <option key={r.role} value={r.role}>
                      {r.label}
                    </option>
                  ))}
                </select>
                {editingAdmin.user_id === currentAdminUserId && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                    Administrators cannot change their own role (self-elevation protection).
                  </p>
                )}
              </div>

              {editForm.adminRole !== editingAdmin.admin_role && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.confirmRoleChange}
                    onChange={(e) =>
                      setEditForm({ ...editForm, confirmRoleChange: e.target.checked })
                    }
                    className="mt-0.5 accent-[#E8590C]"
                  />
                  <span>
                    I confirm changing <strong>{editingAdmin.full_name}</strong> from{" "}
                    <strong>{ADMIN_ROLE_MAP[editingAdmin.admin_role].label}</strong> to{" "}
                    <strong>{ADMIN_ROLE_MAP[editForm.adminRole].label}</strong>. This action will be permanently logged in the audit trail.
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAdmin(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-xs font-bold disabled:opacity-50"
                >
                  {busy ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: GRANULAR CUSTOM PERMISSIONS MATRIX */}
      {permAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl">
            <div className="p-5 border-b border-slate-200 dark:border-[#343B44] flex items-center justify-between gap-4 shrink-0">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Custom Permissions — {permAdmin.full_name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Base Role: <strong>{ADMIN_ROLE_MAP[permAdmin.admin_role].label}</strong>. Click any cell to cycle:
                  {" "}Inherit (Default) → <span className="text-emerald-600 font-bold">Allow Override</span> → <span className="text-red-600 font-bold">Deny Override</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPermAdmin(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white font-bold"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4 sm:p-5">
              <table className="w-full text-xs border-collapse min-w-[680px]">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 text-left">
                    <th className="py-2 pr-3 font-extrabold text-slate-700 dark:text-slate-200">
                      Dashboard Section
                    </th>
                    {ADMIN_PERMISSION_ACTIONS.map((a) => (
                      <th
                        key={a.action}
                        className="py-2 px-1.5 text-center font-extrabold text-slate-700 dark:text-slate-200"
                      >
                        {a.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {ADMIN_PERMISSION_SECTIONS.map((sec) => (
                    <tr key={sec.section}>
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-slate-800 dark:text-slate-100">
                          {sec.label}
                        </div>
                        <div className="text-[11px] text-slate-400">{sec.group}</div>
                      </td>
                      {ADMIN_PERMISSION_ACTIONS.map(({ action }) => {
                        const key = `${sec.section}:${action}`;
                        const override = permDraft[key];
                        const defaultAllowed = defaultRoleHasPermission(
                          permAdmin.admin_role,
                          sec.section,
                          action
                        );

                        let label = defaultAllowed ? "✓ Default" : "—";
                        let cls = defaultAllowed
                          ? "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700"
                          : "bg-transparent text-slate-400 border-slate-200 dark:border-slate-800";

                        if (override === "allow") {
                          label = "✓ Allow";
                          cls = "bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border-emerald-500/50 font-extrabold";
                        } else if (override === "deny") {
                          label = "✕ Deny";
                          cls = "bg-red-500/20 text-red-800 dark:text-red-200 border-red-500/50 font-extrabold";
                        }

                        return (
                          <td key={action} className="py-2 px-1 text-center">
                            <button
                              type="button"
                              onClick={() => cyclePermission(sec.section, action)}
                              className={`w-full py-1.5 px-2 rounded-lg border text-[11px] transition ${cls}`}
                            >
                              {label}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-[#343B44] flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setPermDraft({})}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white"
              >
                Reset All Overrides to Role Defaults
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPermAdmin(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={savePermissions}
                  className="px-5 py-2 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-xs font-bold disabled:opacity-50"
                >
                  {busy ? "Saving..." : "Save Permissions"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: STATUS CONFIRMATION (SUSPEND / REACTIVATE / REVOKE) */}
      {statusTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Confirm Account Status Change
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Set <strong>{statusTarget.admin.full_name}</strong> ({statusTarget.admin.email}) to{" "}
              <strong>{STATUS_BADGES[statusTarget.nextStatus].label}</strong>?
            </p>
            <form onSubmit={handleStatusChangeSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Reason (recorded in immutable audit log)
                </label>
                <textarea
                  rows={2}
                  required={statusTarget.nextStatus !== "active"}
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Provide reason for this administrative action..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStatusTarget(null);
                    setStatusReason("");
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-xs font-bold disabled:opacity-50"
                >
                  {busy ? "Updating..." : "Confirm Change"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: ADMINISTRATOR ACTIVITY HISTORY */}
      {activityAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl">
            <div className="p-5 border-b border-slate-200 dark:border-[#343B44] flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Activity History — {activityAdmin.full_name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Immutable audit log records for {activityAdmin.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivityAdmin(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {loadingActivity ? (
                <div className="text-sm text-slate-500 text-center py-8">Loading audit records...</div>
              ) : activityLogs.length === 0 ? (
                <div className="text-sm text-slate-500 text-center py-8">
                  No recorded activity yet for this administrator.
                </div>
              ) : (
                activityLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#E8590C]">{log.action}</span>
                      <span className="text-slate-400">{formatDateTime(log.created_at)}</span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-300">
                      Entity: <span className="font-semibold">{log.entity_type}</span> ({log.entity_id})
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
