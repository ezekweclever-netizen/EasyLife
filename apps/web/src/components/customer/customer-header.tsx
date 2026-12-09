"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import { EasyLifeLogo } from "@/components/ui/logo";
import { logoutAction } from "@/app/actions/profile";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { RoleSwitcher } from "@/components/auth/role-switcher";
import {
  DashboardDrawer,
  type DashboardDrawerItem,
} from "@/components/navigation/dashboard-drawer";

export interface CustomerHeaderProps {
  user?: {
    id: string;
    email: string | null;
    fullName?: string;
    avatarUrl?: string | null;
    primaryRole?: string | null;
    roles?: string[];
  } | null;
  unreadNotificationsCount?: number;
  unreadMessagesCount?: number;
  selectedCity?: string;
  onCityChange?: (city: string) => void;
}

const CUSTOMER_NAV = [
  {
    key: "home",
    label: "Home",
    mobileLabel: "Home",
    href: "/dashboard",
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      </svg>
    ),
  },
  {
    key: "explore",
    label: "Explore",
    mobileLabel: "Explore",
    href: "/services",
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
      </svg>
    ),
  },
  {
    key: "bookings",
    label: "Bookings",
    mobileLabel: "Bookings",
    href: "/bookings",
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
      </svg>
    ),
  },
  {
    key: "messages",
    label: "Messages",
    mobileLabel: "Messages",
    href: "/messages",
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
      </svg>
    ),
  },
  {
    key: "profile",
    label: "Profile",
    mobileLabel: "Profile",
    href: "/profile",
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
      </svg>
    ),
  },
] as const;

const PILOT_CITIES = [
  { name: "Port Harcourt", state: "Rivers State", label: "Port Harcourt, Rivers" },
  { name: "Lagos", state: "Lagos State", label: "Lagos (Island & Mainland)" },
  { name: "Abuja", state: "FCT", label: "Abuja, FCT" },
];

export function CustomerHeader({
  user,
  unreadNotificationsCount,
  unreadMessagesCount,
  selectedCity = "Port Harcourt",
  onCityChange,
}: CustomerHeaderProps) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const [city, setCity] = useState(selectedCity);
  const [isCityDropdownOpen, setIsCityDropdownOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [profileTabParam, setProfileTabParam] = useState<string>("");
  const [sessionMeta, setSessionMeta] = useState<{
    hasProRole: boolean;
    hasBusinessRole: boolean;
    avatarUrl: string | null;
    unreadMessages: number;
    unreadNotifications: number | undefined;
  }>({
    hasProRole: Boolean(user?.primaryRole === "professional" || user?.roles?.includes("professional")),
    hasBusinessRole: Boolean(user?.primaryRole === "business" || user?.roles?.includes("business")),
    avatarUrl: user?.avatarUrl || null,
    unreadMessages: unreadMessagesCount ?? 0,
    unreadNotifications: unreadNotificationsCount,
  });

  useEffect(() => {
    let mounted = true;
    fetch("/api/auth/session-status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!mounted || !data?.authenticated) return;
        setSessionMeta((prev) => ({
          hasProRole: Boolean(data.hasProRole || prev.hasProRole),
          hasBusinessRole: Boolean(data.hasBusinessRole || prev.hasBusinessRole),
          avatarUrl: data.avatarUrl || prev.avatarUrl,
          unreadMessages:
            typeof data.unreadMessagesCount === "number"
              ? data.unreadMessagesCount
              : prev.unreadMessages,
          unreadNotifications:
            typeof data.unreadNotificationsCount === "number"
              ? data.unreadNotificationsCount
              : prev.unreadNotifications,
        }));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [pathname]);

  useEffect(() => {
    const handleUnreadSync = (event: Event) => {
      const detail = (event as CustomEvent<{ unreadMessages?: number }>).detail;
      if (typeof detail?.unreadMessages === "number") {
        setSessionMeta((prev) => ({
          ...prev,
          unreadMessages: detail.unreadMessages ?? prev.unreadMessages,
        }));
      }
    };
    const handleNotifSync = (event: Event) => {
      const detail = (event as CustomEvent<{ unreadCount?: number }>).detail;
      if (typeof detail?.unreadCount === "number") {
        setSessionMeta((prev) => ({
          ...prev,
          unreadNotifications: detail.unreadCount,
        }));
      }
    };
    window.addEventListener("easylife:unread-sync", handleUnreadSync);
    window.addEventListener("easylife:notifications-sync", handleNotifSync);
    return () => {
      window.removeEventListener("easylife:unread-sync", handleUnreadSync);
      window.removeEventListener("easylife:notifications-sync", handleNotifSync);
    };
  }, []);

  const cityDropdownRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const onCityChangeRef = useRef(onCityChange);
  onCityChangeRef.current = onCityChange;

  useEffect(() => {
    if (selectedCity) {
      setCity(selectedCity);
    }
  }, [selectedCity]);

  // Close menus on route transitions & sync current ?tab= query for accurate drawer highlighting
  useEffect(() => {
    setIsCityDropdownOpen(false);
    setIsProfileMenuOpen(false);
    setIsDrawerOpen(false);
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      setProfileTabParam(sp.get("tab") || "");
    }
  }, [pathname]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncTab = () => {
      const sp = new URLSearchParams(window.location.search);
      setProfileTabParam(sp.get("tab") || "");
    };
    if (isDrawerOpen) syncTab();
    window.addEventListener("popstate", syncTab);
    return () => window.removeEventListener("popstate", syncTab);
  }, [isDrawerOpen]);

  // Close open dropdowns on outside click or Escape
  useEffect(() => {
    if (!isCityDropdownOpen && !isProfileMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        isCityDropdownOpen &&
        cityDropdownRef.current &&
        !cityDropdownRef.current.contains(target)
      ) {
        setIsCityDropdownOpen(false);
      }
      if (
        isProfileMenuOpen &&
        profileMenuRef.current &&
        !profileMenuRef.current.contains(target)
      ) {
        setIsProfileMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsCityDropdownOpen(false);
        setIsProfileMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isCityDropdownOpen, isProfileMenuOpen]);

  const handleSelectCity = (nextCity: string) => {
    setCity(nextCity);
    try {
      localStorage.setItem("easylife_city", nextCity);
    } catch {
      // Ignore storage failures in restricted contexts
    }
    setIsCityDropdownOpen(false);

    if (onCityChangeRef.current) {
      onCityChangeRef.current(nextCity);
      return;
    }

    if (
      pathname === "/dashboard" ||
      pathname === "/services" ||
      pathname === "/explore-services" ||
      pathname === "/post-a-need" ||
      pathname === "/book"
    ) {
      const params = new URLSearchParams(
        typeof window !== "undefined" ? window.location.search : ""
      );
      params.set("city", nextCity);
      router.push(`${pathname}?${params.toString()}`);
    }
  };

  const isActive = (href: string) => {
    if (href === "/dashboard") return pathname === "/dashboard" || pathname === "/customer";
    if (href === "/services") {
      return (
        pathname === "/services" ||
        pathname.startsWith("/services/") ||
        pathname === "/explore-services" ||
        pathname.startsWith("/professionals/")
      );
    }
    if (href === "/bookings") {
      return (
        pathname === "/bookings" ||
        pathname.startsWith("/bookings/") ||
        pathname === "/post-a-need" ||
        pathname === "/book"
      );
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const effectiveUnreadMessages = sessionMeta.unreadMessages;
  const effectiveUnreadNotifications =
    typeof sessionMeta.unreadNotifications === "number"
      ? sessionMeta.unreadNotifications
      : unreadNotificationsCount ?? 0;

  const bookHref = `/post-a-need?city=${encodeURIComponent(city)}`;

  const isOnProfile = pathname === "/profile" || pathname.startsWith("/profile/");
  const drawerItems: DashboardDrawerItem[] = [
    {
      id: "home",
      label: "Home",
      href: "/dashboard",
      section: "Main",
      active: isActive("/dashboard"),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    },
    {
      id: "explore",
      label: "Explore Services",
      href: "/services",
      section: "Main",
      active: isActive("/services"),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
      ),
    },
    {
      id: "bookings",
      label: "My Bookings",
      href: "/bookings",
      section: "Main",
      active: isActive("/bookings"),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
        </svg>
      ),
    },
    {
      id: "messages",
      label: "Messages",
      href: "/messages",
      section: "Main",
      active: isActive("/messages"),
      badge: effectiveUnreadMessages,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
      ),
    },
    {
      id: "notifications",
      label: "Notifications",
      href: "/notifications",
      section: "Main",
      active: isActive("/notifications"),
      badge: effectiveUnreadNotifications,
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
      ),
    },
    {
      id: "payments",
      label: "Payment History",
      href: "/profile?tab=payments",
      section: "Account & Billing",
      active: isOnProfile && profileTabParam === "payments",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
        </svg>
      ),
    },
    {
      id: "profile",
      label: "My Profile",
      href: "/profile?tab=personal",
      section: "Account & Billing",
      active:
        isOnProfile &&
        profileTabParam !== "payments" &&
        profileTabParam !== "notifications" &&
        profileTabParam !== "security",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      ),
    },
    {
      id: "settings",
      label: "Settings",
      href: "/profile?tab=notifications",
      section: "Account & Billing",
      active:
        isOnProfile &&
        (profileTabParam === "notifications" || profileTabParam === "security"),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      ),
    },
    {
      id: "help",
      label: "Help & Support",
      href: "/contact",
      section: "Support",
      active: isActive("/contact"),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
  ];

  return (
    <>
      {/* Top Header */}
      <header className="sticky top-0 z-40 border-b border-[#E6E0D8] dark:border-[#2E343B] bg-white/95 dark:bg-[#1F2328]/95 backdrop-blur supports-[backdrop-filter]:bg-white/90 dark:supports-[backdrop-filter]:bg-[#1F2328]/90">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 h-18 sm:h-20 flex items-center justify-between gap-2 sm:gap-3">
          {/* Top-Left Hamburger + Logo + City Selector */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                setIsDrawerOpen(true);
                setIsCityDropdownOpen(false);
                setIsProfileMenuOpen(false);
              }}
              aria-label="Open navigation menu"
              aria-expanded={isDrawerOpen}
              aria-controls="customer-mobile-drawer"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#181B1F] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] hover:text-[#E8590C] transition-colors shrink-0 cursor-pointer"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>

            <Link
              href="/dashboard"
              aria-label="EasyLife Customer Home"
              className="shrink-0"
            >
              <EasyLifeLogo theme="light" size="md" className="max-sm:[&_img]:h-[50px]" />
            </Link>

            {/* City Selector Pill */}
            <div className="relative min-w-0 shrink" ref={cityDropdownRef}>
              <button
                type="button"
                onClick={() => {
                  setIsCityDropdownOpen((o) => !o);
                  setIsProfileMenuOpen(false);
                }}
                className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 rounded-full text-[11px] sm:text-xs font-semibold bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] border border-[#E8590C]/30 hover:bg-[#FCEBDD]/80 transition-colors whitespace-nowrap max-w-full cursor-pointer"
                aria-expanded={isCityDropdownOpen}
                aria-haspopup="true"
                aria-label="Select service location"
              >
                <svg className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#E8590C] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span className="max-w-[58px] sm:max-w-none truncate">{city}</span>
                <svg className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-[#E8590C] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {isCityDropdownOpen && (
                <div className="absolute left-0 mt-2 w-60 sm:w-64 bg-white dark:bg-[#1F2328] rounded-xl shadow-lg border border-[#E6E0D8] dark:border-[#2E343B] py-2 z-50">
                  <div className="px-3 py-1.5 text-xs font-medium text-[#4A525C] dark:text-[#C3C8CF] border-b border-[#E6E0D8] dark:border-[#2E343B]">
                    Select Your City
                  </div>
                  {PILOT_CITIES.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => handleSelectCity(c.name)}
                      className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328] transition-colors cursor-pointer ${
                        city === c.name ? "bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] font-semibold" : "text-[#1F2328] dark:text-[#FAF7F3]"
                      }`}
                    >
                      <div>
                        <div>{c.name}</div>
                        <div className="text-xs text-[#4A525C] dark:text-[#C3C8CF]">{c.state}</div>
                      </div>
                      {city === c.name && (
                        <svg className="w-4 h-4 text-[#E8590C]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Desktop Navigation Links (>= 1024px) */}
          <nav aria-label="Customer Primary" className="hidden lg:block">
            <ul className="flex items-center gap-0.5 xl:gap-1">
              {CUSTOMER_NAV.map((item) => {
                const active = isActive(item.href);
                const badgeCount = item.key === "messages" ? effectiveUnreadMessages : 0;
                return (
                  <li key={item.href} className="shrink-0">
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`px-3 xl:px-3.5 py-2 rounded-lg text-[13.5px] xl:text-[14.5px] font-medium transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                        active
                          ? "bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] font-semibold"
                          : "text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328] hover:text-[#E8590C] dark:hover:text-[#E8590C]"
                      }`}
                    >
                      <span>{item.label}</span>
                      {badgeCount > 0 && (
                        <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#E8590C] text-white text-[10px] font-bold leading-none">
                          {badgeCount > 99 ? "99+" : badgeCount}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Action CTAs */}
          <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
            {/* Mode Switches for Pro & Business in Customer View */}
            {sessionMeta.hasProRole && (
              <Link
                href="/pro/dashboard"
                className="hidden lg:inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold bg-[#E8F5ED] text-[#2E7D4F] border border-[#A3D9B5] hover:bg-[#E8F5ED]/80 transition whitespace-nowrap shrink-0"
                title="Switch back to Professional Dashboard"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#2E7D4F] animate-pulse" />
                Pro Mode
              </Link>
            )}

            {sessionMeta.hasBusinessRole && (
              <Link
                href="/business"
                className="hidden lg:inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold bg-[#EBF0F5] text-[#4A525C] border border-[#C3C8CF] hover:bg-[#EBF0F5]/80 transition whitespace-nowrap shrink-0"
                title="Switch back to Business Portal"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#E8590C] animate-pulse" />
                Business Mode
              </Link>
            )}

            <Link
              href={bookHref}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-[#E8590C] text-white hover:bg-[#C84A06] shadow-sm transition-colors whitespace-nowrap shrink-0"
            >
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              <span>Request Service</span>
            </Link>

            {/* Notification Bell */}
            <NotificationBell initialUnreadCount={sessionMeta.unreadNotifications ?? unreadNotificationsCount} />

            {/* Theme Toggle (desktop/tablet header; mobile available in profile menu) */}
            <div className="hidden sm:block">
              <ThemeToggle compact />
            </div>

            {/* Multi-Role Switcher */}
            <div className="hidden sm:block">
              <RoleSwitcher variant="header" />
            </div>

            {/* User Profile Menu */}
            <div className="relative shrink-0" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setIsProfileMenuOpen((o) => !o);
                  setIsCityDropdownOpen(false);
                }}
                className="flex items-center gap-2 p-1 rounded-full hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328] transition-colors cursor-pointer"
                aria-label="User account menu"
                aria-expanded={isProfileMenuOpen}
                aria-haspopup="true"
              >
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#1F2328] text-white border border-[#E8590C]/40 flex items-center justify-center font-semibold text-xs uppercase shadow-sm overflow-hidden">
                  {sessionMeta.avatarUrl ? (
                    <img
                      src={sessionMeta.avatarUrl}
                      alt={user?.fullName || "User Avatar"}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    user?.fullName ? user.fullName[0] : (user?.email ? user.email[0] : "C")
                  )}
                </div>
              </button>

              {isProfileMenuOpen && (
                <div className="absolute right-0 mt-2 w-60 bg-white dark:bg-[#1F2328] rounded-xl shadow-lg border border-[#E6E0D8] dark:border-[#2E343B] py-2 z-50">
                  <div className="px-4 py-2 border-b border-[#E6E0D8] dark:border-[#2E343B]">
                    <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF]">Signed in as</p>
                    <p className="text-sm font-semibold text-[#1F2328] dark:text-[#FAF7F3] truncate">
                      {user?.fullName || user?.email || "Customer"}
                    </p>
                    {user?.email && (
                      <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] truncate">{user.email}</p>
                    )}
                  </div>

                  {/* Mode Switching Options inside Profile Menu */}
                  {sessionMeta.hasProRole && (
                    <Link
                      href="/pro/dashboard"
                      onClick={() => setIsProfileMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-2.5 text-xs font-bold text-[#2E7D4F] bg-[#E8F5ED] hover:bg-[#E8F5ED]/80 transition border-b border-[#A3D9B5]"
                    >
                      <span>Switch to Pro Mode</span>
                      <span className="text-[10px] bg-[#2E7D4F] text-white px-1.5 py-0.5 rounded-full font-bold">PRO</span>
                    </Link>
                  )}
                  {sessionMeta.hasBusinessRole && (
                    <Link
                      href="/business"
                      onClick={() => setIsProfileMenuOpen(false)}
                      className="flex items-center justify-between px-4 py-2.5 text-xs font-bold text-[#1F2328] dark:text-[#FAF7F3] bg-[#FAF7F3] dark:bg-[#1F2328] hover:bg-[#E6E0D8] transition border-b border-[#E6E0D8] dark:border-[#2E343B]"
                    >
                      <span>Switch to Business Mode</span>
                      <span className="text-[10px] bg-[#E8590C] text-white px-1.5 py-0.5 rounded-full font-bold">BIZ</span>
                    </Link>
                  )}

                  <Link
                    href="/dashboard"
                    onClick={() => setIsProfileMenuOpen(false)}
                    className="block px-4 py-2 text-sm text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
                  >
                    Dashboard
                  </Link>
                  <Link
                    href="/bookings"
                    onClick={() => setIsProfileMenuOpen(false)}
                    className="block px-4 py-2 text-sm text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
                  >
                    My Bookings
                  </Link>
                  <Link
                    href="/notifications"
                    onClick={() => setIsProfileMenuOpen(false)}
                    className="block px-4 py-2 text-sm text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
                  >
                    Notifications
                  </Link>
                  <Link
                    href="/profile"
                    onClick={() => setIsProfileMenuOpen(false)}
                    className="block px-4 py-2 text-sm text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
                  >
                    Profile &amp; Settings
                  </Link>
                  <Link
                    href="/assistant"
                    onClick={() => setIsProfileMenuOpen(false)}
                    className="block px-4 py-2 text-sm text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
                  >
                    AI Service Helper
                  </Link>
                  <Link
                    href="/contact"
                    onClick={() => setIsProfileMenuOpen(false)}
                    className="block px-4 py-2 text-sm text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
                  >
                    Contact Support
                  </Link>

                  <div className="sm:hidden px-4 py-2 border-t border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-between">
                    <span className="text-xs font-medium text-[#4A525C] dark:text-[#C3C8CF]">Appearance</span>
                    <ThemeToggle compact />
                  </div>

                  <div className="border-t border-[#E6E0D8] dark:border-[#2E343B] mt-1 pt-1">
                    <form action={logoutAction}>
                      <button
                        type="submit"
                        className="w-full text-left px-4 py-2 text-sm text-[#C53030] hover:bg-[#FDE8E8] dark:hover:bg-[#C53030]/20 font-medium cursor-pointer"
                      >
                        Sign out
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Customer Slide-Out Hamburger Drawer (Mobile, Tablet & Desktop) */}
      <DashboardDrawer
        id="customer-mobile-drawer"
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        roleLabel="Customer"
        userName={user?.fullName || user?.email?.split("@")[0] || "Customer"}
        userSubtitle={user?.email || city}
        avatarUrl={sessionMeta.avatarUrl}
        items={drawerItems}
        onLogoutAction={logoutAction}
        homeHref="/dashboard"
      />

      {/* Mobile Bottom Navigation Bar (< 768px — 5 thumb-friendly tabs) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#1F2328]/95 backdrop-blur-md border-t border-[#E6E0D8] dark:border-[#2E343B] shadow-[0_-4px_20px_rgba(15,23,42,0.08)] pb-[env(safe-area-inset-bottom)]"
      >
        <ul className="grid grid-cols-5 items-center h-16 max-w-lg mx-auto px-1">
          {CUSTOMER_NAV.map((item) => {
            const active = isActive(item.href);
            const badgeCount = item.key === "messages" ? effectiveUnreadMessages : 0;
            return (
              <li key={item.href} className="min-w-0">
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex flex-col items-center justify-center min-h-[56px] py-1.5 text-center transition-colors ${
                    active
                      ? "text-[#E8590C] font-semibold"
                      : "text-[#4A525C] dark:text-[#C3C8CF] hover:text-[#1F2328] dark:hover:text-[#FAF7F3]"
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-[#E8590C]"
                    />
                  )}
                  <div className={`relative p-1 rounded-full transition-colors ${active ? "bg-[#FCEBDD] dark:bg-[#E8590C]/20" : ""}`}>
                    {item.icon}
                    {badgeCount > 0 && (
                      <span
                        aria-label={`${badgeCount} unread messages`}
                        className="absolute -top-0.5 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#E8590C] text-white text-[9px] font-extrabold flex items-center justify-center ring-2 ring-white dark:ring-[#1F2328]"
                      >
                        {badgeCount > 9 ? "9+" : badgeCount}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] mt-0.5 leading-tight whitespace-nowrap truncate max-w-full px-0.5">
                    {item.mobileLabel}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
