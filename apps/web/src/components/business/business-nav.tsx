"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { EasyLifeLogo } from "@/components/ui/logo";
import { logoutAction } from "@/app/actions/profile";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { NotificationBell } from "@/components/notifications/notification-bell";
import {
  DashboardDrawer,
  type DashboardDrawerItem,
} from "@/components/navigation/dashboard-drawer";

export interface BusinessNavProps {
  businessName: string;
  businessCity?: string;
  userEmail?: string | null;
  avatarUrl?: string | null;
  unreadMessagesCount?: number;
  unreadNotificationsCount?: number;
  openJobsCount?: number;
  activeBookingsCount?: number;
}

export function BusinessNav({
  businessName,
  businessCity = "Port Harcourt",
  userEmail,
  avatarUrl,
  unreadMessagesCount = 0,
  unreadNotificationsCount = 0,
  openJobsCount = 0,
  activeBookingsCount = 0,
}: BusinessNavProps) {
  const pathname = usePathname() ?? "/business";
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
    window.addEventListener("easylife:business-tab-sync", syncTab);
    return () => {
      window.removeEventListener("popstate", syncTab);
      window.removeEventListener("easylife:business-tab-sync", syncTab);
    };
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

  const isOnBusinessRoot = pathname === "/business";
  const effectiveTab = currentTabParam || "home";

  const initials = (businessName || "BE")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  const desktopLinks = [
    {
      label: "Home",
      href: "/business?tab=home",
      active: isOnBusinessRoot && effectiveTab === "home",
      badge: 0,
    },
    {
      label: "Profile & Listings",
      href: "/business?tab=profile",
      active: isOnBusinessRoot && (effectiveTab === "profile" || effectiveTab === "services"),
      badge: 0,
    },
    {
      label: "Jobs",
      href: "/business?tab=jobs",
      active: isOnBusinessRoot && effectiveTab === "jobs",
      badge: openJobsCount,
    },
    {
      label: "Bookings",
      href: "/business?tab=bookings",
      active: isOnBusinessRoot && effectiveTab === "bookings",
      badge: activeBookingsCount,
    },
    {
      label: "Messages",
      href: "/messages",
      active: pathname.startsWith("/messages"),
      badge: liveUnreadMessages,
    },
  ];

  const drawerItems: DashboardDrawerItem[] = [
    {
      id: "biz-home",
      label: "Dashboard Home",
      href: "/business?tab=home",
      section: "Workspace",
      active: isOnBusinessRoot && effectiveTab === "home",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    },
    {
      id: "biz-profile",
      label: "Business Profile",
      href: "/business?tab=profile",
      section: "Workspace",
      active: isOnBusinessRoot && effectiveTab === "profile",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
        </svg>
      ),
    },
    {
      id: "biz-services",
      label: "Services & Listings",
      href: "/business?tab=services",
      section: "Workspace",
      active: isOnBusinessRoot && effectiveTab === "services",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A2 2 0 013 12V7a4 4 0 014-4z" />
        </svg>
      ),
    },
    {
      id: "biz-bookings",
      label: "Bookings & Service Requests",
      href: "/business?tab=bookings",
      section: "Workspace",
      active: isOnBusinessRoot && effectiveTab === "bookings",
      badge: activeBookingsCount,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
        </svg>
      ),
    },
    {
      id: "biz-jobs",
      label: "Jobs & Recruitment",
      href: "/business?tab=jobs",
      section: "Workspace",
      active: isOnBusinessRoot && effectiveTab === "jobs",
      badge: openJobsCount,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        </svg>
      ),
    },
    {
      id: "biz-messages",
      label: "Messages",
      href: "/messages",
      section: "Communication",
      active: pathname.startsWith("/messages"),
      badge: liveUnreadMessages,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
      ),
    },
    {
      id: "biz-notifications",
      label: "Notifications",
      href: "/notifications",
      section: "Communication",
      active: pathname.startsWith("/notifications"),
      badge: liveUnreadNotifications,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
      ),
    },
    {
      id: "biz-payments",
      label: "Subscriptions & Payments",
      href: "/business?tab=payments",
      section: "Account & Billing",
      active: isOnBusinessRoot && effectiveTab === "payments",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
        </svg>
      ),
    },
    {
      id: "biz-verification",
      label: "Verification",
      href: "/business?tab=verification",
      section: "Account & Billing",
      active: isOnBusinessRoot && effectiveTab === "verification",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      ),
    },
    {
      id: "biz-settings",
      label: "Settings",
      href: "/business?tab=settings",
      section: "Account & Billing",
      active: isOnBusinessRoot && effectiveTab === "settings",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      ),
    },
    {
      id: "biz-help",
      label: "Help & Support",
      href: "/contact",
      section: "Support",
      active: pathname.startsWith("/contact"),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
  ];

  const mobileBottomTabs = [
    {
      key: "home",
      label: "Home",
      href: "/business?tab=home",
      active: isOnBusinessRoot && effectiveTab === "home",
      badge: 0,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    },
    {
      key: "services",
      label: "Listings",
      href: "/business?tab=services",
      active: isOnBusinessRoot && (effectiveTab === "services" || effectiveTab === "profile"),
      badge: 0,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5" />
        </svg>
      ),
    },
    {
      key: "jobs",
      label: "Jobs",
      href: "/business?tab=jobs",
      active: isOnBusinessRoot && effectiveTab === "jobs",
      badge: openJobsCount,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
        </svg>
      ),
    },
    {
      key: "bookings",
      label: "Bookings",
      href: "/business?tab=bookings",
      active: isOnBusinessRoot && effectiveTab === "bookings",
      badge: activeBookingsCount,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
      ),
    },
    {
      key: "messages",
      label: "Messages",
      href: "/messages",
      active: pathname.startsWith("/messages"),
      badge: liveUnreadMessages,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
      ),
    },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[#E6E0D8] dark:border-[#2E343B] bg-white/95 dark:bg-[#181B1F]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-18 sm:h-20 flex items-center justify-between gap-2 sm:gap-3">
          {/* Top-Left: Hamburger + Consistent EasyLife Logo */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              aria-label="Open business menu"
              aria-expanded={isDrawerOpen}
              aria-controls="business-mobile-drawer"
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#1F2328] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] hover:text-[#E8590C] transition-colors shrink-0 cursor-pointer"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>

            <Link
              href="/business?tab=home"
              className="flex items-center gap-2 shrink-0"
              aria-label="EasyLife Business/Employer Home"
            >
              <EasyLifeLogo theme="light" size="md" className="max-sm:[&_img]:h-[50px]" />
              <span className="hidden sm:inline-flex px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider bg-[#1F2328] text-[#E8590C] rounded-md whitespace-nowrap">
                BUSINESS
              </span>
            </Link>
          </div>

          {/* Center: Clean Desktop Navigation */}
          <nav aria-label="Business/Employer Primary" className="hidden lg:flex items-center gap-1">
            {desktopLinks.map((item) => (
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

          {/* Right: Messages, Notifications, Theme & Avatar */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Link
              href="/messages"
              aria-label={`Messages (${liveUnreadMessages} unread)`}
              title="Messages"
              className={`relative inline-flex items-center justify-center w-9 h-9 rounded-full border transition shrink-0 ${
                pathname.startsWith("/messages")
                  ? "bg-[#FCEBDD] dark:bg-[#E8590C]/20 border-[#E8590C]/40 text-[#E8590C]"
                  : "bg-[#FAF7F3] dark:bg-[#1F2328] border-[#E6E0D8] dark:border-[#2E343B] text-slate-600 dark:text-slate-300 hover:border-[#E8590C] hover:text-[#E8590C]"
              }`}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
              {liveUnreadMessages > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#E8590C] text-white text-[9px] font-extrabold flex items-center justify-center ring-2 ring-white dark:ring-[#181B1F]">
                  {liveUnreadMessages > 9 ? "9+" : liveUnreadMessages}
                </span>
              )}
            </Link>

            <NotificationBell
              initialUnreadCount={liveUnreadNotifications}
              notificationsHref="/notifications"
            />

            <div className="hidden sm:block">
              <ThemeToggle compact />
            </div>

            <Link
              href="/business?tab=profile"
              aria-label="Business Profile"
              title={`${businessName} • ${businessCity}`}
              className="w-9 h-9 rounded-full bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-center overflow-hidden hover:ring-2 hover:ring-[#E8590C] transition shrink-0"
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt={businessName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-bold text-[#E8590C]">{initials}</span>
              )}
            </Link>

            <form action={logoutAction} className="hidden lg:block shrink-0">
              <button
                type="submit"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2E343B] text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-red-50 hover:text-red-600 hover:border-red-200 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-colors cursor-pointer"
              >
                Logout
              </button>
            </form>
          </div>
        </div>
      </header>

      {/* Slide-out Unified Business/Employer Hamburger Drawer */}
      <DashboardDrawer
        id="business-mobile-drawer"
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        homeHref="/business?tab=home"
        roleLabel="Business/Employer"
        userName={businessName || "Business Account"}
        userSubtitle={`${businessCity}${userEmail ? ` • ${userEmail}` : ""}`}
        avatarUrl={avatarUrl}
        items={drawerItems}
        onLogoutAction={logoutAction}
      />

      {/* Mobile-First 5-Tab Bottom Navigation Bar (< lg) */}
      <nav
        aria-label="Business/Employer Mobile Bottom Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#E6E0D8] dark:border-[#2E343B] bg-white/95 dark:bg-[#181B1F]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16">
          {mobileBottomTabs.map((tab) => (
            <Link
              key={tab.key}
              href={tab.href}
              aria-current={tab.active ? "page" : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
                tab.active
                  ? "text-[#E8590C]"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <span className="relative">
                {tab.icon}
                {tab.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-[#E8590C] text-white text-[9px] font-extrabold flex items-center justify-center">
                    {tab.badge > 9 ? "9+" : tab.badge}
                  </span>
                )}
              </span>
              <span className="truncate max-w-full px-0.5">{tab.label}</span>
            </Link>
          ))}
        </div>
      </nav>
    </>
  );
}
