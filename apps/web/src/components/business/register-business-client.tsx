"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { EasyLifeLogo } from "@/components/ui/logo";
import { SelectableWithOther } from "@/components/ui/selectable-with-other";
import { createBusinessAccountAction } from "@/app/actions/business";

const BUSINESS_CATEGORIES = [
  "Restaurants & Food",
  "Bakeries & Confectionery",
  "Supermarkets & Groceries",
  "Pharmacies & Health Stores",
  "Local Shops & Retail",
  "Business & Corporate Services",
  "Repairs & Technical Services",
  "Solar & Electrical Contractors",
  "Automotive & Engineering",
  "Hospitality & Hotels",
  "General Services",
];

export function RegisterBusinessClient() {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    const formData = new FormData(e.currentTarget);

    startTransition(async () => {
      const res = await createBusinessAccountAction(formData);
      setFeedback(res);
      if (res.ok) {
        window.location.reload();
      }
    });
  }

  return (
    <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#15181C] text-[#1F2328] dark:text-[#FAF7F3] flex flex-col">
      <header className="border-b border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] shrink-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3">
            <EasyLifeLogo theme="light" size="sm" />
            <span className="text-xs font-bold uppercase tracking-wider text-[#E8590C] border-l border-[#E6E0D8] dark:border-[#2E343B] pl-3">
              Business Hub
            </span>
          </Link>
          <Link
            href="/business-hub"
            className="text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF] hover:text-[#E8590C] transition"
          >
            View Business Directory &rarr;
          </Link>
        </div>
      </header>

      <div className="max-w-2xl mx-auto py-10 px-4 sm:px-6 w-full flex-1">
        <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 sm:p-8 shadow-sm">
          <div className="text-center max-w-lg mx-auto mb-8">
            <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] mb-3">
              EasyLife Business Hub
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-[#1F2328] dark:text-white tracking-tight">
              Register Your Business Profile
            </h1>
            <p className="text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-2">
              List your business in the EasyLife directory, showcase your products and services, publish promotions and seasonal deals, and post job openings.
            </p>
          </div>

          {feedback && (
            <div
              className={`p-4 rounded-xl mb-6 text-xs font-semibold ${
                feedback.ok
                  ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                  : "bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800"
              }`}
            >
              {feedback.message}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Business Name *
                </label>
                <input
                  type="text"
                  name="name"
                  required
                  placeholder="e.g. Suncrest Electrical & Solar Supplies"
                  className="h-11 w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Business Category *
                </label>
                <SelectableWithOther
                  name="businessCategory"
                  options={BUSINESS_CATEGORIES}
                  defaultValue={BUSINESS_CATEGORIES[0]}
                  otherLabel="Other (Enter your category)"
                  customPlaceholder="Enter your business category..."
                  required
                  className="h-11 w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                What Does Your Business Do? *
              </label>
              <textarea
                name="description"
                rows={3}
                required
                placeholder="Tell customers about your business, specialties, and what makes you stand out..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Products &amp; Services Offered (comma-separated)
              </label>
              <input
                type="text"
                name="servicesOffered"
                placeholder="e.g. Solar Panels, Inverter Batteries, Electrical Fittings, Bulk Supply"
                className="h-11 w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Business Email *
                </label>
                <input
                  type="email"
                  name="contactEmail"
                  required
                  placeholder="hello@yourbusiness.ng"
                  className="h-11 w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Contact Phone Number
                </label>
                <input
                  type="tel"
                  name="contactPhone"
                  placeholder="+234 803 000 0000"
                  className="h-11 w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Website (Optional)
                </label>
                <input
                  type="text"
                  name="website"
                  placeholder="https://yourbusiness.ng"
                  className="h-11 w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  CAC Registration Number (Optional)
                </label>
                <input
                  type="text"
                  name="registrationNumber"
                  placeholder="RC-1928374"
                  className="h-11 w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-[#E6E0D8] dark:border-[#2E343B]">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                Business Location
              </h3>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Street Address
                </label>
                <input
                  type="text"
                  name="address"
                  placeholder="e.g. Plot 12 Stadium Road, GRA Phase 4"
                  className="h-11 w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4 mt-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    City *
                  </label>
                  <input
                    type="text"
                    name="city"
                    defaultValue="Port Harcourt"
                    required
                    className="h-11 w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    State *
                  </label>
                  <input
                    type="text"
                    name="state"
                    defaultValue="Rivers State"
                    required
                    className="h-11 w-full px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#15181C] text-sm focus:outline-none focus:ring-2 focus:ring-[#E8590C]/25 focus:border-[#E8590C]"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isPending}
              className="w-full mt-4 py-3.5 px-4 rounded-xl text-sm font-bold text-white bg-[#E8590C] hover:bg-[#C84A06] shadow-md transition disabled:opacity-50 cursor-pointer"
            >
              {isPending ? "Creating Business Profile..." : "Create Business Profile & List on Directory"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
