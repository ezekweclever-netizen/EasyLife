"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { getOrCreateDirectProConversationAction } from "@/app/actions/messages";

interface MessageProProfileButtonProps {
  professionalId: string;
  isAuthenticated: boolean;
  isOwnProfile?: boolean;
  className?: string;
}

export function MessageProProfileButton({
  professionalId,
  isAuthenticated,
  isOwnProfile = false,
  className,
}: MessageProProfileButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (isOwnProfile) return null;

  const handleClick = () => {
    setErrorMsg(null);
    if (!isAuthenticated) {
      router.push(`/login?next=${encodeURIComponent(`/professionals/${professionalId}`)}`);
      return;
    }

    startTransition(async () => {
      const res = await getOrCreateDirectProConversationAction(professionalId);
      if (res.success && res.conversationId) {
        router.push(`/messages?conversationId=${encodeURIComponent(res.conversationId)}`);
      } else {
        setErrorMsg(res.message || "Unable to open conversation right now.");
      }
    });
  };

  return (
    <div className="w-full space-y-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={isPending}
        className={
          className ||
          "w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] hover:text-[#E8590C] transition-colors shadow-xs min-h-[44px] disabled:opacity-60 cursor-pointer"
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
        <span>{isPending ? "Opening chat..." : "Message Professional"}</span>
      </button>
      {errorMsg && (
        <p className="text-[11px] text-red-600 dark:text-red-400 font-medium text-center">
          {errorMsg}
        </p>
      )}
    </div>
  );
}
