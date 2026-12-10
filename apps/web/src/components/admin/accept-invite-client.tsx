"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { EasyLifeLogo } from "@/components/ui/logo";

export function AcceptInviteClient({ initialToken }: { initialToken: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error" | "activated">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [inviteInfo, setInviteInfo] = useState<{
    fullName: string;
    email: string;
    roleLabel: string;
    expiresAt: string;
  } | null>(null);

  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!initialToken) {
      setStatus("error");
      setErrorMsg("Missing invitation token. Please open the exact invitation link sent to your email.");
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/admin/invitations/accept?token=${encodeURIComponent(initialToken)}`,
          { cache: "no-store" }
        );
        const json = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setStatus("error");
          setErrorMsg(json.error || "This invitation link is invalid or has expired.");
          return;
        }
        setInviteInfo(json);
        setFullName(json.fullName || "");
        setStatus("ready");
      } catch {
        if (!cancelled) {
          setStatus("error");
          setErrorMsg("Unable to verify invitation right now. Please try again.");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialToken]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");
    if (password.length < 8) {
      setErrorMsg("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: initialToken,
          password,
          fullName: fullName.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error || "Failed to activate administrator account.");
        return;
      }
      setStatus("activated");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#1F2328] text-white flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-[#252A30] border border-[#343B44] rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <EasyLifeLogo theme="dark" size="md" />
          <span className="px-3 py-1 rounded-full bg-[#E8590C]/20 text-[#E8590C] text-xs font-bold uppercase tracking-wider">
            Administrator Invitation
          </span>
        </div>

        {status === "loading" && (
          <div className="text-center text-sm text-slate-300 py-6">
            Verifying your secure administrator invitation...
          </div>
        )}

        {status === "error" && (
          <div className="space-y-4 text-center">
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-4 text-sm text-red-200">
              {errorMsg}
            </div>
            <Link
              href="/admin/login"
              className="inline-block w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-bold text-white transition"
            >
              Go to Administrator Sign In
            </Link>
          </div>
        )}

        {status === "ready" && inviteInfo && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="rounded-xl bg-slate-900/70 border border-slate-700 p-4 space-y-1 text-xs">
              <div className="text-slate-400">Invited Email (Verified on Activation)</div>
              <div className="text-sm font-bold text-white">{inviteInfo.email}</div>
              <div className="text-slate-300 pt-1">
                Assigned Role: <span className="text-[#E8590C] font-bold">{inviteInfo.roleLabel}</span>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-red-500/15 border border-red-500/40 p-3 text-xs text-red-200">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Full Name</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                Create Individual Password (min 8 characters)
              </label>
              <input
                required
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">Confirm Password</label>
              <input
                required
                type="password"
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-sm font-extrabold transition disabled:opacity-50"
            >
              {submitting ? "Activating Account..." : "Activate Administrator Account"}
            </button>
          </form>
        )}

        {status === "activated" && (
          <div className="space-y-4 text-center">
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 p-4 text-sm text-emerald-200">
              Your individual administrator account is now active! Sign in with your verified email and password.
            </div>
            <Link
              href="/admin/login"
              className="inline-block w-full py-3 px-4 rounded-xl bg-[#E8590C] hover:bg-[#d14e09] text-white text-sm font-extrabold transition"
            >
              Sign In to Admin Console
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
