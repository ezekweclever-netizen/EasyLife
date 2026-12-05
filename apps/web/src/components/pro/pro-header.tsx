"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ProfessionalVerificationStatus } from "@/lib/supabase/pro";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { EasyLifeLogo } from "@/components/ui/logo";
import { logoutAction } from "@/app/actions/profile";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { RoleSwitcher } from "@/components/auth/role-switcher";

interface ProHeaderProps {
  businessName?: string;
  verificationStatus?: ProfessionalVerificationStatus;
  primaryCity?: string;
  avatarUrl?: string | null;
  activeJobsCount?: number;
}

export function ProHeader({
  businessName = "Service Professional",
  verificationStatus = "unsubmitted",
  primaryCity = "Port Harcourt",
  avatarUrl,
  activeJobsCount = 0,
}: ProHeaderProps) {
  const pathname = usePathname() ?? "/";
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const toggleButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        drawerRef.current &&
        !drawerRef.current.contains(target) &&
        toggleButtonRef.current &&
        !toggleButtonRef.current.contains(target)
      ) {
        setMobileMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileMenuOpen]);

  const navItems = [
    { label: "Dashboard", href: "/pro/dashboard", icon: "grid" },
    { label: "Job Requests", href: "/pro/jobs", icon: "briefcase", badge: activeJobsCount > 0 ? activeJobsCount : undefined },
    { label: "Quotations", href: "/pro/quotations", icon: "file-text" },
    { label: "Messages", href: "/pro/messages", icon: "message-square" },
    { label: "Earnings", href: "/pro/earnings", icon: "wallet" },
    { label: "Get Verified", href: "/pro/dashboard#get-verified", icon: "shield" },
    { label: "Profile", href: "/pro/profile", icon: "user" },
  ];

  // Map verification status to badge display
  let badgeText = "Unverified";
  let badgeClass = "bg-slate-100 text-slate-700 border-slate-300";
  let badgeDotClass = "bg-slate-400";

  if (verificationStatus === "approved") {
    badgeText = "Verified Pro";
    badgeClass = "bg-emerald-50 text-emerald-700 border-emerald-300";
    badgeDotClass = "bg-emerald-500";
  } else if (verificationStatus === "pending") {
    badgeText = "Under Review";
    badgeClass = "bg-amber-50 text-amber-700 border-amber-300";
    badgeDotClass = "bg-amber-500 animate-pulse";
  } else if (verificationStatus === "rejected") {
    badgeText = "Rejected";
    badgeClass = "bg-red-50 text-red-700 border-red-300";
    badgeDotClass = "bg-red-500";
  } else if (verificationStatus === "suspended") {
    badgeText = "Suspended";
    badgeClass = "bg-red-50 text-red-700 border-red-300";
    badgeDotClass = "bg-red-500";
  }

  return (
    <header className="sticky top-0 z-40 bg-white dark:bg-[#1F2328] border-b border-[#E6E0D8] dark:border-[#2E343B]">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 sm:h-18 gap-2 sm:gap-3">
          {/* Left: Brand & Pro Badge */}
          <div className="flex items-center gap-3 xl:gap-4 shrink-0">
            <Link href="/pro/dashboard" className="flex items-center gap-2 shrink-0 max-sm:[&_img]:h-12">
              <EasyLifeLogo theme="light" size="sm" />
              <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider bg-[#1F2328] text-[#E8590C] rounded whitespace-nowrap shrink-0">
                PRO
              </span>
            </Link>

            {/* Desktop Navigation (>= 1280px) */}
            <nav aria-label="Professional Primary" className="hidden xl:flex items-center gap-0.5">
              {navItems.map((item) => {
                const isActive = pathname === item.href || (item.href !== "/pro/dashboard" && pathname?.startsWith(item.href));
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`relative px-2.5 2xl:px-3 py-2 rounded-lg text-[13.5px] 2xl:text-[15px] font-medium transition-colors whitespace-nowrap shrink-0 inline-flex items-center ${
                      isActive
                        ? "text-[#E8590C] dark:text-[#F06A1F] bg-[#FCEBDD] dark:bg-[#E8590C]/20 font-semibold"
                        : "text-[#4A525C] dark:text-[#C3C8CF] hover:text-[#1F2328] dark:hover:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.badge !== undefined && (
                      <span className="ml-1.5 px-1.5 py-0.2 rounded-full text-xs font-bold bg-[#E8590C] text-white">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right: Verification Status & Account Info */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Notification Bell */}
            <NotificationBell />

            {/* Verification Status Pill */}
            <div
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border whitespace-nowrap shrink-0 ${badgeClass}`}
            >
              <span className={`w-2 h-2 rounded-full ${badgeDotClass}`} />
              <span>{badgeText}</span>
            </div>

            {/* Business info snippet */}
            <div className="hidden 2xl:flex flex-col text-right shrink-0">
              <span className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] truncate max-w-[140px]">
                {businessName}
              </span>
              <span className="text-xs text-[#4A525C] dark:text-[#C3C8CF]">{primaryCity}</span>
            </div>

            {/* Avatar / Profile quick link */}
            <Link
              href="/pro/profile"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-center overflow-hidden hover:ring-2 hover:ring-[#E8590C] transition shrink-0"
              title="Manage Profile"
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt={businessName}
                  width={36}
                  height={36}
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-bold text-[#E8590C]">
                  {businessName.slice(0, 2).toUpperCase()}
                </span>
              )}
            </Link>

            {/* Multi-Role Switcher */}
            <RoleSwitcher variant="header" />

            {/* Theme Toggle */}
            <ThemeToggle compact />

            {/* Sign Out */}
            <form action={logoutAction} className="hidden md:block shrink-0">
              <button
                type="submit"
                className="text-xs text-[#C53030] dark:text-[#C53030] hover:bg-[#FDE8E8] dark:hover:bg-[#C53030]/20 font-semibold px-2.5 py-1.5 rounded-lg border border-[#F8B4B4] transition cursor-pointer whitespace-nowrap"
              >
                Sign Out
              </button>
            </form>

            {/* Mobile & Tablet menu toggle button (< 1280px) */}
            <button
              ref={toggleButtonRef}
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="xl:hidden p-2 rounded-lg text-[#4A525C] dark:text-[#C3C8CF] hover:text-[#1F2328] dark:hover:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328] cursor-pointer shrink-0"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                {mobileMenuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet navigation drawer */}
      {mobileMenuOpen && (
        <div
          ref={drawerRef}
          className="xl:hidden border-t border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] px-4 pt-2 pb-4 space-y-1 shadow-lg"
        >
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== "/pro/dashboard" && pathname?.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center justify-between px-3 py-2.5 rounded-lg text-base font-medium ${
                  isActive
                    ? "text-[#E8590C] dark:text-[#F06A1F] bg-[#FCEBDD] dark:bg-[#E8590C]/20 font-semibold"
                    : "text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
                }`}
              >
                <span>{item.label}</span>
                {item.badge !== undefined && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[#E8590C] text-white">
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
          {/* Mobile Role Switcher */}
          <div className="py-2">
            <RoleSwitcher variant="mobile" onSelect={() => setMobileMenuOpen(false)} />
          </div>

          <div className="pt-3 border-t border-[#E6E0D8] dark:border-[#2E343B] mt-2 flex items-center justify-between gap-3">
            <Link
              href="/dashboard"
              onClick={() => setMobileMenuOpen(false)}
              className="text-sm font-semibold text-[#E8590C] hover:underline"
            >
              Switch to Customer Mode →
            </Link>
            <form action={logoutAction}>
              <button
                type="submit"
                className="text-sm font-semibold text-[#C53030] hover:underline cursor-pointer"
              >
                Sign Out
              </button>
            </form>
          </div>
        </div>
      )}
    </header>
  );
}
