"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";

export interface SponsoredCampaignItem {
  id: string;
  reference_code: string;
  business_id: string | null;
  placement_type: string;
  title: string;
  creative_summary: string | null;
  city: string | null;
  businesses?: {
    id: string;
    name: string;
    slug: string;
    city: string | null;
    business_category: string | null;
    logo_url: string | null;
  } | null;
}

export function SponsoredBusinessStrip({
  campaigns,
}: {
  campaigns: SponsoredCampaignItem[];
}) {
  const loggedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    for (const c of campaigns) {
      if (!c.business_id || loggedRef.current.has(c.id)) continue;
      loggedRef.current.add(c.id);
      fetch("/api/business/analytics/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId: c.business_id,
          campaignId: c.id,
          eventType: "ad_impression",
          city: c.city || c.businesses?.city || undefined,
          sourcePath: "/business-hub",
        }),
      }).catch(() => undefined);
    }
  }, [campaigns]);

  if (!campaigns || campaigns.length === 0) return null;

  const logClick = (c: SponsoredCampaignItem) => {
    if (!c.business_id) return;
    fetch("/api/business/analytics/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        businessId: c.business_id,
        campaignId: c.id,
        eventType: "ad_click",
        city: c.city || c.businesses?.city || undefined,
        sourcePath: "/business-hub",
      }),
      keepalive: true,
    }).catch(() => undefined);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-[10px] font-bold text-[#E8590C] uppercase tracking-wider">
            Featured Partners
          </span>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            Sponsored Businesses
          </h2>
        </div>
        <Link
          href="/business?tab=payments"
          className="text-xs font-bold text-[#E8590C] hover:underline"
        >
          Promote Your Business →
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {campaigns.map((c) => {
          const biz = c.businesses;
          const href = biz?.slug ? `/business-hub/${biz.slug}` : "/business-hub";
          return (
            <Link
              key={c.id}
              href={href}
              onClick={() => logClick(c)}
              className="bg-white dark:bg-[#1F2328] rounded-2xl border-2 border-[#E8590C]/30 hover:border-[#E8590C] p-5 shadow-sm transition flex flex-col justify-between space-y-3"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 uppercase tracking-wider">
                    Sponsored
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    📍 {c.city || biz?.city || "Nigeria"}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  {biz?.logo_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={biz.logo_url}
                      alt={biz.name}
                      className="w-10 h-10 rounded-xl object-cover border border-[#E6E0D8] dark:border-[#2E343B] shrink-0"
                    />
                  ) : null}
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {c.title}
                    </h3>
                    {biz?.name && (
                      <p className="text-[11px] font-semibold text-[#E8590C] truncate">
                        {biz.name}
                      </p>
                    )}
                  </div>
                </div>
                {c.creative_summary && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                    {c.creative_summary}
                  </p>
                )}
              </div>
              <span className="text-xs font-bold text-[#E8590C]">
                View Business Listing →
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
