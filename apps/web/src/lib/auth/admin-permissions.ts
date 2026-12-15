/**
 * EasyLife Multi-Administrator RBAC & Custom Permissions Matrix (Stage 3)
 *
 * ONE shared permission model powering the entire EasyLife Admin Dashboard,
 * Revenue & Monetisation Management, and Professional Wallet administration.
 * Mirrors PostgreSQL `admin_default_role_has_permission()` and `admin_has_permission()`.
 */

export type AdminRole =
  | "super_admin"
  | "finance_admin"
  | "operations_admin"
  | "support_admin"
  | "content_marketing_admin"
  | "view_only_admin";

export type AdminAccountStatus =
  | "active"
  | "pending_invitation"
  | "suspended"
  | "deactivated";

export type AdminPermissionSection =
  | "overview"
  | "administrators"
  | "users"
  | "professionals"
  | "businesses"
  | "bookings"
  | "services_catalogue"
  | "jobs"
  | "verifications"
  | "disputes_support"
  | "content_marketing"
  | "revenue_controls"
  | "finance_transactions"
  | "refunds"
  | "wallets_payouts"
  | "expenses"
  | "financial_reports"
  | "subscriptions"
  | "notifications"
  | "settings"
  | "audit_logs";

export type AdminPermissionAction =
  | "read"
  | "create"
  | "edit"
  | "delete"
  | "approve"
  | "export"
  | "financial_execute";

export interface CustomPermissionOverride {
  section: AdminPermissionSection;
  action: AdminPermissionAction;
  effect: "allow" | "deny";
  reason?: string | null;
}

export interface AdminRoleMeta {
  role: AdminRole;
  label: string;
  shortLabel: string;
  description: string;
  badgeColor: string;
}

export const ADMIN_ROLES: readonly AdminRoleMeta[] = [
  {
    role: "super_admin",
    label: "Super Administrator",
    shortLabel: "Super Admin",
    description:
      "Full platform governance including administrator management, role promotions, global revenue stream controls, financial settings, and audit oversight.",
    badgeColor: "bg-[#E8590C]/15 text-[#E8590C] border-[#E8590C]/30",
  },
  {
    role: "finance_admin",
    label: "Finance Administrator",
    shortLabel: "Finance Admin",
    description:
      "Manages transactions, refunds, commissions, professional wallet liabilities, payouts, expenses, financial reports, and Paystack reconciliation.",
    badgeColor: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
  {
    role: "operations_admin",
    label: "Operations Administrator",
    shortLabel: "Operations",
    description:
      "Manages bookings, professionals, businesses/employers, verification reviews, service catalogue, job postings, and operational workflows.",
    badgeColor: "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30",
  },
  {
    role: "support_admin",
    label: "Customer Support Administrator",
    shortLabel: "Support",
    description:
      "Handles customer accounts, customer support enquiries, complaints, and permitted booking/profile inquiries without sensitive financial execution.",
    badgeColor: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  {
    role: "content_marketing_admin",
    label: "Content & Marketing Administrator",
    shortLabel: "Content & Mktg",
    description:
      "Manages promotional campaigns, featured listings, advertising content, Business Hub promotions, and marketing announcements.",
    badgeColor: "bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30",
  },
  {
    role: "view_only_admin",
    label: "View-Only Administrator",
    shortLabel: "View-Only",
    description:
      "Read-only visibility into permitted dashboard sections and reports. Cannot edit, delete, approve, or execute financial operations.",
    badgeColor: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
  },
] as const;

export const ADMIN_ROLE_MAP: Record<AdminRole, AdminRoleMeta> = Object.fromEntries(
  ADMIN_ROLES.map((r) => [r.role, r])
) as Record<AdminRole, AdminRoleMeta>;

export const ADMIN_PERMISSION_ACTIONS: readonly {
  action: AdminPermissionAction;
  label: string;
}[] = [
  { action: "read", label: "Read" },
  { action: "create", label: "Create" },
  { action: "edit", label: "Edit" },
  { action: "delete", label: "Delete" },
  { action: "approve", label: "Approve" },
  { action: "export", label: "Export" },
  { action: "financial_execute", label: "Financial Exec" },
] as const;

export const ADMIN_PERMISSION_SECTIONS: readonly {
  section: AdminPermissionSection;
  label: string;
  group: "Governance" | "Operations & Directory" | "Finance & Wallet" | "System";
}[] = [
  { section: "overview", label: "Dashboard & Analytics", group: "Governance" },
  { section: "administrators", label: "Administrator Management", group: "Governance" },
  { section: "revenue_controls", label: "Revenue Stream Controls", group: "Finance & Wallet" },
  { section: "finance_transactions", label: "Transactions & Commissions", group: "Finance & Wallet" },
  { section: "refunds", label: "Refunds & Reversals", group: "Finance & Wallet" },
  { section: "wallets_payouts", label: "Pro Wallets & Withdrawals", group: "Finance & Wallet" },
  { section: "expenses", label: "Operating Expenses", group: "Finance & Wallet" },
  { section: "financial_reports", label: "Financial Reports", group: "Finance & Wallet" },
  { section: "subscriptions", label: "Subscriptions & Plans", group: "Finance & Wallet" },
  { section: "users", label: "User Accounts", group: "Operations & Directory" },
  { section: "professionals", label: "Professionals", group: "Operations & Directory" },
  { section: "businesses", label: "Businesses & Employers", group: "Operations & Directory" },
  { section: "verifications", label: "Paid & ID Verifications", group: "Operations & Directory" },
  { section: "bookings", label: "Bookings & Quotations", group: "Operations & Directory" },
  { section: "services_catalogue", label: "Services & Categories", group: "Operations & Directory" },
  { section: "jobs", label: "Jobs & Recruitment", group: "Operations & Directory" },
  { section: "disputes_support", label: "Customer Support, Reviews & Safety", group: "Operations & Directory" },
  { section: "content_marketing", label: "Content, Directory & Promos", group: "Operations & Directory" },
  { section: "notifications", label: "Notifications", group: "System" },
  { section: "settings", label: "Platform & Security Settings", group: "System" },
  { section: "audit_logs", label: "Activity & Audit Logs", group: "System" },
] as const;

export function isValidAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && value in ADMIN_ROLE_MAP;
}

export function isValidPermissionSection(value: unknown): value is AdminPermissionSection {
  return (
    typeof value === "string" &&
    ADMIN_PERMISSION_SECTIONS.some((s) => s.section === value)
  );
}

export function isValidPermissionAction(value: unknown): value is AdminPermissionAction {
  return (
    typeof value === "string" &&
    ADMIN_PERMISSION_ACTIONS.some((a) => a.action === value)
  );
}

/**
 * Mirrors PostgreSQL `public.admin_default_role_has_permission(p_role, p_section, p_action)`.
 */
export function defaultRoleHasPermission(
  role: AdminRole,
  section: AdminPermissionSection,
  action: AdminPermissionAction
): boolean {
  if (role === "super_admin") {
    return true;
  }

  if (role === "finance_admin") {
    if (section === "overview" && action === "read") return true;
    if (section === "finance_transactions" && (action === "read" || action === "export")) return true;
    if (section === "refunds" && (action === "read" || action === "approve" || action === "export")) return true;
    if (section === "wallets_payouts" && (action === "read" || action === "approve" || action === "export")) return true;
    if (section === "expenses" && (action === "read" || action === "create" || action === "edit" || action === "export")) return true;
    if (section === "financial_reports" && (action === "read" || action === "export")) return true;
    if (section === "subscriptions" && (action === "read" || action === "export")) return true;
    if (section === "verifications" && action === "read") return true;
    if (section === "bookings" && action === "read") return true;
    if (section === "audit_logs" && action === "read") return true;
    return false;
  }

  if (role === "operations_admin") {
    if (section === "overview" && action === "read") return true;
    if (section === "bookings" && (action === "read" || action === "edit" || action === "approve")) return true;
    if (section === "professionals" && (action === "read" || action === "edit" || action === "approve")) return true;
    if (section === "businesses" && (action === "read" || action === "edit" || action === "approve")) return true;
    if (section === "verifications" && (action === "read" || action === "approve" || action === "edit")) return true;
    if (section === "services_catalogue" && (action === "read" || action === "create" || action === "edit")) return true;
    if (section === "jobs" && (action === "read" || action === "edit" || action === "approve")) return true;
    if (section === "subscriptions" && action === "read") return true;
    if (section === "content_marketing" && (action === "read" || action === "approve")) return true;
    if (section === "disputes_support" && (action === "read" || action === "edit")) return true;
    if (section === "notifications" && (action === "read" || action === "create")) return true;
    if (section === "users" && action === "read") return true;
    return false;
  }

  if (role === "support_admin") {
    if (section === "overview" && action === "read") return true;
    if (section === "users" && action === "read") return true;
    if (section === "professionals" && action === "read") return true;
    if (section === "businesses" && action === "read") return true;
    if (section === "bookings" && action === "read") return true;
    if (section === "disputes_support" && (action === "read" || action === "create" || action === "edit")) return true;
    if (section === "notifications" && (action === "read" || action === "create")) return true;
    return false;
  }

  if (role === "content_marketing_admin") {
    if (section === "overview" && action === "read") return true;
    if (section === "content_marketing" && (action === "read" || action === "create" || action === "edit" || action === "approve")) return true;
    if (section === "services_catalogue" && (action === "read" || action === "edit")) return true;
    if (section === "businesses" && action === "read") return true;
    if (section === "jobs" && action === "read") return true;
    if (section === "notifications" && (action === "read" || action === "create")) return true;
    return false;
  }

  if (role === "view_only_admin") {
    if (action !== "read") return false;
    return (
      section === "overview" ||
      section === "users" ||
      section === "professionals" ||
      section === "businesses" ||
      section === "bookings" ||
      section === "services_catalogue" ||
      section === "jobs" ||
      section === "verifications" ||
      section === "disputes_support" ||
      section === "content_marketing" ||
      section === "financial_reports"
    );
  }

  return false;
}

export function evaluateAdminPermission(
  role: AdminRole,
  customPermissions: readonly CustomPermissionOverride[],
  section: AdminPermissionSection,
  action: AdminPermissionAction
): boolean {
  const override = customPermissions.find(
    (p) => p.section === section && p.action === action
  );
  if (override) {
    return override.effect === "allow";
  }
  return defaultRoleHasPermission(role, section, action);
}

export type ResolvedPermissionMatrix = Record<
  AdminPermissionSection,
  Record<AdminPermissionAction, boolean>
>;

export function buildResolvedPermissionMatrix(
  role: AdminRole,
  customPermissions: readonly CustomPermissionOverride[]
): ResolvedPermissionMatrix {
  const matrix = {} as ResolvedPermissionMatrix;
  for (const { section } of ADMIN_PERMISSION_SECTIONS) {
    const actionsMap = {} as Record<AdminPermissionAction, boolean>;
    for (const { action } of ADMIN_PERMISSION_ACTIONS) {
      actionsMap[action] = evaluateAdminPermission(role, customPermissions, section, action);
    }
    matrix[section] = actionsMap;
  }
  return matrix;
}

/**
 * Authoritative mapping of Admin Dashboard routes to their required permission section.
 * Used identically by AdminSidebar (navigation visibility) and AdminLayout (server-side route guard).
 */
export const ADMIN_ROUTE_SECTIONS: ReadonlyArray<{
  prefix: string;
  exact?: boolean;
  section: AdminPermissionSection;
  anyOfSections?: readonly AdminPermissionSection[];
}> = [
  { prefix: "/admin", exact: true, section: "overview" },
  { prefix: "/admin/analytics", section: "overview" },
  { prefix: "/admin/administrators", section: "administrators" },
  { prefix: "/admin/revenue-controls", section: "revenue_controls" },
  {
    prefix: "/admin/finance",
    section: "finance_transactions",
    anyOfSections: [
      "finance_transactions",
      "financial_reports",
      "subscriptions",
      "content_marketing",
      "revenue_controls",
    ],
  },
  { prefix: "/admin/payouts", section: "wallets_payouts" },
  { prefix: "/admin/users", section: "users" },
  { prefix: "/admin/professionals", section: "professionals" },
  { prefix: "/admin/paid-verifications", section: "verifications" },
  { prefix: "/admin/verifications", section: "verifications" },
  { prefix: "/admin/jobs", section: "jobs" },
  { prefix: "/admin/businesses", section: "businesses" },
  { prefix: "/admin/directories", section: "content_marketing" },
  { prefix: "/admin/categories", section: "services_catalogue" },
  { prefix: "/admin/services", section: "services_catalogue" },
  { prefix: "/admin/bookings", section: "bookings" },
  { prefix: "/admin/quotations", section: "bookings" },
  { prefix: "/admin/support", section: "disputes_support" },
  { prefix: "/admin/reviews", section: "disputes_support" },
  { prefix: "/admin/risk-flags", section: "disputes_support" },
  { prefix: "/admin/notifications", section: "notifications" },
  { prefix: "/admin/commissions", section: "finance_transactions" },
  { prefix: "/admin/subscriptions", section: "subscriptions" },
  { prefix: "/admin/settings", section: "settings" },
  { prefix: "/admin/audit-logs", section: "audit_logs" },
];

export function resolveRouteEntryForAdminRoute(pathname: string) {
  for (const entry of ADMIN_ROUTE_SECTIONS) {
    if (entry.exact) {
      if (pathname === entry.prefix) return entry;
    } else if (pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`)) {
      return entry;
    }
  }
  return null;
}

export function resolveSectionForAdminRoute(
  pathname: string
): AdminPermissionSection | null {
  return resolveRouteEntryForAdminRoute(pathname)?.section ?? null;
}

export function canAccessAdminRoute(
  pathname: string,
  permissions: ResolvedPermissionMatrix
): boolean {
  const entry = resolveRouteEntryForAdminRoute(pathname);
  if (!entry) return true;
  if (entry.anyOfSections && entry.anyOfSections.length > 0) {
    return entry.anyOfSections.some((sec) => Boolean(permissions[sec]?.read));
  }
  return Boolean(permissions[entry.section]?.read);
}
