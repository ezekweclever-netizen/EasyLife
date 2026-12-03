"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Defense-in-depth handler for Supabase Auth implicit hash fragments (#access_token=... or #error=...)
 * that fall back to the Site URL (/) instead of /auth/callback.
 */
export function AuthHashCatcher() {
  const router = useRouter();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const rawHash = window.location.hash;
    if (!rawHash || rawHash.length < 2) return;

    const params = new URLSearchParams(rawHash.slice(1));
    const hasAuthToken = Boolean(params.get("access_token"));
    const authType = params.get("type") || "";
    const hashError = params.get("error") || params.get("error_code") || params.get("error_description");

    if (hasAuthToken && (authType === "recovery" || authType === "signup" || authType === "magiclink" || authType === "invite" || params.get("refresh_token"))) {
      // Forward full hash fragment to our session catcher page
      window.location.replace(`/auth/callback/session${rawHash}`);
      return;
    }

    if (hashError) {
      const msg =
        params.get("error_description") ||
        "This authentication link is invalid or has expired. Please request a new link.";
      if (authType === "recovery" || msg.toLowerCase().includes("reset")) {
        router.replace(`/forgot-password?error=${encodeURIComponent(msg)}`);
      } else {
        router.replace(`/auth/verified?status=error&message=${encodeURIComponent(msg)}`);
      }
    }
  }, [router]);

  return null;
}
