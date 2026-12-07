"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

interface ProBottomNavProps {
  pendingRequestsCount?: number;
  activeBookingsCount?: number;
}

export function ProBottomNav({
  pendingRequestsCount = 0,
  activeBookingsCount = 0,
}: ProBottomNavProps) {
  const pathname = usePathname() ?? "/pro/dashboard";

  const tabs = [
    {
      label: "Home",
      href: "/pro/dashboard",
      isActive: pathname === "/pro" || pathname === "/pro/dashboard",
      badge: 0,
      icon: (active: boolean) => (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5" />
        </svg>
      ),
    },
    {
      label: "Jobs",
      href: "/pro/jobs",
      isActive: pathname === "/pro/jobs" || pathname.startsWith("/pro/jobs/") || pathname.startsWith("/pro/quotations"),
      badge: pendingRequestsCount,
      icon: (active: boolean) => (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="7" width="18" height="13" rx="2" />
          <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          <path d="M3 12h18" />
        </svg>
      ),
    },
    {
      label: "Bookings",
      href: "/pro/bookings",
      isActive: pathname.startsWith("/pro/bookings"),
      badge: activeBookingsCount,
      icon: (active: boolean) => (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path d="M8 2v4M16 2v4M3 10h18" />
          <path d="m9 15 2 2 4-4" />
        </svg>
      ),
    },
    {
      label: "Earnings",
      href: "/pro/earnings",
      isActive: pathname.startsWith("/pro/earnings"),
      badge: 0,
      icon: (active: boolean) => (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 7a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v2h-5a3 3 0 0 0 0 6h5v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
          <path d="M21 10h-6a2 2 0 1 0 0 4h6v-4Z" />
        </svg>
      ),
    },
    {
      label: "Profile",
      href: "/pro/profile",
      isActive: pathname.startsWith("/pro/profile") || pathname.startsWith("/pro/messages") || pathname.startsWith("/pro/register"),
      badge: 0,
      icon: (active: boolean) => (
        <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.4 : 1.9} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20a8 8 0 0 1 16 0" />
        </svg>
      ),
    },
  ];

  return (
    <nav
      aria-label="Professional Mobile Navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#181B1F]/95 backdrop-blur-md border-t border-[#E6E0D8] dark:border-[#2E343B] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 max-w-lg mx-auto">
        {tabs.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={tab.isActive ? "page" : undefined}
            className={`relative flex flex-col items-center justify-center min-h-[60px] py-2 px-1 text-[11px] font-semibold transition-colors ${
              tab.isActive
                ? "text-[#E8590C] dark:text-[#F06A1F]"
                : "text-slate-500 dark:text-slate-400 active:text-slate-900 dark:active:text-white"
            }`}
          >
            <span
              className={`relative flex items-center justify-center w-9 h-7 rounded-full transition-colors ${
                tab.isActive ? "bg-[#FCEBDD] dark:bg-[#E8590C]/20" : ""
              }`}
            >
              {tab.icon(tab.isActive)}
              {tab.badge > 0 && (
                <span className="absolute -top-1 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E8590C] text-white text-[10px] font-bold flex items-center justify-center leading-none">
                  {tab.badge > 99 ? "99+" : tab.badge}
                </span>
              )}
            </span>
            <span className="mt-0.5 leading-tight truncate max-w-full">{tab.label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
