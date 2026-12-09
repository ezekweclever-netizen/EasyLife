"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { EasyLifeLogo } from "@/components/ui/logo";
import { logoutAction } from "@/app/actions/profile";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import {
  DashboardDrawer,
  type DashboardDrawerItem,
} from "@/components/navigation/dashboard-drawer";

interface ProHeaderProps {
  businessName?: string;
  userEmail?: string | null;
  avatarUrl?: string | null;
  pendingRequestsCount?: number;
  activeBookingsCount?: number;
  unreadMessagesCount?: number;
  unreadNotificationsCount?: number;
}

export function ProHeader({
  businessName = "Professional",
  userEmail,
  avatarUrl,
  pendingRequestsCount = 0,
  activeBookingsCount = 0,
  unreadMessagesCount = 0,
  unreadNotificationsCount = 0,
}: ProHeaderProps) {
  const pathname = usePathname() ?? "/pro/dashboard";
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [currentTabParam, setCurrentTabParam] = useState<string>("");
  const [liveUnreadMessages, setLiveUnreadMessages] = useState(unreadMessagesCount);
  const [liveUnreadNotifications, setLiveUnreadNotifications] = useState(unreadNotificationsCount);

  useEffect(() => {
    setLiveUnreadMessages(unreadMessagesCount);
  }, [unreadMessagesCount]);

  useEffect(() => {
    setLiveUnreadNotifications(unreadNotificationsCount);
  }, [unreadNotificationsCount]);

  useEffect(() => {
    setIsDrawerOpen(false);
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      setCurrentTabParam(sp.get("tab") || "");
    }
  }, [pathname]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncTab = () => {
      const sp = new URLSearchParams(window.location.search);
      setCurrentTabParam(sp.get("tab") || "");
    };
    if (isDrawerOpen) syncTab();
    window.addEventListener("popstate", syncTab);
    return () => window.removeEventListener("popstate", syncTab);
  }, [isDrawerOpen]);

  useEffect(() => {
    const handleUnreadSync = (event: Event) => {
      const detail = (event as CustomEvent<{ unreadMessages?: number }>).detail;
      if (typeof detail?.unreadMessages === "number") {
        setLiveUnreadMessages(detail.unreadMessages);
      }
    };
    const handleNotifSync = (event: Event) => {
      const detail = (event as CustomEvent<{ unreadCount?: number }>).detail;
      if (typeof detail?.unreadCount === "number") {
        setLiveUnreadNotifications(detail.unreadCount);
      }
    };
    window.addEventListener("easylife:unread-sync", handleUnreadSync);
    window.addEventListener("easylife:notifications-sync", handleNotifSync);
    return () => {
      window.removeEventListener("easylife:unread-sync", handleUnreadSync);
      window.removeEventListener("easylife:notifications-sync", handleNotifSync);
    };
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
      active:
        pathname === "/pro/jobs" ||
        pathname.startsWith("/pro/jobs/") ||
        pathname.startsWith("/pro/quotations"),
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

  const isOnEarnings = pathname === "/pro/earnings" || pathname.startsWith("/pro/earnings/");
  const isOnProProfile = pathname === "/pro/profile" || pathname.startsWith("/pro/profile/");

  const drawerItems: DashboardDrawerItem[] = [
    {
      id: "pro-home",
      label: "Home",
      href: "/pro/dashboard",
      section: "Workspace",
      active: pathname === "/pro" || pathname === "/pro/dashboard",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    },
    {
      id: "pro-jobs",
      label: "Available Jobs",
      href: "/pro/jobs?tab=requests",
      section: "Workspace",
      active: pathname === "/pro/jobs" || pathname.startsWith("/pro/jobs/"),
      badge: pendingRequestsCount,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        </svg>
      ),
    },
    {
      id: "pro-requests",
      label: "Booking Requests",
      href: "/pro/quotations",
      section: "Workspace",
      active: pathname.startsWith("/pro/quotations"),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
    },
    {
      id: "pro-bookings",
      label: "My Bookings",
      href: "/pro/bookings",
      section: "Workspace",
      active: pathname.startsWith("/pro/bookings"),
      badge: activeBookingsCount,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      ),
    },
    {
      id: "pro-messages",
      label: "Messages",
      href: "/pro/messages",
      section: "Communication",
      active: pathname.startsWith("/pro/messages"),
      badge: liveUnreadMessages,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
      ),
    },
    {
      id: "pro-notifications",
      label: "Notifications",
      href: "/pro/notifications",
      section: "Communication",
      active: pathname.startsWith("/pro/notifications"),
      badge: liveUnreadNotifications,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
      ),
    },
    {
      id: "pro-earnings",
      label: "My Wallet & Earnings",
      href: "/pro/earnings?tab=transactions",
      section: "Finance",
      active: isOnEarnings && currentTabParam !== "withdrawals",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
        </svg>
      ),
    },
    {
      id: "pro-withdrawals",
      label: "Withdrawals",
      href: "/pro/earnings?tab=withdrawals",
      section: "Finance",
      active: isOnEarnings && currentTabParam === "withdrawals",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
        </svg>
      ),
    },
    {
      id: "pro-services",
      label: "My Services",
      href: "/pro/profile?tab=services",
      section: "Account & Profile",
      active: isOnProProfile && currentTabParam === "services",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      ),
    },
    {
      id: "pro-profile",
      label: "My Profile",
      href: "/pro/profile?tab=details",
      section: "Account & Profile",
      active:
        isOnProProfile &&
        currentTabParam !== "services" &&
        currentTabParam !== "verification" &&
        currentTabParam !== "locations",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      ),
    },
    {
      id: "pro-verified",
      label: "Get Verified",
      href: "/pro/profile?tab=verification",
      section: "Account & Profile",
      active: isOnProProfile && currentTabParam === "verification",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      ),
    },
    {
      id: "pro-settings",
      label: "Settings",
      href: "/pro/profile?tab=locations",
      section: "Account & Profile",
      active: isOnProProfile && currentTabParam === "locations",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
        </svg>
      ),
    },
    {
      id: "pro-help",
      label: "Help & Support",
      href: "/contact",
      section: "Support",
      active: pathname === "/contact",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
  ];

  const initials =
    businessName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || "PR";

  return (
    <>
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#181B1F]/95 backdrop-blur-md border-b border-[#E6E0D8] dark:border-[#2E343B]">
        <div className="max-w-5xl mx-auto px-3 sm:px-6">
          <div className="flex items-center justify-between h-18 sm:h-20 gap-2 sm:gap-3">
            {/* Left: Top-Left Hamburger + Brand + PRO Pill */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0">
              <button
                type="button"
                onClick={() => setIsDrawerOpen(true)}
                aria-label="Open professional menu"
                aria-expanded={isDrawerOpen}
                aria-controls="pro-mobile-drawer"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#1F2328] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] hover:text-[#E8590C] transition-colors shrink-0 cursor-pointer"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              </button>

              <Link
                href="/pro/dashboard"
                className="flex items-center gap-1.5 sm:gap-2 shrink-0"
              >
                <EasyLifeLogo theme="light" size="md" className="max-sm:[&_img]:h-[50px]" />
                <span className="px-1.5 sm:px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-[#1F2328] text-[#E8590C] rounded-md whitespace-nowrap">
                  PRO
                </span>
              </Link>
            </div>

            {/* Center: Clean Desktop Nav (hidden on mobile where Bottom Nav takes over) */}
            <nav aria-label="Professional Navigation" className="hidden lg:flex items-center gap-1">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={item.active ? "page" : undefined}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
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
                initialUnreadCount={liveUnreadNotifications}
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

      {/* Professional Slide-Out Hamburger Drawer (Mobile, Tablet & Desktop) */}
      <DashboardDrawer
        id="pro-mobile-drawer"
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        roleLabel="Pro"
        userName={businessName}
        userSubtitle={userEmail || "Verified Professional"}
        avatarUrl={avatarUrl}
        items={drawerItems}
        onLogoutAction={logoutAction}
        homeHref="/pro/dashboard"
      />
    </>
  );
}
