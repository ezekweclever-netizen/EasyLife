"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toggleProfessionalGlobalAvailabilityAction } from "@/app/actions/pro";

interface ProAvailabilityToggleProps {
  professionalId: string;
  initialAvailable: boolean;
  compact?: boolean;
}

export function ProAvailabilityToggle({
  professionalId,
  initialAvailable,
  compact = false,
}: ProAvailabilityToggleProps) {
  const router = useRouter();
  const [isAvailable, setIsAvailable] = useState(initialAvailable);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setIsAvailable(initialAvailable);
  }, [initialAvailable]);

  const handleToggle = async () => {
    if (isSaving) return;
    const next = !isAvailable;
    setErrorMsg(null);
    setIsAvailable(next);
    setIsSaving(true);

    try {
      const res = await toggleProfessionalGlobalAvailabilityAction(professionalId, next);
      if (!res.ok) {
        setIsAvailable(!next);
        setErrorMsg(res.message || "Could not update availability.");
      } else {
        router.refresh();
      }
    } catch {
      setIsAvailable(!next);
      setErrorMsg("Network error updating availability. Please try again.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        role="switch"
        aria-checked={isAvailable}
        aria-label={isAvailable ? "Online and accepting jobs. Tap to go offline." : "Offline. Tap to go online."}
        disabled={isSaving}
        onClick={handleToggle}
        className={`w-full flex items-center justify-between gap-3 rounded-2xl border transition-colors cursor-pointer disabled:opacity-60 ${
          compact ? "px-3.5 py-2.5" : "px-4 py-3"
        } ${
          isAvailable
            ? "bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70"
            : "bg-slate-100/90 dark:bg-[#1A1E23] border-slate-200 dark:border-[#2E343B]"
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              isAvailable ? "bg-emerald-500" : "bg-slate-400"
            }`}
          />
          <div className="text-left min-w-0">
            <span
              className={`block text-sm font-bold leading-tight ${
                isAvailable
                  ? "text-emerald-900 dark:text-emerald-200"
                  : "text-slate-800 dark:text-slate-200"
              }`}
            >
              {isSaving
                ? "Updating status..."
                : isAvailable
                ? "Online — Accepting Jobs"
                : "Offline — Not Accepting Jobs"}
            </span>
            {!compact && (
              <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {isAvailable
                  ? "Customers can find and book you now"
                  : "Switch online when ready for new requests"}
              </span>
            )}
          </div>
        </div>

        {/* Clean iOS/Android style switch pill */}
        <span
          aria-hidden="true"
          className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors ${
            isAvailable ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-700"
          }`}
        >
          <span
            className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
              isAvailable ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </span>
      </button>

      {errorMsg && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400 px-1">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
