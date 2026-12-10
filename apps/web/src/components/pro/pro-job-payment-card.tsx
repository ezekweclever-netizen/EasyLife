"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

interface ProJobPaymentCardProps {
  bookingId: string;
  referenceCode: string;
  agreedAmountKobo: number | null;
  paymentMode?: string | null;
  paymentStatus?: string | null;
  directPaymentMethod?: string | null;
  directPaymentAmountKobo?: number | null;
  customerPaymentConfirmedAt?: string | null;
  proPaymentConfirmedAt?: string | null;
  commissionCollectionStatus?: string | null;
  onlineSplitApplied?: boolean | null;
  bookingStatus: string;
}

function formatNaira(kobo: number | null | undefined): string {
  if (!kobo || kobo <= 0) return "Pending";
  return `₦${(kobo / 100).toLocaleString("en-NG")}`;
}

export function ProJobPaymentCard({
  bookingId,
  agreedAmountKobo,
  paymentMode,
  paymentStatus,
  directPaymentMethod,
  directPaymentAmountKobo,
  customerPaymentConfirmedAt,
  proPaymentConfirmedAt,
  commissionCollectionStatus,
  onlineSplitApplied,
  bookingStatus,
}: ProJobPaymentCardProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const isDirect = paymentMode === "direct_payment";
  const isPaid = paymentStatus === "paid";
  const isCancelled = bookingStatus === "cancelled";
  const displayAmount = directPaymentAmountKobo || agreedAmountKobo;

  async function handleConfirmDirectReceipt() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bookings/${bookingId}/direct-payment/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          directPaymentMethod: directPaymentMethod || "cash",
          confirmedAmountNaira: displayAmount ? Math.round(displayAmount / 100) : undefined,
        }),
      });
      const json = await res.json();
      setFeedback({
        ok: res.ok && json.ok,
        text: json.message || json.error || "Direct payment receipt confirmation saved.",
      });
      if (res.ok && json.ok) router.refresh();
    } catch {
      setFeedback({ ok: false, text: "Network error confirming direct payment receipt." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="p-4 sm:p-5 rounded-xl bg-slate-50 dark:bg-[#14171A] border border-slate-200 dark:border-[#2E343B] space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
            Payment Method &amp; Commission Status
          </span>
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                isDirect
                  ? "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
                  : "bg-blue-100 text-blue-900 dark:bg-blue-950/60 dark:text-blue-300"
              }`}
            >
              {isDirect
                ? `Direct (${(directPaymentMethod || "cash").replace(/_/g, " ")})`
                : onlineSplitApplied
                  ? "Online Paystack (Split)"
                  : "Online (Paystack)"}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                isPaid
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              {isPaid ? "Paid ✓" : (paymentStatus || "Unpaid").replace(/_/g, " ")}
            </span>
            {isDirect && commissionCollectionStatus && commissionCollectionStatus !== "none" && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FCEBDD] text-[#9A3412] dark:bg-[#E8590C]/20 dark:text-[#FDBA74]">
                Commission: {commissionCollectionStatus.replace(/_/g, " ")}
              </span>
            )}
          </div>
        </div>
        {displayAmount && displayAmount > 0 && (
          <div className="text-right">
            <span className="text-[11px] text-slate-500 block">Agreed Value</span>
            <span className="text-xl font-extrabold text-[#E8590C]">{formatNaira(displayAmount)}</span>
          </div>
        )}
      </div>

      {isDirect && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div className="p-2.5 rounded-lg bg-white dark:bg-[#1F2328] border border-slate-200 dark:border-[#2E343B]">
            <span className="text-[10px] font-bold uppercase text-slate-400 block">Customer Confirmation</span>
            <span className={`font-semibold ${customerPaymentConfirmedAt ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
              {customerPaymentConfirmedAt ? "Confirmed ✓" : "Pending customer confirmation"}
            </span>
          </div>
          <div className="p-2.5 rounded-lg bg-white dark:bg-[#1F2328] border border-slate-200 dark:border-[#2E343B]">
            <span className="text-[10px] font-bold uppercase text-slate-400 block">Your Receipt Confirmation</span>
            <span className={`font-semibold ${proPaymentConfirmedAt ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
              {proPaymentConfirmedAt ? "Confirmed ✓" : "Pending your confirmation"}
            </span>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.ok ? "status" : "alert"}
          className={`p-2.5 rounded-lg text-xs font-semibold border ${
            feedback.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-200"
              : "bg-red-50 border-red-200 text-red-800 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {isDirect && !proPaymentConfirmedAt && !isCancelled && (
        <button
          type="button"
          disabled={busy}
          onClick={handleConfirmDirectReceipt}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
        >
          {busy ? "Confirming..." : "Confirm Direct Payment Received"}
        </button>
      )}
    </div>
  );
}
