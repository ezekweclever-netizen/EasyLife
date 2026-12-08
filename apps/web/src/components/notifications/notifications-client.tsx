"use client";

import React, { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import type { NotificationItem } from "@/lib/supabase/notifications";
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/app/actions/notifications";
import { getNotificationIcon } from "@/components/notifications/notification-bell";

type NotificationCategoryFilter = "all" | "unread" | "bookings" | "messages" | "payments";

interface NotificationsClientProps {
  initialNotifications: NotificationItem[];
  initialUnreadCount: number;
  settingsHref?: string;
}

const POLL_MS = 8000;

function matchesCategory(n: NotificationItem, filter: NotificationCategoryFilter): boolean {
  if (filter === "all") return true;
  if (filter === "unread") return !n.is_read;

  const t = (n.notification_type || "").toLowerCase();
  const entity = (n.entity_type || "").toLowerCase();

  if (filter === "messages") {
    return t.includes("message") || entity === "conversation";
  }
  if (filter === "payments") {
    return t.includes("payment") || t.includes("payout") || t.includes("refund") || entity === "payment";
  }
  if (filter === "bookings") {
    return (
      t.includes("booking") ||
      t.includes("quotation") ||
      t.includes("appointment") ||
      t.includes("completion") ||
      t.includes("review") ||
      t.includes("dispute") ||
      entity === "booking" ||
      entity === "quotation"
    );
  }
  return true;
}

function broadcastNotificationsSync(unreadCount: number, notifications: NotificationItem[]) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("easylife:notifications-sync", {
        detail: { unreadCount, notifications },
      })
    );
  }
}

export function NotificationsClient({
  initialNotifications,
  initialUnreadCount,
  settingsHref = "/profile",
}: NotificationsClientProps) {
  const [isPending, startTransition] = useTransition();
  const [notifications, setNotifications] = useState<NotificationItem[]>(initialNotifications);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [activeFilter, setActiveFilter] = useState<NotificationCategoryFilter>("all");
  const [expandedDeliveryId, setExpandedDeliveryId] = useState<string | null>(null);
  const [hasMounted, setHasMounted] = useState(false);
  const authExpiredRef = useRef(false);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  const syncFromApi = useCallback(async () => {
    if (authExpiredRef.current) return;
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (res.status === 401) {
        authExpiredRef.current = true;
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications?: NotificationItem[];
        unreadCount?: number;
      };
      if (Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
      }
      if (typeof data.unreadCount === "number") {
        setUnreadCount(data.unreadCount);
      }
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    const tick = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void syncFromApi();
    };
    const timer = window.setInterval(tick, POLL_MS);
    const onFocus = () => tick();
    const onVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };
    const onExternal = (event: Event) => {
      const detail = (
        event as CustomEvent<{ unreadCount?: number; notifications?: NotificationItem[] }>
      ).detail;
      if (typeof detail?.unreadCount === "number") setUnreadCount(detail.unreadCount);
      if (Array.isArray(detail?.notifications)) setNotifications(detail.notifications);
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("easylife:notifications-sync", onExternal);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("easylife:notifications-sync", onExternal);
    };
  }, [syncFromApi]);

  const filtered = notifications.filter((n) => matchesCategory(n, activeFilter));

  const handleMarkAsRead = (n: NotificationItem) => {
    if (!n.is_read) {
      const nextList = notifications.map((item) =>
        item.id === n.id ? { ...item, is_read: true } : item
      );
      const nextUnread = Math.max(0, unreadCount - 1);
      setNotifications(nextList);
      setUnreadCount(nextUnread);
      broadcastNotificationsSync(nextUnread, nextList);

      startTransition(async () => {
        await markNotificationReadAction(n.id);
      });
    }
  };

  const handleMarkAllRead = () => {
    const nextList = notifications.map((item) => ({ ...item, is_read: true }));
    setNotifications(nextList);
    setUnreadCount(0);
    broadcastNotificationsSync(0, nextList);

    startTransition(async () => {
      await markAllNotificationsReadAction();
    });
  };

  const formatRelativeTime = (isoString: string) => {
    try {
      const date = new Date(isoString);
      if (!hasMounted) {
        return date.toLocaleDateString("en-NG", {
          month: "short",
          day: "numeric",
          timeZone: "Africa/Lagos",
        });
      }
      const diffMs = Date.now() - date.getTime();
      const mins = Math.floor(diffMs / 60000);
      if (mins < 1) return "Just now";
      if (mins < 60) return `${mins}m ago`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `${hours}h ago`;
      const days = Math.floor(hours / 24);
      return `${days}d ago`;
    } catch {
      return "";
    }
  };

  const tabs: Array<{ id: NotificationCategoryFilter; label: string }> = [
    { id: "all", label: "All" },
    { id: "unread", label: `Unread (${unreadCount})` },
    { id: "bookings", label: "Bookings" },
    { id: "messages", label: "Messages" },
    { id: "payments", label: "Payments" },
  ];

  return (
    <div className="space-y-4">
      {/* Category Filter Bar + Mark All Read */}
      <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div
          role="tablist"
          aria-label="Filter notifications by category"
          className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0"
        >
          {tabs.map((tab) => {
            const active = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveFilter(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition min-h-[38px] cursor-pointer ${
                  active
                    ? "bg-[#E8590C] text-white shadow-xs"
                    : "bg-[#FAF7F3] dark:bg-[#15181C] text-[#4A525C] dark:text-[#C3C8CF] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] hover:text-[#E8590C]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              disabled={isPending}
              className="text-xs font-bold text-[#E8590C] hover:underline disabled:opacity-50 cursor-pointer"
            >
              Mark all as read
            </button>
          )}
          <Link
            href={settingsHref}
            className="text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF] hover:text-[#E8590C]"
          >
            Preferences
          </Link>
        </div>
      </div>

      {/* Notifications Feed */}
      <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] shadow-xs overflow-hidden divide-y divide-[#E6E0D8]/70 dark:divide-[#2E343B]">
        {filtered.length === 0 ? (
          <div className="p-10 sm:p-12 text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] text-2xl mx-auto flex items-center justify-center">
              🔔
            </div>
            <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">
              {activeFilter === "unread"
                ? "No unread notifications"
                : "No notifications in this category yet"}
            </p>
            <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] max-w-sm mx-auto">
              Real-time booking, message, and payment alerts will appear here automatically.
            </p>
          </div>
        ) : (
          filtered.map((n) => {
            const isDeliveriesExpanded = expandedDeliveryId === n.id;

            return (
              <article
                key={n.id}
                className={`p-4 sm:p-5 transition-colors space-y-3 ${
                  !n.is_read
                    ? "bg-[#FCEBDD]/35 dark:bg-[#E8590C]/10"
                    : "hover:bg-[#FAF7F3]/70 dark:hover:bg-[#181B1F]"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-2xl bg-white dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-center text-lg shrink-0">
                      {getNotificationIcon(n.notification_type)}
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3
                          className={`text-sm leading-snug ${
                            !n.is_read
                              ? "font-bold text-[#1F2328] dark:text-[#FAF7F3]"
                              : "font-semibold text-[#4A525C] dark:text-[#C3C8CF]"
                          }`}
                        >
                          {n.title}
                        </h3>
                        {!n.is_read && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#E8590C] text-white">
                            NEW
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] leading-relaxed">
                        {n.body}
                      </p>
                    </div>
                  </div>

                  <span className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF] font-medium shrink-0">
                    {formatRelativeTime(n.created_at)}
                  </span>
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E6E0D8]/50 dark:border-[#2E343B]">
                  <div className="flex items-center gap-2">
                    {n.deliveries && n.deliveries.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedDeliveryId(isDeliveriesExpanded ? null : n.id)
                        }
                        className="text-[11px] font-semibold text-[#4A525C] dark:text-[#C3C8CF] hover:text-[#E8590C] cursor-pointer"
                      >
                        {isDeliveriesExpanded ? "Hide delivery log" : "Delivery status"}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 ml-auto">
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => handleMarkAsRead(n)}
                        className="px-3 py-1.5 rounded-xl text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF] hover:text-[#1F2328] dark:hover:text-white border border-[#E6E0D8] dark:border-[#2E343B] min-h-[36px] cursor-pointer"
                      >
                        Mark read
                      </button>
                    )}

                    {n.action_url && (
                      <Link
                        href={n.action_url}
                        onClick={() => handleMarkAsRead(n)}
                        className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white font-bold text-xs shadow-xs transition min-h-[36px]"
                      >
                        Open &rarr;
                      </Link>
                    )}
                  </div>
                </div>

                {/* Optional Delivery Audit Panel */}
                {isDeliveriesExpanded && n.deliveries && (
                  <div className="p-3 bg-[#FAF7F3] dark:bg-[#15181C] rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-xs space-y-1.5">
                    <p className="font-bold text-[#1F2328] dark:text-[#FAF7F3] text-[11px] uppercase tracking-wider">
                      Delivery Channels
                    </p>
                    <div className="divide-y divide-[#E6E0D8]/60 dark:divide-[#2E343B]">
                      {n.deliveries.map((del) => (
                        <div key={del.id} className="py-1.5 flex items-center justify-between gap-2">
                          <span className="font-semibold uppercase text-[11px] text-[#1F2328] dark:text-[#FAF7F3]">
                            {del.channel === "in_app" ? "In-App" : del.channel}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              del.status === "delivered"
                                ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                : del.status === "rejected" || del.status === "failed"
                                ? "bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300"
                                : "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                            }`}
                          >
                            {del.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
