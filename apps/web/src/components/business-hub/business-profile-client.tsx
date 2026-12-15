"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/site/icons";
import { ReportModal } from "@/components/directories/report-modal";
import { VerifiedBadge } from "@/components/verification/verified-badge";
import type { DirectoryBusinessDetail } from "@/lib/supabase/directories";

interface BusinessProfileClientProps {
  business: DirectoryBusinessDetail;
}

export function BusinessProfileClient({ business }: BusinessProfileClientProps) {
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Real enquiry / lead submission state
  const [enqName, setEnqName] = useState("");
  const [enqEmail, setEnqEmail] = useState("");
  const [enqPhone, setEnqPhone] = useState("");
  const [enqService, setEnqService] = useState(business.services_offered?.[0] || "");
  const [enqBudgetNaira, setEnqBudgetNaira] = useState("");
  const [enqMessage, setEnqMessage] = useState("");
  const [enqSubmitting, setEnqSubmitting] = useState(false);
  const [enqResult, setEnqResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Record a genuine profile_view analytics event once per mount
  const viewLoggedRef = useRef(false);
  useEffect(() => {
    if (viewLoggedRef.current) return;
    viewLoggedRef.current = true;
    fetch("/api/business/analytics/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId: business.id,
        eventType: "profile_view",
        city: business.city,
        sourcePath: `/business-hub/${business.slug || business.id}`,
      }),
    }).catch(() => undefined);
  }, [business.id, business.city, business.slug]);

  const trackAction = (eventType: "phone_click" | "website_click" | "contact_click") => {
    fetch("/api/business/analytics/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId: business.id,
        eventType,
        city: business.city,
        sourcePath: `/business-hub/${business.slug || business.id}`,
      }),
      keepalive: true,
    }).catch(() => undefined);
  };

  const handleSubmitEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnqSubmitting(true);
    setEnqResult(null);
    try {
      const res = await fetch("/api/business/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: business.id,
          customerName: enqName.trim(),
          customerEmail: enqEmail.trim() || undefined,
          customerPhone: enqPhone.trim() || undefined,
          city: business.city,
          serviceNeeded: enqService.trim() || business.business_category || "General Business Enquiry",
          message: enqMessage.trim(),
          budgetNaira: enqBudgetNaira ? Number(enqBudgetNaira) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setEnqResult({
          ok: false,
          message: data.error || data.message || "Could not send enquiry. Please check your details.",
        });
        return;
      }
      setEnqResult({
        ok: true,
        message:
          data.message ||
          `Your enquiry (${data.referenceCode || "submitted"}) has been sent to ${business.name}.`,
      });
      setEnqName("");
      setEnqEmail("");
      setEnqPhone("");
      setEnqBudgetNaira("");
      setEnqMessage("");
    } catch {
      setEnqResult({ ok: false, message: "Network error sending enquiry. Please try again." });
    } finally {
      setEnqSubmitting(false);
    }
  };

  const isFoodCategory =
    business.business_category?.toLowerCase().includes("restaurant") ||
    business.business_category?.toLowerCase().includes("food") ||
    business.business_category?.toLowerCase().includes("baker");

  // Format operating hours
  const hours = business.operating_hours as Record<string, string> | null;
  const hoursEntries = hours && typeof hours === "object" ? Object.entries(hours) : [];

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 3000);
  };

  return (
    <div className="space-y-8">
      {/* Back Link */}
      <div>
        <Link
          href="/business-hub"
          className="text-xs font-semibold text-[#E8590C] hover:underline inline-flex items-center gap-1"
        >
          <span>&larr; Back to Business Hub &amp; Directory</span>
        </Link>
      </div>

      {/* Main Business Profile Card */}
      <div className="bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 sm:p-10 shadow-xl space-y-8">
        {/* Top Header */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-6 pb-6 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-4">
            {business.logo_url && (
              <img
                src={business.logo_url}
                alt={`${business.name} logo`}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border border-[#E6E0D8] dark:border-[#2E343B] bg-white shrink-0"
              />
            )}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] uppercase tracking-wider">
                  {business.business_category || business.industry || "Local Enterprise"}
                </span>

                <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {business.city}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">
                  {business.name}
                </h1>
                <VerifiedBadge
                  category="business"
                  active={Boolean(business.paid_verified)}
                  showLabel
                  size="md"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                <span className="flex items-center gap-1.5 font-medium">
                  <Icon name="map-pin" className="w-4 h-4 text-[#E8590C]" />
                  <span>
                    {business.address ? `${business.address}, ` : ""}
                    {business.city}, {business.state}
                  </span>
                </span>
                {business.contact_phone && (
                  <>
                    <span>•</span>
                    <span className="flex items-center gap-1 font-medium">
                      <span>📞 {business.contact_phone}</span>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Quick Contact CTAs */}
          <div className="shrink-0 flex flex-col sm:flex-row md:flex-col items-stretch sm:items-center md:items-end gap-2.5">
            {business.contact_phone && (
              <a
                href={`tel:${business.contact_phone}`}
                onClick={() => trackAction("phone_click")}
                className="px-6 py-2.5 rounded-xl font-bold text-xs bg-[#E8590C] text-white hover:bg-[#C84A06] transition-all shadow-md text-center flex items-center justify-center gap-2"
              >
                <span>📞 Call Business</span>
              </a>
            )}

            <a
              href="#business-enquiry"
              onClick={() => trackAction("contact_click")}
              className="px-6 py-2.5 rounded-xl font-bold text-xs bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 transition-all text-center flex items-center justify-center gap-2"
            >
              <span>Send Business Enquiry</span>
            </a>

            {business.website && (
              <a
                href={business.website.startsWith("http") ? business.website : `https://${business.website}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackAction("website_click")}
                className="text-[11px] font-semibold text-[#E8590C] hover:underline text-center"
              >
                Visit Official Website &rarr;
              </a>
            )}
          </div>
        </div>

        {/* Detailed Sections */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Column (2 spans) */}
          <div className="lg:col-span-2 space-y-8">
            {/* Business Description */}
            <div className="space-y-3">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                About this Enterprise
              </h2>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {business.description || "Established local business serving the community with quality services."}
              </p>
            </div>

            {/* Business Photos Gallery */}
            {Array.isArray(business.photos) && business.photos.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Business Photos
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {business.photos.map((photoUrl, idx) => (
                    <a
                      key={`${photoUrl}-${idx}`}
                      href={photoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="aspect-[4/3] rounded-2xl overflow-hidden border border-[#E6E0D8] dark:border-[#2E343B] block group"
                    >
                      <img
                        src={photoUrl}
                        alt={`${business.name} photo ${idx + 1}`}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Services & Capabilities */}
            {business.services_offered && business.services_offered.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Services &amp; Specialisations Offered
                </h2>
                <div className="flex flex-wrap gap-2">
                  {business.services_offered.map((srv, idx) => (
                    <span
                      key={idx}
                      className="px-3 py-1.5 rounded-xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 border border-[#E8590C]/30 text-xs font-semibold text-[#E8590C]"
                    >
                      ✓ {srv}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Active Promotions & Deals */}
            {business.promotions && business.promotions.length > 0 && (
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    Exclusive Deals &amp; Member Offers
                  </h2>
                  <span className="text-xs text-[#E8590C] font-semibold">
                    {business.promotions.length} Active {business.promotions.length === 1 ? "Deal" : "Deals"}
                  </span>
                </div>

                <div className="space-y-3">
                  {business.promotions.map((promo) => (
                    <div
                      key={promo.id}
                      className="p-5 rounded-2xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-900/60 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <span className="px-2 py-0.5 rounded text-[10px] font-black bg-rose-600 text-white uppercase tracking-wider">
                            {promo.discount_percentage ? `${promo.discount_percentage}% OFF` : "SPECIAL DISCOUNT"}
                          </span>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            {promo.title}
                          </h3>
                        </div>

                        {promo.discount_code && (
                          <div className="flex items-center gap-1.5">
                            <span className="px-2 py-1 font-mono text-xs font-bold bg-white dark:bg-[#1F2328] border border-amber-300 dark:border-amber-800 rounded text-slate-800 dark:text-slate-200">
                              {promo.discount_code}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyCode(promo.discount_code!)}
                              className="px-2.5 py-1 text-xs font-semibold rounded bg-amber-200 dark:bg-amber-800 text-amber-950 dark:text-amber-100 hover:bg-amber-300 transition cursor-pointer"
                            >
                              {copiedCode === promo.discount_code ? "Copied!" : "Copy"}
                            </button>
                          </div>
                        )}
                      </div>

                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {promo.description}
                      </p>

                      {promo.conditions && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          <strong>Terms:</strong> {promo.conditions}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Food Discovery Notice (if food category) */}
            {isFoodCategory && (
              <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <p className="font-bold flex items-center gap-1.5 text-sm">
                  <span>🍽️ EasyLife Food Discovery Policy</span>
                </p>
                <p className="leading-relaxed">
                  This business is listed for verified directory discovery, operating hours, and direct inquiries. In accordance with platform policy, full food delivery carts, checkout, and driver dispatch are not hosted.
                </p>
              </div>
            )}
          </div>

          {/* Sidebar Column (1 span) */}
          <div className="space-y-6">
            {/* Direct Qualified Business Enquiry Card */}
            <form
              id="business-enquiry"
              onSubmit={handleSubmitEnquiry}
              className="p-5 rounded-2xl bg-[#FAF7F3] dark:bg-[#16191D] border border-[#E6E0D8] dark:border-[#2E343B] space-y-3"
            >
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#E8590C]">
                  Direct Enquiry
                </span>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Send Business Enquiry
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Request a quote or availability directly from {business.name}.
                </p>
              </div>

              {enqResult && (
                <div
                  role={enqResult.ok ? "status" : "alert"}
                  className={`p-3 rounded-xl text-xs font-semibold border ${
                    enqResult.ok
                      ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 text-emerald-800 dark:text-emerald-200"
                      : "bg-red-50 dark:bg-red-950/50 border-red-200 text-red-800 dark:text-red-200"
                  }`}
                >
                  {enqResult.message}
                </div>
              )}

              <input
                type="text"
                required
                value={enqName}
                onChange={(e) => setEnqName(e.target.value)}
                placeholder="Your Full Name *"
                className="w-full h-10 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
                <input
                  type="tel"
                  value={enqPhone}
                  onChange={(e) => setEnqPhone(e.target.value)}
                  placeholder="Phone Number (e.g. 0803...)"
                  className="w-full h-10 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs"
                />
                <input
                  type="email"
                  value={enqEmail}
                  onChange={(e) => setEnqEmail(e.target.value)}
                  placeholder="Email Address"
                  className="w-full h-10 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs"
                />
              </div>

              <input
                type="text"
                required
                value={enqService}
                onChange={(e) => setEnqService(e.target.value)}
                placeholder="Service or Product Needed *"
                className="w-full h-10 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs"
              />

              <input
                type="number"
                min={0}
                value={enqBudgetNaira}
                onChange={(e) => setEnqBudgetNaira(e.target.value)}
                placeholder="Estimated Budget in ₦ (Optional)"
                className="w-full h-10 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs"
              />

              <textarea
                required
                rows={3}
                value={enqMessage}
                onChange={(e) => setEnqMessage(e.target.value)}
                placeholder="Briefly describe what you need, timeline, and location *"
                className="w-full p-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs"
              />

              <button
                type="submit"
                disabled={enqSubmitting}
                className="w-full min-h-[42px] rounded-xl bg-[#E8590C] hover:bg-[#C84A06] disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer"
              >
                {enqSubmitting ? "Sending Enquiry..." : "Send Enquiry to Business"}
              </button>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
                Need EasyLife Customer Support instead?{" "}
                <Link
                  href={`/contact?inquiry=business&target=${encodeURIComponent(business.name)}`}
                  className="text-[#E8590C] font-semibold hover:underline"
                >
                  Contact Support
                </Link>
              </p>
            </form>

            {/* Operating Hours Card */}
            <div className="p-5 rounded-2xl bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                <span>🕒 Operating Hours</span>
              </h3>

              {hoursEntries.length > 0 ? (
                <div className="space-y-2 text-xs">
                  {hoursEntries.map(([day, val]) => (
                    <div key={day} className="flex items-center justify-between py-1 border-b border-slate-200/60 dark:border-slate-800/80 last:border-0">
                      <span className="font-medium text-slate-600 dark:text-slate-400 capitalize">
                        {day.replace(/_/g, " ")}:
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {String(val)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                  <p><strong>Monday – Friday:</strong> 8:00 AM – 6:00 PM</p>
                  <p><strong>Saturday:</strong> 9:00 AM – 4:00 PM</p>
                  <p><strong>Sunday:</strong> Closed</p>
                </div>
              )}
            </div>

            {/* Location & Physical Address Card */}
            <div className="p-5 rounded-2xl bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                📍 Physical Location
              </h3>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {business.address || "Main Commercial Center"}
              </p>
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                {business.city}, {business.state}
              </p>
            </div>

            {/* Need a Repair Pro / Promote Your Business */}
            <div className="p-5 rounded-2xl bg-[#1F2328] border border-[#2E343B] text-white space-y-2.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#E8590C]">
                EasyLife Business Hub
              </span>
              <h4 className="text-xs font-bold leading-snug">
                Own a business or need a verified repair pro?
              </h4>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Promote your business, share seasonal deals, or book vetted technicians for your shop or office anytime.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  href="/post-a-need"
                  className="inline-block px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#E8590C] hover:bg-[#C84A06] text-white transition shadow-xs"
                >
                  Book a Repair Pro &rarr;
                </Link>
                <Link
                  href="/business"
                  className="inline-block px-3.5 py-1.5 rounded-lg text-xs font-semibold border border-white/25 hover:bg-white/10 text-white transition"
                >
                  List Your Business
                </Link>
              </div>
            </div>

            {/* Flag / Report */}
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => setReportModalOpen(true)}
                className="text-xs text-slate-400 hover:text-red-600 transition cursor-pointer"
              >
                Flag or Report this Business Listing
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Report Modal */}
      {reportModalOpen && (
        <ReportModal
          isOpen={true}
          onClose={() => setReportModalOpen(false)}
          entityType="business"
          entityId={business.id}
          entityName={business.name}
        />
      )}
    </div>
  );
}
