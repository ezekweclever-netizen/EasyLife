import React from "react";
import type { VerificationCategory } from "@easylife/shared-types";

export const VERIFIED_BADGE_LABELS: Record<VerificationCategory, string> = {
  professional: "Verified Professional",
  business: "Verified Business/Employer",
  employer: "Verified Business/Employer",
};

export function getVerifiedBadgeTooltip(category: VerificationCategory): string {
  const label = VERIFIED_BADGE_LABELS[category];
  return `${label} — Approved for EasyLife's paid verification programme. This badge does not certify identity, qualifications, licensing, or professional competence.`;
}

interface VerifiedBadgeProps {
  category: VerificationCategory;
  /** Strictly controls visibility: hidden unless true. */
  active?: boolean;
  /** Show text label beside the blue checkmark icon (default: false for compact inline icon). */
  showLabel?: boolean;
  /** Icon size variant. */
  size?: "sm" | "md";
  className?: string;
}

/**
 * EasyLife Public Paid Verification Blue Checkmark Badge.
 *
 * Displayed ONLY beside accounts with an administrator-approved, active,
 * and unexpired EasyLife Paid Verification status.
 */
export function VerifiedBadge({
  category,
  active = true,
  showLabel = false,
  size = "sm",
  className = "",
}: VerifiedBadgeProps) {
  if (!active) return null;

  const label = VERIFIED_BADGE_LABELS[category];
  const tooltip = getVerifiedBadgeTooltip(category);
  const iconSize = size === "md" ? "w-5 h-5" : "w-4 h-4";

  return (
    <span
      className={`relative inline-flex items-center gap-1 align-middle group/vbadge shrink-0 ${className}`}
      data-verified-badge={category}
      title={tooltip}
      tabIndex={0}
      aria-label={tooltip}
    >
      <svg
        className={`${iconSize} shrink-0 text-[#1D9BF0] drop-shadow-2xs`}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M12 2L14.8 4.2L18.4 4.1L19.6 7.5L22.5 9.7L21.5 13.1L22.5 16.5L19.6 18.7L18.4 22.1L14.8 22L12 24.2L9.2 22L5.6 22.1L4.4 18.7L1.5 16.5L2.5 13.1L1.5 9.7L4.4 7.5L5.6 4.1L9.2 4.2L12 2Z"
          fill="#1D9BF0"
          transform="scale(0.92) translate(1, -0.5)"
        />
        <path
          d="M9.5 12.4L11.2 14.1L15.1 10.1"
          stroke="#FFFFFF"
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showLabel && (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 whitespace-nowrap">
          {label}
        </span>
      )}

      {/* Accessible Hover / Focus Tooltip */}
      <span
        role="tooltip"
        className="pointer-events-none opacity-0 invisible group-hover/vbadge:opacity-100 group-hover/vbadge:visible group-focus-within/vbadge:opacity-100 group-focus-within/vbadge:visible transition-opacity duration-150 absolute z-50 bottom-full left-1/2 -translate-x-1/2 mb-2 w-64 rounded-xl bg-[#1F2328] text-white border border-slate-700 px-3 py-2.5 shadow-xl text-left font-normal normal-case tracking-normal"
      >
        <span className="block text-xs font-extrabold text-sky-400">
          {label}
        </span>
        <span className="block text-[11px] text-slate-200 leading-snug mt-1">
          Approved for EasyLife&apos;s paid verification programme. Does not certify identity, qualifications, licensing, or professional competence.
        </span>
      </span>
    </span>
  );
}
