"use client";

import React, { useEffect, useState } from "react";
import type {
  ControlledRevenueStreamKey,
  PublicRevenueStreamStatus,
} from "@/lib/finance/revenue-stream-controls";

export type RevenueStreamStatusMap = Partial<
  Record<ControlledRevenueStreamKey, PublicRevenueStreamStatus>
>;

let cachedMap: RevenueStreamStatusMap | null = null;
let cachedAt = 0;
let inflightPromise: Promise<RevenueStreamStatusMap> | null = null;

async function fetchRevenueStreamStatusMap(): Promise<RevenueStreamStatusMap> {
  const now = Date.now();
  if (cachedMap && now - cachedAt < 15_000) {
    return cachedMap;
  }
  if (!inflightPromise) {
    inflightPromise = fetch("/api/revenue-streams/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const next: RevenueStreamStatusMap =
          json && typeof json === "object"
            ? (json.streams || json) as RevenueStreamStatusMap
            : {};
        cachedMap = next;
        cachedAt = Date.now();
        return next;
      })
      .catch(() => cachedMap || {})
      .finally(() => {
        inflightPromise = null;
      });
  }
  return inflightPromise;
}

export function useRevenueStreamStatuses(): {
  streams: RevenueStreamStatusMap;
  loaded: boolean;
  isStreamEnabled: (key: ControlledRevenueStreamKey) => boolean;
  getDisabledMessage: (key: ControlledRevenueStreamKey, fallback?: string) => string;
} {
  const [streams, setStreams] = useState<RevenueStreamStatusMap>(cachedMap || {});
  const [loaded, setLoaded] = useState<boolean>(Boolean(cachedMap));

  useEffect(() => {
    let active = true;
    fetchRevenueStreamStatusMap().then((map) => {
      if (!active) return;
      setStreams(map);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const isStreamEnabled = (key: ControlledRevenueStreamKey): boolean => {
    const entry = streams[key];
    // Fail-open visually only while initial status fetch is still loading (backend always enforces authoritatively!)
    if (!entry) return true;
    return Boolean(entry.isEnabled);
  };

  const getDisabledMessage = (
    key: ControlledRevenueStreamKey,
    fallback = "This monetisation feature is temporarily paused by EasyLife administration."
  ): string => {
    return streams[key]?.disabledMessage || fallback;
  };

  return { streams, loaded, isStreamEnabled, getDisabledMessage };
}

export function RevenueStreamPausedBanner({
  streamKey,
  className = "",
  compact = false,
}: {
  streamKey: ControlledRevenueStreamKey;
  className?: string;
  compact?: boolean;
}) {
  const { loaded, isStreamEnabled, getDisabledMessage, streams } = useRevenueStreamStatuses();
  if (!loaded || isStreamEnabled(streamKey)) return null;

  const displayName = streams[streamKey]?.displayName || "Payment Service";
  const message = getDisabledMessage(streamKey);

  return (
    <div
      role="status"
      className={`rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 ${
        compact ? "px-3.5 py-2.5 text-xs" : "p-4 text-xs sm:text-sm"
      } ${className}`}
    >
      <div className="font-bold flex items-center gap-1.5">
        <span>⏸️</span>
        <span>{displayName} Temporarily Paused</span>
      </div>
      <p className="mt-1 opacity-90 leading-relaxed">{message}</p>
    </div>
  );
}
