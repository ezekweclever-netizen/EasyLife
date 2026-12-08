"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { EasyLifeLogo } from "@/components/ui/logo";
import { logoutAction } from "@/app/actions/profile";
import { ThemeToggle } from "@/components/ui/theme-toggle";

interface ProHeaderProps {
  businessName?: string;
  avatarUrl?: string | null;
  pendingRequestsCount?: number;
  activeBookingsCount?: number;
  unreadMessagesCount?: number;
  unreadNotificationsCount?: number;
}

export function ProHeader({
  businessName = "Professional",
  avatarUrl,
  pendingRequestsCount = 0,
  activeBookingsCount = 0,
  unreadMessagesCount = 0,
  unreadNotificationsCount = 0,
}: ProHeaderProps) {
  const pathname = usePathname() ?? "/pro/dashboard";
  const [liveUnreadMessages, setLiveUnreadMessages] = useState(unreadMessagesCount);

  useEffect(() => {
    setLiveUnreadMessages(unreadMessagesCount);
  }, [unreadMessagesCount]);

  useEffect(() => {
    const handleUnreadSync = (event: Event) => {
      const detail = (event as CustomEvent<{ unreadMessages?: number }>).detail;
      if (typeof detail?.unreadMessages === "number") {
        setLiveUnreadMessages(detail.unreadMessages);
      }
    };
    window.addEventListener("easylife:unread-sync", handleUnreadSync);
    return () => window.removeEventListener("easylife:unread-sync", handleUnreadSync);
  }, []);

  const navItems = [
    {
      label: "Home",
      href: "/pro/dashboard",
      active: pathname === "/pro" || pathname === "/pro/dashboard",
      badge: 0,
    },
    {
      label: "Jobs",
      href: "/pro/jobs",
      active: pathname === "/pro/jobs" || pathname.startsWith("/pro/jobs/") || pathname.startsWith("/pro/quotations"),
      badge: pendingRequestsCount,
    },
    {
      label: "Bookings",
      href: "/pro/bookings",
      active: pathname.startsWith("/pro/bookings"),
      badge: activeBookingsCount,
    },
    {
      label: "Messages",
      href: "/pro/messages",
      active: pathname.startsWith("/pro/messages"),
      badge: liveUnreadMessages,
    },
    {
      label: "Earnings",
      href: "/pro/earnings",
      active: pathname.startsWith("/pro/earnings"),
      badge: 0,
    },
    {
      label: "Profile",
      href: "/pro/profile",
      active: pathname.startsWith("/pro/profile"),
      badge: 0,
    },
  ];

  const initials = businessName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "PR";

  return (
    <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#181B1F]/95 backdrop-blur-md border-b border-[#E6E0D8] dark:border-[#2E343B]">
      <div className="max-w-5xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-14 sm:h-16 gap-3">
          {/* Left: Clean Brand + PRO Pill */}
          <Link href="/pro/dashboard" className="flex items-center gap-2 shrink-0 max-sm:[&_img]:h-9">
            <EasyLifeLogo theme="light" size="sm" />
            <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-[#1F2328] text-[#E8590C] rounded-md whitespace-nowrap">
              PRO
            </span>
          </Link>

          {/* Center: Clean 5-Section Desktop Nav (hidden on mobile where Bottom Nav takes over) */}
          <nav aria-label="Professional Navigation" className="hidden lg:flex items-center gap-1">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
                  item.active
                    ? "bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] dark:text-[#F06A1F]"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <span>{item.label}</span>
                {item.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#E8590C] text-white leading-none">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </Link>
            ))}
          </nav>

          {/* Right: Lightweight Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Link
              href="/pro/messages"
              aria-label={`Messages (${liveUnreadMessages} unread)`}
              title="Messages"
              className={`relative inline-flex items-center justify-center w-9 h-9 rounded-full border transition shrink-0 ${
                pathname.startsWith("/pro/messages")
                  ? "bg-[#FCEBDD] dark:bg-[#E8590C]/20 border-[#E8590C]/40 text-[#E8590C]"
                  : "bg-[#FAF7F3] dark:bg-[#1F2328] border-[#E6E0D8] dark:border-[#2E343B] text-slate-600 dark:text-slate-300 hover:border-[#E8590C] hover:text-[#E8590C]"
              }`}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                />
              </svg>
              {liveUnreadMessages > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#E8590C] text-white text-[9px] font-extrabold flex items-center justify-center ring-2 ring-white dark:ring-[#181B1F]">
                  {liveUnreadMessages > 9 ? "9+" : liveUnreadMessages}
                </span>
              )}
            </Link>

            <NotificationBell
              initialUnreadCount={unreadNotificationsCount}
              notificationsHref="/pro/notifications"
            />
            <div className="hidden sm:block">
              <ThemeToggle compact />
            </div>

            <Link
              href="/pro/profile"
              className="w-9 h-9 rounded-full bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-center overflow-hidden hover:ring-2 hover:ring-[#E8590C] transition shrink-0"
              aria-label="Open Profile"
              title="Profile & Settings"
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
                <span className="text-xs font-bold text-[#E8590C]">{initials}</span>
              )}
            </Link>

            <form action={logoutAction} className="hidden lg:block shrink-0">
              <button
                type="submit"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2E343B] hover:border-red-200 transition cursor-pointer whitespace-nowrap"
              >
                Sign Out
              </button>
            </form>
          </div>
        </div>
      </div>
    </header>
  );
}
