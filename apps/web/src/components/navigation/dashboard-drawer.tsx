"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { EasyLifeLogo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export interface DashboardDrawerItem {
  id: string;
  label: string;
  href: string;
  icon: React.ReactNode;
  active: boolean;
  badge?: number;
  section?: string;
}

export interface DashboardDrawerProps {
  id: string;
  isOpen: boolean;
  onClose: () => void;
  roleLabel: string;
  userName: string;
  userSubtitle?: string | null;
  avatarUrl?: string | null;
  items: DashboardDrawerItem[];
  onLogoutAction: () => Promise<void> | void;
  homeHref: string;
  footerExtra?: React.ReactNode;
}

export function DashboardDrawer({
  id,
  isOpen,
  onClose,
  roleLabel,
  userName,
  userSubtitle,
  avatarUrl,
  items,
  onLogoutAction,
  homeHref,
  footerExtra,
}: DashboardDrawerProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  // Lock background page scroll while drawer is open + Escape key dismiss
  useEffect(() => {
    if (!isOpen) return;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    // Focus close button for keyboard accessibility
    requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  // Group items preserving declared section order
  const sections: Array<{ name: string; items: DashboardDrawerItem[] }> = [];
  for (const item of items) {
    const secName = item.section || "Navigation";
    let group = sections.find((s) => s.name === secName);
    if (!group) {
      group = { name: secName, items: [] };
      sections.push(group);
    }
    group.items.push(item);
  }

  const initial = (userName.trim().charAt(0) || "E").toUpperCase();

  return (
    <div
      id={id}
      role="dialog"
      aria-modal="true"
      aria-label={`${roleLabel} navigation menu`}
      aria-hidden={!isOpen}
      className={`fixed inset-0 z-50 transition-opacity duration-200 ${
        isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
      }`}
    >
      {/* Dimmed Backdrop (tap outside to close) */}
      <div
        onClick={onClose}
        aria-hidden="true"
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
      />

      {/* Slide-Out Drawer Panel */}
      <aside
        className={`relative z-10 h-full w-[288px] max-w-[85vw] bg-white dark:bg-[#181B1F] border-r border-[#E6E0D8] dark:border-[#2E343B] shadow-2xl flex flex-col transition-transform duration-200 ease-out ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Top Brand + Close Button */}
        <div className="px-4 h-16 border-b border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-between gap-2 shrink-0">
          <Link
            href={homeHref}
            onClick={onClose}
            className="flex items-center gap-2 min-w-0 [&_img]:h-8"
          >
            <EasyLifeLogo theme="light" size="sm" />
            <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] whitespace-nowrap">
              {roleLabel}
            </span>
          </Link>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328] transition-colors shrink-0 cursor-pointer"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* User Identity Strip */}
        <div className="px-4 py-3.5 border-b border-[#E6E0D8]/70 dark:border-[#2E343B] bg-[#FAF7F3]/70 dark:bg-[#15181C]/70 flex items-center gap-3 shrink-0">
          <div className="w-10 h-10 rounded-full bg-[#1F2328] text-white border border-[#E8590C]/35 flex items-center justify-center font-bold text-sm overflow-hidden shrink-0">
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatarUrl} alt={userName} className="w-full h-full object-cover" />
            ) : (
              initial
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] truncate">
              {userName}
            </p>
            {userSubtitle && (
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] truncate">
                {userSubtitle}
              </p>
            )}
          </div>
        </div>

        {/* Vertically Scrollable Menu List */}
        <nav
          aria-label={`${roleLabel} drawer links`}
          className="flex-1 overflow-y-auto overscroll-contain px-3 py-3 space-y-4"
        >
          {sections.map((section) => (
            <div key={section.name} className="space-y-1">
              <p className="px-3 text-[10px] font-extrabold uppercase tracking-wider text-[#4A525C] dark:text-[#C3C8CF]/80">
                {section.name}
              </p>
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const badgeCount = typeof item.badge === "number" && item.badge > 0 ? item.badge : 0;
                  return (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        onClick={onClose}
                        aria-current={item.active ? "page" : undefined}
                        className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-sm transition-colors min-h-[46px] ${
                          item.active
                            ? "bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] font-bold border border-[#E8590C]/25"
                            : "text-[#1F2328] dark:text-[#FAF7F3] font-medium hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328] hover:text-[#E8590C]"
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0">
                            {item.icon}
                          </span>
                          <span className="truncate">{item.label}</span>
                        </span>

                        {badgeCount > 0 && (
                          <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#E8590C] text-white text-[10px] font-extrabold leading-none shrink-0">
                            {badgeCount > 99 ? "99+" : badgeCount}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Pinned Footer: Appearance + Extra + Logout */}
        <div className="p-3 border-t border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3]/70 dark:bg-[#15181C]/70 space-y-2.5 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {footerExtra}

          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF]">
              Theme
            </span>
            <ThemeToggle compact />
          </div>

          <form action={onLogoutAction}>
            <button
              type="submit"
              onClick={onClose}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-[#C53030] dark:text-red-400 bg-white dark:bg-[#1F2328] border border-red-200 dark:border-red-900/60 hover:bg-[#FDE8E8] dark:hover:bg-red-950/40 transition-colors min-h-[44px] cursor-pointer"
            >
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
                />
              </svg>
              <span>Logout</span>
            </button>
          </form>
        </div>
      </aside>
    </div>
  );
}
