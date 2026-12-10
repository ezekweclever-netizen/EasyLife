"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { NotificationItem } from "@/lib/supabase/notifications";
import {
  markNotificationReadAction,
  markAllNotificationsReadAction,
} from "@/app/actions/notifications";

interface NotificationBellProps {
  initialNotifications?: NotificationItem[];
  initialUnreadCount?: number;
  notificationsHref?: string;
}

const EMPTY_NOTIFICATIONS: NotificationItem[] = [];
const NOTIF_POLL_INTERVAL_MS = 8000;

export function getNotificationIcon(type: string): string {
  switch (type) {
    case "payment_confirmed":
    case "payment_received":
    case "payment_released":
      return "💳";
    case "new_booking":
    case "booking_submitted":
      return "📋";
    case "new_quotation":
      return "💰";
    case "quotation_accepted":
      return "🤝";
    case "appointment_confirmed":
      return "📅";
    case "new_message":
      return "💬";
    case "job_completion_request":
      return "✅";
    case "booking_status_change":
      return "⚡";
    case "verification_status_change":
      return "🛡️";
    case "customer_review":
      return "⭐";
    case "support_enquiry":
    case "support_update":
      return "💬";
    default:
      return "🔔";
  }
}

function broadcastNotificationsSync(unreadCount: number, notifications?: NotificationItem[]) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("easylife:notifications-sync", {
        detail: { unreadCount, notifications },
      })
    );
  }
}

export function NotificationBell({
  initialNotifications,
  initialUnreadCount,
  notificationsHref = "/notifications",
}: NotificationBellProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    initialNotifications ?? EMPTY_NOTIFICATIONS
  );
  const [unreadCount, setUnreadCount] = useState<number>(initialUnreadCount ?? 0);
  const [hasMounted, setHasMounted] = useState(false);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const activeFetchControllerRef = useRef<AbortController | null>(null);
  const mutationEpochRef = useRef(0);
  const authExpiredRef = useRef(false);

  const fetchNotifications = useCallback(async (externalSignal?: AbortSignal, silent = false) => {
    if (authExpiredRef.current) return;

    activeFetchControllerRef.current?.abort();
    const controller = new AbortController();
    activeFetchControllerRef.current = controller;

    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
        return;
      }
      externalSignal.addEventListener("abort", () => controller.abort(), { once: true });
    }

    const epochAtStart = mutationEpochRef.current;
    if (!silent) setIsLoadingList(true);
    try {
      const res = await fetch("/api/notifications", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (res.status === 401) {
        authExpiredRef.current = true;
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications?: NotificationItem[];
        unreadCount?: number;
      };
      if (controller.signal.aborted || epochAtStart !== mutationEpochRef.current) {
        return;
      }
      if (Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
      }
      if (typeof data.unreadCount === "number") {
        setUnreadCount(data.unreadCount);
      }
    } catch {
      // Ignore abort / transient network failure
    } finally {
      if (activeFetchControllerRef.current === controller) {
        setIsLoadingList(false);
      }
    }
  }, []);

  useEffect(() => {
    setHasMounted(true);
    return () => {
      activeFetchControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (initialNotifications !== undefined) {
      setNotifications(initialNotifications);
    }
  }, [initialNotifications]);

  useEffect(() => {
    if (typeof initialUnreadCount === "number") {
      setUnreadCount(initialUnreadCount);
    }
  }, [initialUnreadCount]);

  // Initial fetch + real-time background sync (visible tabs only, stops cleanly on 401)
  useEffect(() => {
    const controller = new AbortController();
    void fetchNotifications(controller.signal, true);

    const tick = () => {
      if (authExpiredRef.current) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void fetchNotifications(undefined, true);
    };

    const interval = window.setInterval(tick, NOTIF_POLL_INTERVAL_MS);
    const onFocus = () => tick();
    const onOnline = () => tick();
    const onVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };
    const onExternalSync = (event: Event) => {
      const detail = (
        event as CustomEvent<{ unreadCount?: number; notifications?: NotificationItem[] }>
      ).detail;
      if (typeof detail?.unreadCount === "number") {
        setUnreadCount(detail.unreadCount);
      }
      if (Array.isArray(detail?.notifications)) {
        setNotifications(detail.notifications);
      }
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("easylife:notifications-sync", onExternalSync);

    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("easylife:notifications-sync", onExternalSync);
    };
  }, [fetchNotifications]);

  // Close dropdown when clicking outside or pressing Escape
  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const handleToggle = () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen) {
      void fetchNotifications(undefined, false);
    }
  };

  const handleMarkAsRead = async (notification: NotificationItem) => {
    setIsOpen(false);
    if (!notification.is_read) {
      mutationEpochRef.current += 1;
      activeFetchControllerRef.current?.abort();
      const nextList = notifications.map((n) =>
        n.id === notification.id ? { ...n, is_read: true } : n
      );
      const nextUnread = Math.max(0, unreadCount - 1);
      setNotifications(nextList);
      setUnreadCount(nextUnread);
      broadcastNotificationsSync(nextUnread, nextList);

      const result = await markNotificationReadAction(notification.id);
      if (!result?.success) {
        void fetchNotifications(undefined, true);
      }
    }

    if (notification.action_url) {
      router.push(notification.action_url);
    }
  };

  const handleMarkAllRead = async () => {
    if (isSaving) return;
    mutationEpochRef.current += 1;
    activeFetchControllerRef.current?.abort();
    const nextList = notifications.map((n) => ({ ...n, is_read: true }));
    setNotifications(nextList);
    setUnreadCount(0);
    broadcastNotificationsSync(0, nextList);
    setIsSaving(true);
    try {
      const result = await markAllNotificationsReadAction();
      if (!result?.success) {
        await fetchNotifications(undefined, true);
      }
    } finally {
      setIsSaving(false);
    }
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

  return (
    <div className="relative shrink-0" ref={dropdownRef}>
      {/* Bell Trigger Button */}
      <button
        type="button"
        onClick={handleToggle}
        aria-label={unreadCount > 0 ? `View notifications (${unreadCount} unread)` : "View notifications"}
        aria-expanded={isOpen}
        aria-haspopup="true"
        className="relative inline-flex items-center justify-center w-9 h-9 rounded-full border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#1F2328] text-[#4A525C] dark:text-[#C3C8CF] hover:border-[#E8590C] hover:text-[#E8590C] transition cursor-pointer"
      >
        <svg className="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
          />
        </svg>

        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E8590C] text-white font-extrabold text-[10px] flex items-center justify-center ring-2 ring-white dark:ring-[#1F2328]">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {/* Notifications Dropdown Panel */}
      {isOpen && (
        <div
          role="region"
          aria-label="Notifications panel"
          className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-[68px] sm:top-auto sm:mt-2 sm:w-96 bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] shadow-2xl z-50 overflow-hidden"
        >
          {/* Header */}
          <div className="p-3.5 border-b border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-between bg-[#FAF7F3] dark:bg-[#15181C]">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-[#1F2328] dark:text-[#FAF7F3]">
                Notifications
              </span>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] font-extrabold text-[10px]">
                  {unreadCount} new
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                disabled={isSaving}
                className="text-xs font-bold text-[#E8590C] hover:underline disabled:opacity-50 cursor-pointer"
              >
                Mark all read
              </button>
            )}
          </div>

          {/* List */}
          <div className="max-h-[60dvh] sm:max-h-[380px] overflow-y-auto overscroll-contain divide-y divide-[#E6E0D8]/60 dark:divide-[#2E343B]">
            {isLoadingList && notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#4A525C] dark:text-[#C3C8CF]">
                Loading notifications...
              </div>
            ) : notifications.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <span className="text-2xl">🔔</span>
                <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                  All caught up
                </p>
                <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF]">
                  Booking updates, new messages, and payment alerts will appear here automatically.
                </p>
              </div>
            ) : (
              notifications.slice(0, 8).map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => void handleMarkAsRead(n)}
                  className={`w-full text-left p-3.5 cursor-pointer transition-colors flex items-start gap-3 min-h-[64px] ${
                    !n.is_read
                      ? "bg-[#FCEBDD]/45 hover:bg-[#FCEBDD]/75 dark:bg-[#E8590C]/15 dark:hover:bg-[#E8590C]/25"
                      : "hover:bg-[#FAF7F3] dark:hover:bg-[#181B1F]"
                  }`}
                >
                  <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-center text-base shrink-0 mt-0.5">
                    {getNotificationIcon(n.notification_type)}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <p
                        className={`text-xs sm:text-sm truncate ${
                          !n.is_read
                            ? "font-bold text-[#1F2328] dark:text-[#FAF7F3]"
                            : "font-semibold text-[#4A525C] dark:text-[#C3C8CF]"
                        }`}
                      >
                        {n.title}
                      </p>
                      <span className="text-[10px] text-[#4A525C] dark:text-[#C3C8CF] shrink-0">
                        {formatRelativeTime(n.created_at)}
                      </span>
                    </div>

                    <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] line-clamp-2 leading-relaxed">
                      {n.body}
                    </p>
                  </div>
                  {!n.is_read && (
                    <span
                      aria-label="Unread"
                      className="w-2 h-2 rounded-full bg-[#E8590C] shrink-0 mt-2"
                    />
                  )}
                </button>
              ))
            )}
          </div>

          {/* Footer */}
          <div className="p-3 border-t border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-center">
            <Link
              href={notificationsHref}
              onClick={() => setIsOpen(false)}
              className="text-xs font-bold text-[#E8590C] hover:underline"
            >
              View All Notifications &rarr;
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
