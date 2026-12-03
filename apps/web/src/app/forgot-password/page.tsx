"use client";

import React, { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import {
  requestPasswordResetAction,
  updatePasswordAction,
  verifyRecoveryTokenAction,
  type PasswordRecoveryState,
} from "@/app/actions/auth";
import { PublicShell } from "@/components/site/public-shell";
import { Button } from "@/components/ui/button";

const initialState: PasswordRecoveryState = {
  status: "idle",
  message: "",
};

export default function ForgotPasswordPage() {
  const [recoveryToken, setRecoveryToken] = useState<string>("");
  const [hasCookieRecovery, setHasCookieRecovery] = useState(false);
  const [isVerifyingLink, setIsVerifyingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const [requestState, requestAction, isRequestPending] = useActionState(
    requestPasswordResetAction,
    initialState
  );
  const [updateState, updateAction, isUpdatePending] = useActionState(
    updatePasswordAction,
    initialState
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    let active = true;

    const searchParams = new URLSearchParams(window.location.search);
    const hash = window.location.hash.replace(/^#/, "");
    const hashParams = new URLSearchParams(hash);

    // 1. Check for expired or invalid link errors in query or hash
    const urlError =
      searchParams.get("error_description") ||
      searchParams.get("error") ||
      hashParams.get("error_description") ||
      hashParams.get("error");
    const errorCode = searchParams.get("error_code") || hashParams.get("error_code");

    if (urlError || errorCode) {
      const friendlyError =
        errorCode === "otp_expired"
          ? "Your password reset link has expired or has already been used. Please request a new reset link below."
          : urlError || "This password reset link is invalid or has expired. Please request a new one.";
      setLinkError(friendlyError);
      if (window.history?.replaceState) {
        window.history.replaceState(null, "", "/forgot-password");
      }
      return;
    }

    // 2. Check for implicit access_token in URL hash
    const tokenFromHash = hashParams.get("access_token");
    if (tokenFromHash) {
      setRecoveryToken(tokenFromHash);
      if (window.history?.replaceState) {
        window.history.replaceState(null, "", "/forgot-password?mode=reset");
      }
      return;
    }

    // 3. Check for token_hash in query string (Supabase email template flow)
    const tokenHash = searchParams.get("token_hash");
    const type = searchParams.get("type");
    if (tokenHash && (!type || type === "recovery")) {
      setIsVerifyingLink(true);
      verifyRecoveryTokenAction(tokenHash)
        .then((res) => {
          if (!active) return;
          if (res.ok) {
            setHasCookieRecovery(true);
            setLinkError(null);
            if (window.history?.replaceState) {
              window.history.replaceState(null, "", "/forgot-password?mode=reset");
            }
          } else {
            setLinkError(
              res.message ||
                "This password reset link is invalid or has expired. Please request a new link below."
            );
            if (window.history?.replaceState) {
              window.history.replaceState(null, "", "/forgot-password");
            }
          }
        })
        .catch(() => {
          if (active) {
            setLinkError("Could not verify your reset link. Please request a new one below.");
          }
        })
        .finally(() => {
          if (active) setIsVerifyingLink(false);
        });
      return;
    }

    // 4. If routed via /auth/callback?type=recovery -> /forgot-password?mode=reset,
    // verify that our HttpOnly recovery cookie is active
    if (searchParams.get("mode") === "reset") {
      setIsVerifyingLink(true);
      fetch("/api/auth/recovery-status", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : { hasRecoverySession: false }))
        .then((data: { hasRecoverySession?: boolean }) => {
          if (!active) return;
          if (data.hasRecoverySession) {
            setHasCookieRecovery(true);
          } else {
            setLinkError(
              "Your password reset session has expired or is missing. Please enter your email below to request a fresh reset link."
            );
          }
        })
        .catch(() => {
          if (active) {
            setLinkError("Could not verify your reset session. Please request a new reset link.");
          }
        })
        .finally(() => {
          if (active) setIsVerifyingLink(false);
        });
    }

    return () => {
      active = false;
    };
  }, []);

  const canResetPassword = Boolean(recoveryToken) || hasCookieRecovery;

  return (
    <PublicShell>
      <div className="py-6 sm:py-10 bg-[#FAF7F3] dark:bg-[#15181C] min-h-[calc(100vh-5.5rem)] flex flex-col justify-center">
        <div className="w-full max-w-md mx-auto px-4 sm:px-6">
          <div className="text-center mb-5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1F2328] dark:text-[#FAF7F3]">
              {canResetPassword ? "Set a New Password" : "Reset Your Password"}
            </h1>
            <p className="mt-1.5 text-sm sm:text-base text-slate-600 dark:text-[#C3C8CF]">
              {canResetPassword
                ? "Choose a strong new password (at least 8 characters, including 1 letter and 1 number) for your EasyLife account."
                : "Enter the email address associated with your EasyLife account and we will send you a password reset link."}
            </p>
          </div>

          <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 sm:p-8 shadow-xs">
            {isVerifyingLink ? (
              <div className="py-8 text-center space-y-3">
                <div className="w-8 h-8 rounded-full border-3 border-[#E8590C] border-t-transparent animate-spin mx-auto" />
                <p className="text-sm font-semibold text-[#1F2328] dark:text-[#FAF7F3]">
                  Verifying your password reset link...
                </p>
              </div>
            ) : canResetPassword ? (
              updateState.status === "success" ? (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 p-5 text-sm text-emerald-900 dark:text-emerald-200 space-y-4 text-center"
                >
                  <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-bold text-2xl mx-auto flex items-center justify-center">
                    ✓
                  </div>
                  <p className="font-semibold">{updateState.message}</p>
                  <Link
                    href="/login"
                    className="inline-flex w-full justify-center items-center px-5 py-3 rounded-xl bg-[#E8590C] text-white font-bold text-sm hover:bg-[#C84A06] transition-colors"
                  >
                    Sign In With New Password →
                  </Link>
                </div>
              ) : (
                <form action={updateAction} className="space-y-5">
                  <input type="hidden" name="accessToken" value={recoveryToken} />
                  {updateState.status === "error" && (
                    <div
                      role="alert"
                      className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-300 space-y-2"
                    >
                      <p>{updateState.message}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryToken("");
                          setHasCookieRecovery(false);
                          setLinkError(null);
                        }}
                        className="text-xs font-bold text-[#E8590C] hover:underline"
                      >
                        Request a new password reset link →
                      </button>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="newPassword"
                        className="block text-sm font-semibold text-[#1F2328] dark:text-slate-200"
                      >
                        New Password
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="text-xs font-semibold text-[#E8590C] hover:underline"
                      >
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                    <input
                      id="newPassword"
                      name="newPassword"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={8}
                      required
                      className="w-full h-12 px-3.5 rounded-lg border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-base text-[#1F2328] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                      placeholder="At least 8 chars, 1 letter & 1 number"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="confirmPassword"
                      className="block text-sm font-semibold text-[#1F2328] dark:text-slate-200 mb-1.5"
                    >
                      Confirm New Password
                    </label>
                    <input
                      id="confirmPassword"
                      name="confirmPassword"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={8}
                      required
                      className="w-full h-12 px-3.5 rounded-lg border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-base text-[#1F2328] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                      placeholder="Re-enter your new password"
                    />
                  </div>

                  <Button type="submit" fullWidth disabled={isUpdatePending}>
                    {isUpdatePending ? "Updating Password..." : "Update Password"}
                  </Button>
                </form>
              )
            ) : (
              <form action={requestAction} className="space-y-5">
                {linkError && (
                  <div
                    role="alert"
                    className="rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 p-4 text-sm text-amber-900 dark:text-amber-200"
                  >
                    {linkError}
                  </div>
                )}
                {requestState.status === "error" && (
                  <div
                    role="alert"
                    className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-300"
                  >
                    {requestState.message}
                  </div>
                )}
                {requestState.status === "success" && (
                  <div
                    role="status"
                    className="rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 p-4 text-sm text-emerald-900 dark:text-emerald-200"
                  >
                    {requestState.message}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="reset-email"
                    className="block text-sm font-semibold text-[#1F2328] dark:text-slate-200 mb-1.5"
                  >
                    Registered Email Address
                  </label>
                  <input
                    id="reset-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    className="w-full h-12 px-3.5 rounded-lg border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-base text-[#1F2328] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                    placeholder="e.g. name@example.com"
                  />
                </div>

                <Button type="submit" fullWidth disabled={isRequestPending}>
                  {isRequestPending ? "Sending Reset Link..." : "Send Password Reset Link"}
                </Button>

                <div className="text-center pt-1">
                  <Link
                    href="/login"
                    className="text-sm font-semibold text-[#E8590C] hover:underline"
                  >
                    ← Back to Sign In
                  </Link>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </PublicShell>
  );
}
