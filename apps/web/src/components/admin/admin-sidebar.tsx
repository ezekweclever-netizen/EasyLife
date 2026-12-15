"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { EasyLifeLogo } from "@/components/ui/logo";
import { logoutAction } from "@/app/actions/profile";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { RoleSwitcher } from "@/components/auth/role-switcher";
import {
  ADMIN_ROLE_MAP,
  type AdminPermissionSection,
  type AdminRole,
  type ResolvedPermissionMatrix,
} from "@/lib/auth/admin-permissions";

interface AdminSidebarProps {
  adminEmail?: string | null;
  adminName?: string | null;
  adminRole?: AdminRole;
  permissions?: ResolvedPermissionMatrix;
}

interface AdminNavItem {
  href: string;
  label: string;
  icon: string;
  section: AdminPermissionSection;
  anyOfSections?: AdminPermissionSection[];
}

const NAV_GROUPS: Array<{ title: string; items: AdminNavItem[] }> = [
  {
    title: "Overview",
    items: [
      { href: "/admin", label: "Dashboard", icon: "📊", section: "overview" },
      { href: "/admin/analytics", label: "Analytics", icon: "📈", section: "overview" },
    ],
  },
  {
    title: "Governance & Access",
    items: [
      { href: "/admin/administrators", label: "Administrator Management", icon: "🔐", section: "administrators" },
      { href: "/admin/audit-logs", label: "Activity Logs", icon: "📜", section: "audit_logs" },
      { href: "/admin/settings", label: "Platform Settings", icon: "⚙️", section: "settings" },
    ],
  },
  {
    title: "Finance & Monetisation",
    items: [
      {
        href: "/admin/finance",
        label: "Revenue & Monetisation",
        icon: "🏦",
        section: "finance_transactions",
        anyOfSections: [
          "finance_transactions",
          "financial_reports",
          "subscriptions",
          "content_marketing",
          "revenue_controls",
        ],
      },
      { href: "/admin/payouts", label: "Payouts & Wallets", icon: "💸", section: "wallets_payouts" },
      { href: "/admin/revenue-controls", label: "Revenue Stream Controls", icon: "⚡", section: "revenue_controls" },
    ],
  },
  {
    title: "Users & Directory",
    items: [
      { href: "/admin/users", label: "User Accounts", icon: "👥", section: "users" },
      { href: "/admin/professionals", label: "Professionals", icon: "👷", section: "professionals" },
      { href: "/admin/paid-verifications", label: "Paid Verification", icon: "✓", section: "verifications" },
      { href: "/admin/verifications", label: "ID Verifications", icon: "🛡️", section: "verifications" },
      { href: "/admin/jobs", label: "Jobs & Vacancies", icon: "💼", section: "jobs" },
      { href: "/admin/businesses", label: "Businesses", icon: "🏢", section: "businesses" },
      { href: "/admin/directories", label: "Directories & Content", icon: "🗂️", section: "content_marketing" },
      { href: "/admin/categories", label: "Service Categories", icon: "📁", section: "services_catalogue" },
      { href: "/admin/services", label: "Services", icon: "🛠️", section: "services_catalogue" },
    ],
  },
  {
    title: "Bookings & Support",
    items: [
      { href: "/admin/bookings", label: "Bookings", icon: "📋", section: "bookings" },
      { href: "/admin/quotations", label: "Quotes", icon: "📑", section: "bookings" },
      { href: "/admin/support", label: "Customer Support", icon: "💬", section: "disputes_support" },
      { href: "/admin/reviews", label: "Reviews", icon: "⭐", section: "disputes_support" },
      { href: "/admin/risk-flags", label: "Safety Flags", icon: "🚩", section: "disputes_support" },
      { href: "/admin/notifications", label: "Notifications", icon: "🔔", section: "notifications" },
    ],
  },
];

export function AdminSidebar({
  adminEmail = "admin@easylife.ng",
  adminName = "Administrator",
  adminRole = "super_admin",
  permissions,
}: AdminSidebarProps) {
  const pathname = usePathname();
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  const visibleGroups = useMemo(() => {
    if (!permissions) return NAV_GROUPS;
    return NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        item.anyOfSections
          ? item.anyOfSections.some((sec) => Boolean(permissions[sec]?.read))
          : Boolean(permissions[item.section]?.read)
      ),
    })).filter((group) => group.items.length > 0);
  }, [permissions]);

  const roleMeta = ADMIN_ROLE_MAP[adminRole];

  return (
    <>
      {/* Mobile Top Header */}
      <div className="lg:hidden flex items-center justify-between bg-slate-900 text-white px-4 py-3 border-b border-slate-800 sticky top-0 z-40">
        <div className="flex items-center gap-2.5">
          <EasyLifeLogo theme="dark" size="sm" />
          <span className="px-2 py-0.5 rounded bg-[#E8590C]/20 text-[#E8590C] font-bold text-xs uppercase tracking-wider">
            {roleMeta.shortLabel}
          </span>
        </div>
        <button
          onClick={() => setIsMobileOpen(!isMobileOpen)}
          className="p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
          aria-label="Toggle admin menu"
        >
          {isMobileOpen ? "✕" : "☰"}
        </button>
      </div>

      {/* Backdrop for mobile */}
      {isMobileOpen && (
        <div
          onClick={() => setIsMobileOpen(false)}
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-40 lg:hidden"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 w-72 bg-slate-900 text-slate-300 flex flex-col border-r border-slate-800 transition-transform duration-200 ease-in-out lg:translate-x-0 ${
          isMobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Top Branding */}
        <div className="h-20 px-5 flex items-center justify-between border-b border-slate-800 shrink-0">
          <Link href="/admin" className="flex items-center gap-2">
            <EasyLifeLogo theme="dark" size="sm" />
          </Link>
          <span className="px-2 py-0.5 rounded bg-[#E8590C]/20 text-[#E8590C] font-bold text-xs uppercase tracking-wider">
            {roleMeta.shortLabel}
          </span>
        </div>

        {/* Scrollable Permission-Filtered Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-4 py-5 space-y-6">
          {visibleGroups.map((group) => (
            <div key={group.title}>
              <div className="px-3 mb-2 text-xs font-extrabold uppercase tracking-wider text-slate-400">
                {group.title}
              </div>
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const isActive =
                    item.href === "/admin"
                      ? pathname === "/admin"
                      : pathname.startsWith(item.href);

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setIsMobileOpen(false)}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold transition ${
                          isActive
                            ? "bg-[#E8590C] text-white shadow-xs"
                            : "text-slate-300 hover:text-white hover:bg-slate-800/60"
                        }`}
                      >
                        <span className="text-base">{item.icon}</span>
                        <span>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Multi-Role Quick Switcher */}
        <RoleSwitcher variant="sidebar" />

        {/* Admin User Footer Profile & Security Badge */}
        <div className="p-4 border-t border-slate-800 bg-slate-950/40 shrink-0 space-y-2.5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-slate-800 text-[#E8590C] font-black flex items-center justify-center text-sm border border-slate-700">
              {adminName ? adminName.charAt(0).toUpperCase() : "A"}
            </div>
            <div className="overflow-hidden flex-1">
              <div className="text-sm font-bold text-white truncate">{adminName}</div>
              <div className="text-xs text-slate-400 truncate">{adminEmail}</div>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between text-xs">
            <ThemeToggle />
            <form action={logoutAction}>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-red-600/80 text-slate-200 hover:text-white font-bold transition"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>
    </>
  );
}
