"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { getOrCreateBookingConversationAction } from "@/app/actions/messages";

interface MessageProButtonProps {
  bookingId: string;
  label?: string;
  compact?: boolean;
  className?: string;
}

export function MessageProButton({
  bookingId,
  label = "Message Pro",
  compact = false,
  className = "",
}: MessageProButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleClick = () => {
    setErrorMsg(null);
    startTransition(async () => {
      const res = await getOrCreateBookingConversationAction(bookingId);
      if (res.success && res.conversationId) {
        router.push(`/messages?conversationId=${encodeURIComponent(res.conversationId)}`);
      } else {
        setErrorMsg(res.message || "Unable to open chat right now.");
      }
    });
  };

  return (
    <div className="inline-flex flex-col items-stretch sm:items-end gap-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={isPending}
        className={
          className ||
          `inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] hover:text-[#E8590C] transition-colors disabled:opacity-60 cursor-pointer ${
            compact ? "px-3 py-2 text-xs min-h-[38px]" : "px-4 py-2.5 text-xs sm:text-sm min-h-[44px]"
          }`
        }
      >
        <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
          />
        </svg>
        <span>{isPending ? "Opening..." : label}</span>
      </button>
      {errorMsg && (
        <span className="text-[11px] text-red-600 dark:text-red-400 font-medium">{errorMsg}</span>
      )}
    </div>
  );
}
