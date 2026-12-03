"use client";

import React, { useState } from "react";
import { adminUpdateCommissionSettingAction } from "@/app/actions/admin";
import { SelectableWithOther } from "@/components/ui/selectable-with-other";

interface CommissionItem {
  id: string;
  category_id: string | null;
  city: string | null;
  commission_bps: number;
  flat_fee_kobo: number;
  is_active: boolean;
  created_at: string;
}

interface CommissionConfigClientProps {
  initialSettings: CommissionItem[];
}

export function CommissionConfigClient({
  initialSettings,
}: CommissionConfigClientProps) {
  const [settings, setSettings] = useState<CommissionItem[]>(initialSettings);
  const [showModal, setShowModal] = useState(false);
  const [cityInput, setCityInput] = useState("");
  const [percentInput, setPercentInput] = useState("10");
  const [flatFeeInput, setFlatFeeInput] = useState("0");
  const [isActiveInput, setIsActiveInput] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    setSuccess(null);

    const fd = new FormData();
    if (cityInput) fd.append("city", cityInput);
    fd.append("commissionPercentage", percentInput);
    fd.append("flatFeeNaira", flatFeeInput);
    fd.append("isActive", isActiveInput ? "true" : "false");

    const res = await adminUpdateCommissionSettingAction(fd);
    setIsSubmitting(false);

    if (!res.ok) {
      setError(res.message);
      return;
    }

    setSuccess(res.message);
    const newBps = Math.round(parseFloat(percentInput) * 100);
    const newFlat = Math.round(parseFloat(flatFeeInput) * 100);

    setSettings((prev) => [
      {
        id: String(Date.now()),
        category_id: null,
        city: cityInput || null,
        commission_bps: newBps,
        flat_fee_kobo: newFlat,
        is_active: isActiveInput,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);

    setTimeout(() => {
      setShowModal(false);
      setCityInput("");
      setPercentInput("10");
      setFlatFeeInput("0");
      setSuccess(null);
    }, 1200);
  };

  const formatNaira = (kobo: number) => {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
      maximumFractionDigits: 0,
    }).format(Math.round((kobo || 0) / 100));
  };

  return (
    <div className="space-y-6">
      {/* Top Banner and Configure Button */}
      <div className="bg-white dark:bg-[#1F2328] rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-[#2E343B]/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
            Marketplace Take Rates &amp; Transaction Fees
          </div>
          <div className="text-2xs text-slate-500 dark:text-slate-400 mt-0.5">
            Default platform commission baseline: <strong>10.0%</strong> (1,000 bps)
          </div>
        </div>

        <button
          onClick={() => {
            setError(null);
            setSuccess(null);
            setShowModal(true);
          }}
          className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-md transition flex items-center gap-1.5 self-start sm:self-auto"
        >
          <span>➕</span>
          <span>Add Commission Override</span>
        </button>
      </div>

      {/* Commission Rates Table */}
      <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-slate-200 dark:border-[#2E343B]/80 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
            Active Commission Configuration Rules ({settings.length})
          </div>
          <span className="text-2xs text-slate-400">
            Protected by trigger audit logging
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#1F2328]/80 border-b border-slate-200 dark:border-[#2E343B] text-2xs font-extrabold uppercase text-slate-500 dark:text-slate-400 tracking-wider">
              <tr>
                <th className="py-3.5 px-4">Regional Scope</th>
                <th className="py-3.5 px-4">Commission Rate (%)</th>
                <th className="py-3.5 px-4">Basis Points (bps)</th>
                <th className="py-3.5 px-4">Flat Callout / Booking Fee</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Configured</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {settings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    No commission rules configured yet. Configure default commission policies in Platform Settings or add a regional rule above.
                  </td>
                </tr>
              ) : (
                settings.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#1F2328]/60 transition">
                    <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                      {s.city || "All Pilot Cities (Global)"}
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-teal-700 dark:text-teal-400 text-sm">
                      {(s.commission_bps / 100).toFixed(1)}%
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                      {s.commission_bps} bps
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-800 dark:text-slate-100">
                      {s.flat_fee_kobo > 0 ? formatNaira(s.flat_fee_kobo) : "None (₦0)"}
                    </td>
                    <td className="py-3.5 px-4">
                      {s.is_active ? (
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-2xs font-bold bg-emerald-100 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          Active
                        </span>
                      ) : (
                        <span className="inline-block px-2.5 py-0.5 rounded-full text-2xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          Inactive
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-slate-400 font-mono text-2xs">
                      {new Date(s.created_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Configure Commission Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleSubmit}
            className="bg-white dark:bg-[#1F2328] rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200 dark:border-[#2E343B]"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                Configure Commission Tier Override
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <div>
              <label className="block text-2xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                Regional City Jurisdiction
              </label>
              <SelectableWithOther
                options={[
                  { value: "Port Harcourt", label: "Port Harcourt, Rivers State" },
                  { value: "Lagos", label: "Lagos State" },
                  { value: "Abuja", label: "Abuja, FCT" },
                ]}
                value={cityInput}
                onChange={setCityInput}
                emptyOptionLabel="All Cities (National Default)"
                otherLabel="Other (Enter city)"
                customPlaceholder="Enter custom city name..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2E343B] text-xs focus:ring-2 focus:ring-[#E8590C]/30 focus:border-[#E8590C] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-2xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                  Commission (%) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="50"
                  required
                  value={percentInput}
                  onChange={(e) => setPercentInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2E343B] text-xs font-mono focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-2xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                  Flat Fee (₦)
                </label>
                <input
                  type="number"
                  step="50"
                  min="0"
                  value={flatFeeInput}
                  onChange={(e) => setFlatFeeInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2E343B] text-xs font-mono focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="is_active_check"
                checked={isActiveInput}
                onChange={(e) => setIsActiveInput(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-teal-600 focus:ring-teal-500"
              />
              <label htmlFor="is_active_check" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Rule is active immediately
              </label>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">
                {error}
              </div>
            )}
            {success && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                {success}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-md transition disabled:opacity-50"
              >
                {isSubmitting ? "Saving..." : "Save Commission Tier"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
