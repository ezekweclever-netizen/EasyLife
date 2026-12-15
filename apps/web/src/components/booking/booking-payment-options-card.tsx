"use client";

import React, { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { CustomerBookingItem } from "@/lib/supabase/customer";
import {
  RevenueStreamPausedBanner,
  useRevenueStreamStatuses,
} from "@/components/finance/revenue-stream-status-banner";

interface BookingPaymentOptionsCardProps {
  booking: CustomerBookingItem;
  onUpdated: () => void;
}

const DIRECT_METHOD_OPTIONS: Array<{
  value: "cash" | "bank_transfer" | "pos" | "other";
  label: string;
}> = [
  { value: "cash", label: "Cash" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "pos", label: "POS Card Terminal" },
  { value: "other", label: "Other Agreed Method" },
];

function formatNaira(kobo: number | null | undefined): string {
  if (!kobo || kobo <= 0) return "Pending Quote";
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(kobo / 100);
}

export function BookingPaymentOptionsCard({
  booking,
  onUpdated,
}: BookingPaymentOptionsCardProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isStreamEnabled } = useRevenueStreamStatuses();
  const onlineBookingCheckoutEnabled = isStreamEnabled("booking_commission");
  const directCommissionEnabled = isStreamEnabled("direct_payment_commission");

  const [selectedMode, setSelectedMode] = useState<"online_paystack" | "direct_payment">(
    booking.payment_mode === "direct_payment" ? "direct_payment" : "online_paystack"
  );
  const [directMethod, setDirectMethod] = useState<"cash" | "bank_transfer" | "pos" | "other">(
    booking.direct_payment_method || "cash"
  );
  const [directAmountNaira, setDirectAmountNaira] = useState<string>(
    booking.agreed_amount_kobo
      ? String(Math.round(booking.agreed_amount_kobo / 100))
      : booking.direct_payment_amount_kobo
      ? String(Math.round(booking.direct_payment_amount_kobo / 100))
      : ""
  );
  const [directNotes, setDirectNotes] = useState(booking.direct_payment_notes || "");
  const [busy, setBusy] = useState(false);
  const [verifyingRef, setVerifyingRef] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const isPaid = booking.payment_status === "paid";
  const isCancelled = booking.status === "cancelled";
  const canPay = !isCancelled && Boolean(booking.professional_id);
  const agreedAmountKobo = booking.agreed_amount_kobo || booking.direct_payment_amount_kobo || 0;

  // Automatically verify Paystack redirect callback (?reference=... or ?trxref=...)
  useEffect(() => {
    const ref = searchParams.get("reference") || searchParams.get("trxref");
    if (!ref || isPaid || verifyingRef) return;
    let active = true;
    setVerifyingRef(true);
    fetch(`/api/bookings/${booking.id}/payment-option`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "verify_online", reference: ref }),
    })
      .then((r) => r.json().then((j) => ({ ok: r.ok && j.ok, json: j })))
      .then(({ ok, json }) => {
        if (!active) return;
        setFeedback({
          ok,
          text: ok
            ? `Online payment verified (${ref}). Receipt and commission settlement recorded.`
            : json.error || "Unable to verify online payment yet.",
        });
        if (ok) {
          onUpdated();
          router.replace(`/bookings/${booking.id}`);
        }
      })
      .finally(() => {
        if (active) setVerifyingRef(false);
      });
    return () => {
      active = false;
    };
  }, [searchParams, booking.id, isPaid, verifyingRef, onUpdated, router]);

  async function handleSelectMode(mode: "online_paystack" | "direct_payment") {
    setSelectedMode(mode);
    if (isPaid || isCancelled) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bookings/${booking.id}/payment-option`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "select_mode",
          paymentMode: mode,
          directPaymentMethod: mode === "direct_payment" ? directMethod : null,
          notes: directNotes,
        }),
      });
      const json = await res.json();
      setFeedback({
        ok: res.ok && json.ok,
        text: json.message || json.error || "Payment option updated.",
      });
      if (res.ok && json.ok) onUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function handleInitiateOnlinePayment() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bookings/${booking.id}/payment-option`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "initiate_online" }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.authorizationUrl) {
        setFeedback({
          ok: false,
          text: json.error || "Unable to launch Paystack online checkout right now.",
        });
        return;
      }
      window.location.href = json.authorizationUrl;
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDirectPayment(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bookings/${booking.id}/direct-payment/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          directPaymentMethod: directMethod,
          confirmedAmountNaira: directAmountNaira ? Number(directAmountNaira) : undefined,
          notes: directNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      setFeedback({
        ok: res.ok && json.ok,
        text: json.message || json.error || "Direct payment confirmation recorded.",
      });
      if (res.ok && json.ok) onUpdated();
    } finally {
      setBusy(false);
    }
  }

  if (isCancelled) return null;

  return (
    <section className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-5 sm:p-7 shadow-xs space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#9A3412] dark:text-[#FDBA74]">
            Flexible Marketplace Payment
          </span>
          <h2 className="text-base sm:text-lg font-extrabold text-[#1F2328] dark:text-white mt-1">
            Payment Method &amp; Confirmation
          </h2>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Choose to pay online through EasyLife (Paystack) or pay your professional directly using cash, bank transfer, or POS.
          </p>
        </div>

        <div className="text-left sm:text-right shrink-0">
          <span className="text-[11px] text-[#64748B] dark:text-slate-400 block">Agreed Service Amount</span>
          <span className="text-lg font-extrabold text-[#E8590C]">
            {formatNaira(agreedAmountKobo)}
          </span>
          <span
            className={`mt-1 inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
              isPaid
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
            }`}
          >
            {isPaid ? "Payment Confirmed" : (booking.payment_status || "unpaid").replace(/_/g, " ")}
          </span>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.ok ? "status" : "alert"}
          className={`p-3.5 rounded-2xl text-xs font-semibold border ${
            feedback.ok
              ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
              : "bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Payment Option Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          disabled={busy || isPaid}
          onClick={() => handleSelectMode("online_paystack")}
          className={`text-left p-4 rounded-2xl border-2 transition cursor-pointer disabled:opacity-70 ${
            selectedMode === "online_paystack"
              ? "border-[#E8590C] bg-[#FFF8F3] dark:bg-[#E8590C]/10"
              : "border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C]/40"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#1F2328] dark:text-white">
              Pay Online (Paystack)
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              Card / Transfer / USSD
            </span>
          </div>
          <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1.5 leading-relaxed">
            Pay seamlessly via EasyLife&apos;s Paystack gateway. Platform commission is settled automatically with full digital receipts.
          </p>
        </button>

        <button
          type="button"
          disabled={busy || isPaid}
          onClick={() => handleSelectMode("direct_payment")}
          className={`text-left p-4 rounded-2xl border-2 transition cursor-pointer disabled:opacity-70 ${
            selectedMode === "direct_payment"
              ? "border-[#E8590C] bg-[#FFF8F3] dark:bg-[#E8590C]/10"
              : "border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C]/40"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#1F2328] dark:text-white">
              Pay Professional Directly
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              Cash / Bank / POS
            </span>
          </div>
          <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-1.5 leading-relaxed">
            Pay the professional directly in cash, bank transfer, or POS. Both parties confirm payment in-app for accurate booking records.
          </p>
        </button>
      </div>

      {/* Mode 1: Online Paystack Payment Panel */}
      {selectedMode === "online_paystack" && (
        <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] space-y-3">
          {isPaid ? (
            <div className="flex items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold text-emerald-700 dark:text-emerald-300">
                  Online Paystack payment confirmed
                </p>
                <p className="text-[#64748B] dark:text-slate-400 mt-0.5">
                  {booking.online_split_applied
                    ? "Platform commission was settled via Paystack split — no additional commission applies."
                    : "Verified through EasyLife Paystack payment processing."}
                </p>
              </div>
              {booking.payment_reference && (
                <span className="font-mono text-[11px] text-slate-500">
                  {booking.payment_reference}
                </span>
              )}
            </div>
          ) : !canPay ? (
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Accept a professional quotation first to unlock online payment.
            </p>
          ) : !onlineBookingCheckoutEnabled ? (
            <div className="space-y-2.5">
              <RevenueStreamPausedBanner streamKey="booking_commission" compact />
              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                You can still book and complete this job using <strong>Pay Professional Directly</strong> (Cash, Bank Transfer, or POS).
              </p>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[#4A525C] dark:text-slate-300">
                <p className="font-semibold text-[#1F2328] dark:text-white">
                  Ready to pay {formatNaira(agreedAmountKobo)} online
                </p>
                <p className="text-[11px] text-[#64748B] dark:text-slate-400 mt-0.5">
                  You will be redirected to Paystack secure checkout and returned here automatically.
                </p>
              </div>
              <button
                type="button"
                disabled={busy || agreedAmountKobo < 10_000}
                onClick={handleInitiateOnlinePayment}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                {busy ? "Launching Paystack..." : "Pay Online via Paystack"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Mode 2: Direct Payment Dual-Confirmation Panel */}
      {selectedMode === "direct_payment" && (
        <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#15181C] border border-[#E6E0D8] dark:border-[#2E343B] space-y-4">
          {!directCommissionEnabled && (
            <RevenueStreamPausedBanner streamKey="direct_payment_commission" compact />
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B]">
              <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">
                Customer Confirmation
              </span>
              <span
                className={`font-bold mt-0.5 block ${
                  booking.customer_payment_confirmed_at
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-amber-700 dark:text-amber-300"
                }`}
              >
                {booking.customer_payment_confirmed_at
                  ? `Confirmed on ${new Date(booking.customer_payment_confirmed_at).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos" })}`
                  : "Awaiting your confirmation"}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B]">
              <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block">
                Professional Receipt Confirmation
              </span>
              <span
                className={`font-bold mt-0.5 block ${
                  booking.pro_payment_confirmed_at
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-amber-700 dark:text-amber-300"
                }`}
              >
                {booking.pro_payment_confirmed_at
                  ? `Confirmed on ${new Date(booking.pro_payment_confirmed_at).toLocaleDateString("en-NG", { timeZone: "Africa/Lagos" })}`
                  : "Awaiting professional confirmation"}
              </span>
            </div>
          </div>

          {!booking.customer_payment_confirmed_at && canPay && (
            <form onSubmit={handleConfirmDirectPayment} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Direct Payment Method
                  </label>
                  <select
                    value={directMethod}
                    onChange={(e) => setDirectMethod(e.target.value as any)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs font-semibold text-[#1F2328] dark:text-white"
                  >
                    {DIRECT_METHOD_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Amount Paid (₦)
                  </label>
                  <input
                    type="number"
                    min={100}
                    step="1"
                    required={!booking.agreed_amount_kobo}
                    disabled={Boolean(booking.agreed_amount_kobo)}
                    value={directAmountNaira}
                    onChange={(e) => setDirectAmountNaira(e.target.value)}
                    placeholder="e.g. 25000"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs font-semibold text-[#1F2328] dark:text-white disabled:opacity-75"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Payment Reference / Note (Optional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={directNotes}
                  onChange={(e) => setDirectNotes(e.target.value)}
                  placeholder="e.g. Paid via GTBank transfer or cash after inspection"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs text-[#1F2328] dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1F2328] hover:bg-black dark:bg-[#E8590C] dark:hover:bg-[#C84A06] text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                {busy ? "Recording Confirmation..." : "Confirm I Paid Professional Directly"}
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
