"use client";

import React, { useState } from "react";
import type {
  ControlledRevenueStreamKey,
  RevenueStreamControlHistoryRecord,
  RevenueStreamControlRecord,
} from "@/lib/finance/revenue-stream-controls";

interface RevenueStreamControlsClientProps {
  initialControls: RevenueStreamControlRecord[];
  initialHistory: RevenueStreamControlHistoryRecord[];
  canEdit: boolean;
}

const STREAM_ICONS: Record<ControlledRevenueStreamKey, string> = {
  booking_commission: "🤝",
  direct_payment_commission: "💵",
  professional_subscription: "👷",
  business_subscription: "🏢",
  employer_subscription: "💼",
  verification_payment: "✓",
  featured_listing: "⭐",
  advertising: "📢",
  lead_generation: "🎯",
  job_posting: "📋",
  premium_tools: "🧰",
  marketplace_rental_commission: "🏗️",
};

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-NG", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

export function RevenueStreamControlsClient({
  initialControls,
  initialHistory,
  canEdit,
}: RevenueStreamControlsClientProps) {
  const [controls, setControls] = useState<RevenueStreamControlRecord[]>(initialControls);
  const [history, setHistory] = useState<RevenueStreamControlHistoryRecord[]>(initialHistory);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Confirmation modal state
  const [pendingToggle, setPendingToggle] = useState<{
    control: RevenueStreamControlRecord;
    nextEnabled: boolean;
  } | null>(null);
  const [reason, setReason] = useState("");
  const [disabledMessage, setDisabledMessage] = useState("");
  const [validityHours, setValidityHours] = useState(24);

  const enabledCount = controls.filter((c) => c.is_enabled).length;
  const disabledCount = controls.length - enabledCount;

  async function refreshData() {
    const res = await fetch("/api/admin/revenue-controls", { cache: "no-store" });
    if (!res.ok) return;
    const json = await res.json();
    if (Array.isArray(json.controls)) setControls(json.controls);
    if (Array.isArray(json.history)) setHistory(json.history);
  }

  function requestToggle(control: RevenueStreamControlRecord, nextEnabled: boolean) {
    if (!canEdit) return;
    setPendingToggle({ control, nextEnabled });
    setReason("");
    setDisabledMessage(control.disabled_message);
    setValidityHours(control.in_flight_validity_hours || 24);
  }

  async function confirmToggleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingToggle) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/revenue-controls", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          streamKey: pendingToggle.control.stream_key,
          isEnabled: pendingToggle.nextEnabled,
          reason: reason.trim() || undefined,
          disabledMessage: !pendingToggle.nextEnabled ? disabledMessage.trim() : undefined,
          inFlightValidityHours: Number(validityHours),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          text: json.error || "Failed to update revenue stream control.",
        });
        return;
      }

      const actionWord = pendingToggle.nextEnabled ? "enabled" : "disabled";
      const inFlightSuffix =
        !pendingToggle.nextEnabled && json.markedInFlightCount > 0
          ? ` (${json.markedInFlightCount} pending in-flight payment(s) preserved under the ${validityHours}h validity rule.)`
          : "";

      setBanner({
        type: "success",
        text: `${pendingToggle.control.display_name} successfully ${actionWord}.${inFlightSuffix}`,
      });
      setPendingToggle(null);
      await refreshData();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#E8590C]">
            ⚡ Super Administrator Controls
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
            Revenue Stream Controls
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Independently enable or pause EasyLife monetisation streams in real time across frontend checkouts and backend payment endpoints.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs font-extrabold">
            Active: {enabledCount}
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 text-xs font-extrabold">
            Paused: {disabledCount}
          </span>
        </div>
      </div>

      {/* Wallet & Historical Record Protection Guarantee Banner */}
      <div className="rounded-2xl border border-slate-200 dark:border-[#343B44] bg-white dark:bg-[#252A30] p-4 flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
        <div className="space-y-1">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
            🛡️ Financial Integrity &amp; Professional Wallet Protection
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Disabling any stream immediately blocks <strong>new</strong> payment initiation on both frontend and backend while preserving historical financial records, active subscriptions/badges, refunds, already-initiated in-flight payments (within validity window), and all existing professional wallet balances &amp; pending withdrawals.
          </p>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`rounded-xl border p-4 text-sm flex items-start justify-between gap-3 ${
            banner.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
              : "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200"
          }`}
        >
          <span className="font-semibold">{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {/* 8 Independent Revenue Stream Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {controls.map((control) => {
          const icon = STREAM_ICONS[control.stream_key] || "💳";
          return (
            <div
              key={control.stream_key}
              className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition ${
                control.is_enabled
                  ? "bg-white dark:bg-[#252A30] border-slate-200 dark:border-[#343B44]"
                  : "bg-slate-50 dark:bg-[#1B1F24] border-orange-300/70 dark:border-orange-900/60"
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-lg shrink-0">
                      {icon}
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-base font-extrabold text-slate-900 dark:text-white leading-tight">
                        {control.display_name}
                      </h2>
                      <div className="text-[11px] font-mono text-slate-400">
                        {control.stream_key}
                      </div>
                    </div>
                  </div>

                  {/* Operational Status + Toggle Switch */}
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider border ${
                        control.is_enabled
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                          : "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30"
                      }`}
                    >
                      {control.is_enabled ? "ON" : "OFF"}
                    </span>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={control.is_enabled}
                      aria-label={`Toggle ${control.display_name}`}
                      disabled={!canEdit || busy}
                      onClick={() => requestToggle(control, !control.is_enabled)}
                      className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        control.is_enabled ? "bg-[#E8590C]" : "bg-slate-400 dark:bg-slate-600"
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                          control.is_enabled ? "translate-x-6" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {control.description}
                </p>

                {!control.is_enabled && (
                  <div className="rounded-xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 p-3 text-xs text-orange-900 dark:text-orange-200">
                    <strong>Active user notice:</strong> {control.disabled_message}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <div>
                  Last changed: <strong className="text-slate-700 dark:text-slate-200">{formatDateTime(control.last_changed_at)}</strong>
                  {control.last_changed_by_name ? ` by ${control.last_changed_by_name}` : ""}
                </div>
                <span className="font-mono">In-flight window: {control.in_flight_validity_hours}h</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Immutable Audit History */}
      <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 dark:border-[#343B44] flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Revenue Control Audit History
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Immutable append-only record of every global revenue switch action.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">
            {history.length} event{history.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="overflow-x-auto">
          {history.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No revenue stream switches have been changed yet. Every toggle will be permanently recorded here.
            </div>
          ) : (
            <table className="w-full text-xs text-left min-w-[640px]">
              <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4 font-bold">Date &amp; Time</th>
                  <th className="py-3 px-4 font-bold">Revenue Stream</th>
                  <th className="py-3 px-4 font-bold">Change</th>
                  <th className="py-3 px-4 font-bold">Administrator</th>
                  <th className="py-3 px-4 font-bold">Reason</th>
                  <th className="py-3 px-4 font-bold">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-500 dark:text-slate-400">
                      {formatDateTime(h.created_at)}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-slate-800 dark:text-slate-100">
                      {h.stream_key}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-bold">{h.previous_status ? "ON" : "OFF"}</span>
                      {" → "}
                      <span
                        className={`font-extrabold ${
                          h.new_status ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {h.new_status ? "ON" : "OFF"}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        {h.actor_name || "Super Admin"}
                      </div>
                      {h.actor_email && (
                        <div className="text-[11px] text-slate-400">{h.actor_email}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 max-w-xs">
                      {h.reason || "—"}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                          h.operation_result === "success"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-red-500/15 text-red-700 dark:text-red-300"
                        }`}
                      >
                        {h.operation_result}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* CONFIRMATION MODAL */}
      {pendingToggle && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl my-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Confirm {pendingToggle.nextEnabled ? "Enabling" : "Disabling"}{" "}
                  {pendingToggle.control.display_name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Stream Key: <code className="font-mono">{pendingToggle.control.stream_key}</code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingToggle(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white font-bold"
              >
                ✕
              </button>
            </div>

            {!pendingToggle.nextEnabled ? (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                <div className="font-bold">What happens immediately when disabled:</div>
                <ul className="list-disc pl-4 space-y-1">
                  <li>New payment initiation for this stream is blocked on frontend &amp; backend.</li>
                  <li>Previously initiated in-flight payments remain verifiable for {validityHours} hours.</li>
                  <li>Historical records, active services, refunds, and professional wallet balances remain 100% intact.</li>
                </ul>
              </div>
            ) : (
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3.5 text-xs text-emerald-900 dark:text-emerald-200">
                Re-enabling restores payment initiation for this stream using existing pricing and configuration without altering historical records.
              </div>
            )}

            <form onSubmit={confirmToggleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Reason for Change (recorded in immutable audit history)
                </label>
                <textarea
                  rows={2}
                  required={!pendingToggle.nextEnabled}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    pendingToggle.nextEnabled
                      ? "e.g. Commercial review complete, restoring checkout"
                      : "e.g. Scheduled pricing update or compliance pause"
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2 text-sm"
                />
              </div>

              {!pendingToggle.nextEnabled && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Message Shown to Users
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={disabledMessage}
                      onChange={(e) => setDisabledMessage(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      In-Flight Payment Validity Window (hours)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={168}
                      value={validityHours}
                      onChange={(e) => setValidityHours(Number(e.target.value) || 24)}
                      className="w-32 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm"
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPendingToggle(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className={`px-5 py-2.5 rounded-xl text-white text-xs font-bold disabled:opacity-50 ${
                    pendingToggle.nextEnabled
                      ? "bg-emerald-600 hover:bg-emerald-500"
                      : "bg-[#E8590C] hover:bg-[#d14e09]"
                  }`}
                >
                  {busy
                    ? "Applying..."
                    : pendingToggle.nextEnabled
                      ? "Confirm Enable Stream"
                      : "Confirm Disable Stream"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
