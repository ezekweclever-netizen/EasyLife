"use client";

import React, { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  CatalogueCategoryNode,
  ProfessionalDiscoverySort,
} from "@easylife/shared-types";
import type { OperatingNeighbourhood, MatchedProfessionalItem } from "@/lib/supabase/matching";
import { SelectableWithOther } from "@/components/ui/selectable-with-other";
import { VerifiedBadge } from "@/components/verification/verified-badge";
import { Icon } from "@/components/site/icons";
import { resolveCatalogueIcon } from "@/lib/catalogue-display";
import {
  PROVIDER_TYPE_OPTIONS,
  getProviderTypeLabel,
} from "@/lib/provider-types";

export interface DiscoveryUnavailableNotice {
  kind: "service" | "category" | "subcategory";
  name: string;
  reason: string;
  alternatives: Array<{
    label: string;
    href: string;
  }>;
}

interface ServiceDiscoveryClientProps {
  catalogueTree: CatalogueCategoryNode[];
  neighbourhoods: OperatingNeighbourhood[];
  initialResults: MatchedProfessionalItem[];
  totalCount?: number;
  currentPage?: number;
  pageSize?: number;
  defaultCity?: string;
  defaultCategorySlug?: string;
  defaultSubcategorySlug?: string;
  defaultServiceSlug?: string;
  defaultKeyword?: string;
  defaultArea?: string;
  defaultDistance?: string;
  defaultDate?: string;
  defaultTime?: string;
  defaultRating?: string;
  defaultVerified?: boolean;
  defaultAvailable?: boolean;
  defaultProviderType?: string;
  defaultSort?: ProfessionalDiscoverySort;
  unavailableNotice?: DiscoveryUnavailableNotice | null;
  activeServiceBookingHref?: string;
}

export function ServiceDiscoveryClient({
  catalogueTree,
  neighbourhoods,
  initialResults,
  totalCount,
  currentPage = 1,
  pageSize = 9,
  defaultCity = "All Cities",
  defaultCategorySlug = "",
  defaultSubcategorySlug = "",
  defaultServiceSlug = "",
  defaultKeyword = "",
  defaultArea = "",
  defaultDistance = "all",
  defaultDate = "",
  defaultTime = "",
  defaultRating = "0",
  defaultVerified = false,
  defaultAvailable = false,
  defaultProviderType = "",
  defaultSort = "relevance",
  unavailableNotice = null,
  activeServiceBookingHref,
}: ServiceDiscoveryClientProps) {
  const router = useRouter();
  const [results, setResults] = useState<MatchedProfessionalItem[]>(initialResults);
  const [isPending, startTransition] = useTransition();

  // Search filter states
  const [keyword, setKeyword] = useState(defaultKeyword);
  const [categorySlug, setCategorySlug] = useState(defaultCategorySlug);
  const [subcategorySlug, setSubcategorySlug] = useState(defaultSubcategorySlug);
  const [serviceSlug, setServiceSlug] = useState(defaultServiceSlug);
  const [city, setCity] = useState(defaultCity);
  const [selectedNeighbourhood, setSelectedNeighbourhood] = useState(defaultArea);
  const [maxDistanceKm, setMaxDistanceKm] = useState<string>(defaultDistance);
  const [targetDate, setTargetDate] = useState(defaultDate);
  const [targetTime, setTargetTime] = useState(defaultTime);
  const [minRating, setMinRating] = useState<string>(defaultRating);
  const [verifiedOnly, setVerifiedOnly] = useState(defaultVerified);
  const [availableOnly, setAvailableOnly] = useState(defaultAvailable);
  const [providerType, setProviderType] = useState(defaultProviderType);
  const [sortBy, setSortBy] = useState<ProfessionalDiscoverySort>(defaultSort);
  const [subFilterQuery, setSubFilterQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const activeFilterCount = [
    Boolean(categorySlug),
    Boolean(subcategorySlug),
    Boolean(serviceSlug),
    Boolean(selectedNeighbourhood),
    maxDistanceKm !== "all",
    minRating !== "0",
    Boolean(targetDate),
    verifiedOnly,
    availableOnly,
    Boolean(providerType),
    sortBy !== "relevance",
  ].filter(Boolean).length;

  // Sync client state when server-side search results or URL-driven defaults update
  useEffect(() => {
    setResults(initialResults);
  }, [initialResults]);

  useEffect(() => {
    setCity(defaultCity);
  }, [defaultCity]);

  useEffect(() => {
    setCategorySlug(defaultCategorySlug);
  }, [defaultCategorySlug]);

  useEffect(() => {
    setSubcategorySlug(defaultSubcategorySlug);
  }, [defaultSubcategorySlug]);

  useEffect(() => {
    setServiceSlug(defaultServiceSlug);
  }, [defaultServiceSlug]);

  useEffect(() => {
    setKeyword(defaultKeyword);
  }, [defaultKeyword]);

  useEffect(() => {
    setSelectedNeighbourhood(defaultArea);
  }, [defaultArea]);

  useEffect(() => {
    setMaxDistanceKm(defaultDistance);
  }, [defaultDistance]);

  useEffect(() => {
    setTargetDate(defaultDate);
  }, [defaultDate]);

  useEffect(() => {
    setTargetTime(defaultTime);
  }, [defaultTime]);

  useEffect(() => {
    setMinRating(defaultRating);
  }, [defaultRating]);

  useEffect(() => {
    setVerifiedOnly(defaultVerified);
  }, [defaultVerified]);

  useEffect(() => {
    setAvailableOnly(defaultAvailable);
  }, [defaultAvailable]);

  useEffect(() => {
    setProviderType(defaultProviderType);
  }, [defaultProviderType]);

  useEffect(() => {
    setSortBy(defaultSort);
  }, [defaultSort]);

  const selectedCategoryNode = useMemo(
    () => catalogueTree.find((c) => c.slug === categorySlug) || null,
    [catalogueTree, categorySlug]
  );

  const availableSubcategories = useMemo(
    () => selectedCategoryNode?.subcategories || [],
    [selectedCategoryNode]
  );

  const selectedSubcategoryNode = useMemo(
    () => availableSubcategories.find((s) => s.slug === subcategorySlug) || null,
    [availableSubcategories, subcategorySlug]
  );

  const filteredSubcategoryPills = useMemo(() => {
    const q = subFilterQuery.trim().toLowerCase();
    if (!q) return availableSubcategories;
    return availableSubcategories.filter((s) => {
      const hay = [
        s.name,
        s.description || "",
        ...(Array.isArray(s.keywords) ? s.keywords : []),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [availableSubcategories, subFilterQuery]);

  const activePostNeedHref = useMemo(() => {
    const sp = new URLSearchParams();
    if (selectedCategoryNode) sp.set("category", selectedCategoryNode.id);
    if (selectedSubcategoryNode) sp.set("subcategory", selectedSubcategoryNode.id);
    if (city && city !== "All Cities") sp.set("city", city);
    const qs = sp.toString();
    return qs ? `/post-a-need?${qs}` : "/post-a-need";
  }, [selectedCategoryNode, selectedSubcategoryNode, city]);

  const availableServices = useMemo(() => {
    if (selectedSubcategoryNode) {
      return selectedSubcategoryNode.services || [];
    }
    if (selectedCategoryNode) {
      return [
        ...(selectedCategoryNode.direct_services || []),
        ...selectedCategoryNode.subcategories.flatMap((s) => s.services || []),
      ];
    }
    return catalogueTree.flatMap((c) => [
      ...(c.direct_services || []),
      ...c.subcategories.flatMap((s) => s.services || []),
    ]);
  }, [catalogueTree, selectedCategoryNode, selectedSubcategoryNode]);

  // Filter neighbourhoods matching current selected city
  const cityNeighbourhoods = neighbourhoods.filter(
    (n) => city === "All Cities" || n.city.toLowerCase() === city.toLowerCase()
  );

  const formatNaira = (kobo: number) => {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
      maximumFractionDigits: 0,
    }).format(kobo / 100);
  };

  const buildQueryParams = (overrides?: {
    city?: string;
    neighbourhood?: string;
    categorySlug?: string;
    subcategorySlug?: string;
    serviceSlug?: string;
    keyword?: string;
    sortBy?: ProfessionalDiscoverySort;
    providerType?: string;
    page?: number;
  }) => {
    const activeCity = overrides?.city ?? city;
    const activeArea = overrides?.neighbourhood ?? selectedNeighbourhood;
    const activeCat = overrides?.categorySlug ?? categorySlug;
    const activeSub = overrides?.subcategorySlug ?? subcategorySlug;
    const activeSrv = overrides?.serviceSlug ?? serviceSlug;
    const activeKeyword = overrides?.keyword ?? keyword;
    const activeSort = overrides?.sortBy ?? sortBy;
    const activeType = overrides?.providerType ?? providerType;
    const activePage = overrides?.page ?? 1;

    const queryParams = new URLSearchParams();
    if (activeKeyword.trim()) queryParams.set("q", activeKeyword.trim());
    if (activeCat) queryParams.set("cat", activeCat);
    if (activeSub) queryParams.set("sub", activeSub);
    if (activeSrv) queryParams.set("service", activeSrv);
    if (activeCity && activeCity !== "All Cities") queryParams.set("city", activeCity);
    if (activeArea) queryParams.set("area", activeArea);
    if (maxDistanceKm && maxDistanceKm !== "all") queryParams.set("distance", maxDistanceKm);
    if (targetDate) queryParams.set("date", targetDate);
    if (targetTime) queryParams.set("time", targetTime);
    if (minRating !== "0") queryParams.set("rating", minRating);
    if (verifiedOnly) queryParams.set("verified", "true");
    if (availableOnly) queryParams.set("available", "true");
    if (activeType) queryParams.set("type", activeType);
    if (activeSort && activeSort !== "relevance") queryParams.set("sort", activeSort);
    if (activePage > 1) queryParams.set("page", String(activePage));
    return queryParams;
  };

  const applyFilters = (overrides?: {
    city?: string;
    neighbourhood?: string;
    categorySlug?: string;
    subcategorySlug?: string;
    serviceSlug?: string;
    keyword?: string;
    sortBy?: ProfessionalDiscoverySort;
    providerType?: string;
    page?: number;
  }) => {
    const qs = buildQueryParams({ ...overrides, page: overrides?.page ?? 1 }).toString();
    startTransition(() => {
      router.push(qs ? `/services?${qs}` : "/services", { scroll: false });
    });
  };

  const buildPageHref = (targetPage: number) => {
    const qs = buildQueryParams({ page: targetPage }).toString();
    return qs ? `/services?${qs}` : "/services";
  };

  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    applyFilters();
  };

  const handleReset = () => {
    setKeyword("");
    setCategorySlug("");
    setSubcategorySlug("");
    setSubFilterQuery("");
    setServiceSlug("");
    setCity("All Cities");
    setSelectedNeighbourhood("");
    setMaxDistanceKm("all");
    setTargetDate("");
    setTargetTime("");
    setMinRating("0");
    setVerifiedOnly(false);
    setAvailableOnly(false);
    setProviderType("");
    setSortBy("relevance");
    startTransition(() => {
      router.push("/services", { scroll: false });
    });
  };

  const resolvedTotalCount =
    typeof totalCount === "number" ? totalCount : results.length;
  const totalPages = Math.max(1, Math.ceil(resolvedTotalCount / pageSize));
  const clampedPage = Math.min(currentPage, totalPages);
  const showingFrom =
    resolvedTotalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const showingTo = Math.min(resolvedTotalCount, (currentPage - 1) * pageSize + results.length);
  const pageNumbers: number[] = [];
  for (
    let p = Math.max(1, clampedPage - 2);
    p <= Math.min(totalPages, clampedPage + 2);
    p += 1
  ) {
    pageNumbers.push(p);
  }

  return (
    <div className="space-y-7">
      {/* 12-Sector Interactive Category Browser */}
      {catalogueTree.length > 0 && (
        <section
          aria-label="Browse service categories"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-[#1F2328] dark:text-[#FAF7F3]">
                Browse by Service Sector ({catalogueTree.length})
              </h2>
              <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF]">
                Select any sector to explore subcategories, find verified professionals, or post a need.
              </p>
            </div>
            {categorySlug && (
              <button
                type="button"
                onClick={() => {
                  setCategorySlug("");
                  setSubcategorySlug("");
                  setSubFilterQuery("");
                  setServiceSlug("");
                  applyFilters({ categorySlug: "", subcategorySlug: "", serviceSlug: "" });
                }}
                className="text-xs font-bold text-[#E8590C] hover:underline cursor-pointer"
              >
                Show All Sectors
              </button>
            )}
          </div>

          <div className="flex sm:grid sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3 overflow-x-auto sm:overflow-visible pb-1 sm:pb-0 -mx-1 px-1 sm:mx-0 sm:px-0">
            {catalogueTree.map((cat) => {
              const isSelected = categorySlug === cat.slug;
              const subCount = (cat.subcategories || []).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    const nextCat = isSelected ? "" : cat.slug;
                    setCategorySlug(nextCat);
                    setSubcategorySlug("");
                    setSubFilterQuery("");
                    setServiceSlug("");
                    applyFilters({
                      categorySlug: nextCat,
                      subcategorySlug: "",
                      serviceSlug: "",
                    });
                  }}
                  className={`group text-left p-2.5 sm:p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-2 shrink-0 sm:shrink min-w-[165px] sm:min-w-0 ${
                    isSelected
                      ? "bg-[#FCEBDD]/70 dark:bg-[#2E2018] border-[#E8590C] ring-2 ring-[#E8590C]/25 shadow-xs"
                      : "bg-white dark:bg-[#1F2328] border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C]"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                        isSelected
                          ? "bg-[#E8590C] text-white"
                          : "bg-[#FCEBDD] dark:bg-[#2E343B] text-[#E8590C]"
                      }`}
                    >
                      <Icon
                        name={resolveCatalogueIcon(cat.icon_name, cat.slug)}
                        className="h-4 w-4"
                      />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs sm:text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] leading-snug line-clamp-2 group-hover:text-[#E8590C] transition-colors">
                        {cat.name}
                      </span>
                      <span className="block text-[11px] text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
                        {subCount} {subCount === 1 ? "subcategory" : "subcategories"}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Sector Subcategories Drawer */}
          {selectedCategoryNode && (
            <div className="rounded-2xl bg-white dark:bg-[#1F2328] border border-[#E8590C]/40 p-4 sm:p-5 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#FCEBDD] text-[#E8590C]">
                      <Icon
                        name={resolveCatalogueIcon(
                          selectedCategoryNode.icon_name,
                          selectedCategoryNode.slug
                        )}
                        className="h-4 w-4"
                      />
                    </span>
                    <h3 className="text-sm sm:text-base font-extrabold text-[#1F2328] dark:text-[#FAF7F3]">
                      {selectedCategoryNode.name}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full bg-[#FAF7F3] dark:bg-slate-800 border border-[#E6E0D8] dark:border-[#2E343B] text-[10px] font-bold text-[#4A525C] dark:text-slate-300">
                      {availableSubcategories.length} subcategories
                    </span>
                  </div>
                  {selectedCategoryNode.description && (
                    <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] mt-1">
                      {selectedCategoryNode.description}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {availableSubcategories.length > 8 && (
                    <input
                      type="search"
                      value={subFilterQuery}
                      onChange={(e) => setSubFilterQuery(e.target.value)}
                      placeholder={`Filter ${selectedCategoryNode.name.split(" ")[0]} subcategories...`}
                      className="h-9 px-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-xs text-[#1F2328] dark:text-white w-full sm:w-56"
                    />
                  )}
                  <Link
                    href={activePostNeedHref}
                    className="inline-flex items-center justify-center min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold transition shadow-xs"
                  >
                    Post a Need in{" "}
                    {selectedSubcategoryNode
                      ? selectedSubcategoryNode.name
                      : selectedCategoryNode.name.split("&")[0]?.trim()}{" "}
                    →
                  </Link>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSubcategorySlug("");
                    setServiceSlug("");
                    applyFilters({ subcategorySlug: "", serviceSlug: "" });
                  }}
                  className={`min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    !subcategorySlug
                      ? "bg-[#1F2328] dark:bg-[#E8590C] text-white border-[#1F2328] dark:border-[#E8590C]"
                      : "bg-[#FAF7F3] dark:bg-[#15181C] text-[#4A525C] dark:text-slate-300 border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C]"
                  }`}
                >
                  All in {selectedCategoryNode.name}
                </button>
                {filteredSubcategoryPills.map((sub) => {
                  const isSubActive = subcategorySlug === sub.slug;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        const nextSub = isSubActive ? "" : sub.slug;
                        setSubcategorySlug(nextSub);
                        setServiceSlug("");
                        applyFilters({ subcategorySlug: nextSub, serviceSlug: "" });
                      }}
                      className={`min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        isSubActive
                          ? "bg-[#E8590C] text-white border-[#E8590C] shadow-xs"
                          : "bg-white dark:bg-[#15181C] text-[#1F2328] dark:text-slate-200 border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C] hover:text-[#E8590C]"
                      }`}
                    >
                      {sub.name}
                    </button>
                  );
                })}
                {filteredSubcategoryPills.length === 0 && (
                  <span className="text-xs text-slate-400 py-1">
                    No subcategories match &ldquo;{subFilterQuery}&rdquo;.
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Search & Filter Header Form */}
      <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-4 sm:p-6 shadow-xs space-y-3.5">
        {/* Keyword Search Input — Prominent & Touch-Friendly */}
        <div className="relative flex items-center">
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSearch();
            }}
            placeholder="What service do you need? (e.g. Plumber, Solar, AC, Makeup)..."
            className="w-full h-12 pl-10 pr-24 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3]/50 dark:bg-[#15181C] text-sm sm:text-base text-[#1F2328] dark:text-[#FAF7F3] placeholder-[#4A525C]/65 focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
          />
          <span className="absolute left-3.5 text-slate-400 text-base pointer-events-none">🔍</span>
          <button
            type="button"
            onClick={() => handleSearch()}
            className="absolute right-1.5 min-h-[38px] px-4 rounded-lg bg-[#E8590C] text-white text-xs sm:text-sm font-bold hover:bg-[#C84A06] transition shadow-xs cursor-pointer"
          >
            {isPending ? "..." : "Search"}
          </button>
        </div>

        {/* City Quick Pills + Filters Toggle + Post a Need Shortcut */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {["All Cities", "Port Harcourt", "Lagos", "Abuja"].map((hub) => {
              const selected = city === hub;
              return (
                <button
                  key={hub}
                  type="button"
                  onClick={() => {
                    setCity(hub);
                    setSelectedNeighbourhood("");
                    applyFilters({ city: hub, neighbourhood: "" });
                  }}
                  className={`min-h-[36px] px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                    selected
                      ? "bg-[#E8590C] text-white shadow-xs"
                      : "bg-[#FAF7F3] dark:bg-[#15181C] text-[#4A525C] dark:text-[#C3C8CF] border border-[#E6E0D8] dark:border-[#2E343B] hover:border-[#E8590C]"
                  }`}
                >
                  {hub === "All Cities" ? "All Cities" : hub}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowFilters((prev) => !prev)}
              aria-expanded={showFilters}
              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                showFilters || activeFilterCount > 0
                  ? "border-[#E8590C] bg-[#FCEBDD]/60 dark:bg-[#E8590C]/20 text-[#E8590C]"
                  : "border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-[#1F2328] dark:text-slate-200"
              }`}
            >
              <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}</span>
              <span aria-hidden="true">{showFilters ? "▲" : "▼"}</span>
            </button>

            <Link
              href={activePostNeedHref}
              className="min-h-[36px] inline-flex items-center px-3 py-1.5 rounded-xl bg-[#1F2328] dark:bg-white text-white dark:text-[#1F2328] text-xs font-bold hover:opacity-90 transition whitespace-nowrap"
            >
              Post a Need →
            </Link>
          </div>
        </div>

        {/* 3-Tier Catalogue + Location/Radius/Rating/Availability Filters (collapsible on mobile/desktop) */}
        {showFilters && (
        <div className="space-y-4 pt-3 border-t border-[#E6E0D8]/70 dark:border-[#2E343B]">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* 1. Main Category */}
          <div>
            <label
              htmlFor="discovery-cat"
              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1"
            >
              Major Category
            </label>
            <select
              id="discovery-cat"
              name="cat"
              value={categorySlug}
              onChange={(e) => {
                const nextCat = e.target.value;
                setCategorySlug(nextCat);
                setSubcategorySlug("");
                setServiceSlug("");
                applyFilters({
                  categorySlug: nextCat,
                  subcategorySlug: "",
                  serviceSlug: "",
                });
              }}
              className="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-white"
            >
              <option value="">All Major Categories</option>
              {catalogueTree.map((c) => (
                <option key={c.id} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Subcategory */}
          <div>
            <label
              htmlFor="discovery-sub"
              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1"
            >
              Subcategory
            </label>
            <select
              id="discovery-sub"
              name="sub"
              value={subcategorySlug}
              disabled={!categorySlug || availableSubcategories.length === 0}
              onChange={(e) => {
                const nextSub = e.target.value;
                setSubcategorySlug(nextSub);
                setServiceSlug("");
                applyFilters({
                  subcategorySlug: nextSub,
                  serviceSlug: "",
                });
              }}
              className="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-white disabled:opacity-55"
            >
              <option value="">
                {categorySlug
                  ? `All Subcategories (${availableSubcategories.length})`
                  : "Select a Category first"}
              </option>
              {availableSubcategories.map((sub) => (
                <option key={sub.id} value={sub.slug}>
                  {sub.name}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Individual Service */}
          <div>
            <label
              htmlFor="discovery-service"
              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1"
            >
              Specific Service
            </label>
            <select
              id="discovery-service"
              name="service"
              value={serviceSlug}
              onChange={(e) => {
                const nextSrv = e.target.value;
                setServiceSlug(nextSrv);
                applyFilters({ serviceSlug: nextSrv });
              }}
              className="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-white"
            >
              <option value="">
                All Services ({availableServices.length})
              </option>
              {availableServices.map((srv) => (
                <option key={srv.id} value={srv.slug}>
                  {srv.name}
                </option>
              ))}
            </select>
          </div>

          {/* 4. Location (City) */}
          <div>
            <label
              htmlFor="discovery-city"
              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1"
            >
              Operating City
            </label>
            <SelectableWithOther
              id="discovery-city"
              name="city"
              value={city}
              onChange={(nextCity) => {
                setCity(nextCity);
                setSelectedNeighbourhood("");
                if (nextCity === "All Cities" || nextCity === "Port Harcourt" || nextCity === "Lagos" || nextCity === "Abuja") {
                  applyFilters({ city: nextCity, neighbourhood: "" });
                }
              }}
              options={[
                { value: "All Cities", label: "All Cities (PH, Lagos, Abuja)" },
                { value: "Port Harcourt", label: "Port Harcourt" },
                { value: "Lagos", label: "Lagos" },
                { value: "Abuja", label: "Abuja" },
              ]}
              otherLabel="Other city (Enter your own)"
              customPlaceholder="Type any city and click Search"
              className="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-white"
              inputClassName="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-slate-900 dark:text-white"
            />
          </div>

          {/* 5. Neighbourhood / LGA */}
          <div>
            <label
              htmlFor="discovery-area"
              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1"
            >
              Neighbourhood / LGA
            </label>
            <SelectableWithOther
              id="discovery-area"
              value={selectedNeighbourhood}
              onChange={(val) => setSelectedNeighbourhood(val)}
              emptyOptionLabel="All Neighbourhoods"
              options={cityNeighbourhoods.map((n) => ({
                value: n.slug,
                label: `${n.name} (${n.lga})`,
              }))}
              otherLabel="Other neighbourhood (Enter your own)"
              customPlaceholder="Type neighbourhood or LGA"
              className="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-white"
              inputClassName="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-slate-900 dark:text-white"
            />
          </div>

          {/* 6. Distance / Radius Filter (PostGIS Proximity) */}
          <div>
            <label
              htmlFor="discovery-distance"
              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1"
            >
              Geographic Radius
            </label>
            <select
              id="discovery-distance"
              name="distance"
              value={maxDistanceKm}
              onChange={(e) => setMaxDistanceKm(e.target.value)}
              className="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-white"
            >
              <option value="5">Within 5 km</option>
              <option value="10">Within 10 km</option>
              <option value="15">Within 15 km</option>
              <option value="25">Within 25 km</option>
              <option value="50">Within 50 km</option>
              <option value="all">Entire Region</option>
            </select>
          </div>

          {/* 7. Rating Filter */}
          <div>
            <label
              htmlFor="discovery-rating"
              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1"
            >
              Min. Customer Rating
            </label>
            <select
              id="discovery-rating"
              name="rating"
              value={minRating}
              onChange={(e) => setMinRating(e.target.value)}
              className="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-white"
            >
              <option value="0">Any Rating</option>
              <option value="4.0">★ 4.0 &amp; above</option>
              <option value="4.5">★ 4.5 &amp; above</option>
              <option value="4.8">★ 4.8 &amp; above</option>
            </select>
          </div>

          {/* 8. Availability & Date */}
          <div>
            <label
              htmlFor="discovery-date"
              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-1"
            >
              Target Appointment
            </label>
            <input
              id="discovery-date"
              type="date"
              name="availability"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="w-full h-9 px-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* Sort By + Provider Type + Checkbox Toggles & Actions */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="discovery-sort"
                className="font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider text-[11px]"
              >
                Sort:
              </label>
              <select
                id="discovery-sort"
                name="sort"
                value={sortBy}
                onChange={(e) => {
                  const nextSort = e.target.value as ProfessionalDiscoverySort;
                  setSortBy(nextSort);
                  applyFilters({ sortBy: nextSort });
                }}
                className="h-8 px-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-white"
              >
                <option value="relevance">Best Match</option>
                <option value="rating">Highest Rated</option>
                <option value="distance">Nearest Distance</option>
                <option value="experience">Most Experienced</option>
                <option value="jobs">Most Completed Jobs</option>
                <option value="price_asc">Lowest Call-out Fee</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor="discovery-type"
                className="font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider text-[11px]"
              >
                Provider:
              </label>
              <select
                id="discovery-type"
                name="type"
                value={providerType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  setProviderType(nextType);
                  applyFilters({ providerType: nextType });
                }}
                className="h-8 px-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#1F2328] text-slate-900 dark:text-white"
              >
                <option value="">All Provider Types</option>
                {PROVIDER_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                name="verified"
                checked={verifiedOnly}
                onChange={(e) => setVerifiedOnly(e.target.checked)}
                className="rounded border-[#E6E0D8] dark:border-[#2E343B] text-[#E8590C] focus:ring-[#E8590C]"
              />
              <span className="font-semibold text-[#1F2328] dark:text-[#FAF7F3]">Verified Pros Only</span>
            </label>

            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                name="available"
                checked={availableOnly}
                onChange={(e) => setAvailableOnly(e.target.checked)}
                className="rounded border-[#E6E0D8] dark:border-[#2E343B] text-[#E8590C] focus:ring-[#E8590C]"
              />
              <span className="font-semibold text-[#1F2328] dark:text-[#FAF7F3]">Confirmed Available Only</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="px-3 py-1.5 rounded-lg border border-[#E6E0D8] dark:border-[#2E343B] text-[#4A525C] dark:text-[#C3C8CF] hover:text-[#1F2328] dark:hover:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328] bg-white dark:bg-[#1F2328]"
            >
              Clear Filters
            </button>
            <button
              type="button"
              onClick={() => handleSearch()}
              disabled={isPending}
              className="px-4 py-1.5 rounded-lg bg-[#E8590C] text-white font-bold hover:bg-[#C84A06] transition shadow-xs disabled:opacity-60"
            >
              {isPending ? "Searching..." : "Apply Filters"}
            </button>
          </div>
        </div>
        </div>
        )}
      </div>

      {/* Unavailable Service / Category Graceful Notice */}
      {unavailableNotice && (
        <div
          role="status"
          className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 p-5 space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="inline-block rounded-full bg-amber-200/70 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-950">
                Temporarily Unavailable
              </span>
              <h3 className="text-base font-bold text-amber-950 mt-1">
                &ldquo;{unavailableNotice.name}&rdquo; is currently paused
              </h3>
              <p className="text-xs sm:text-sm text-amber-900 mt-0.5">
                {unavailableNotice.reason}
              </p>
            </div>
            <Link
              href={
                activeServiceBookingHref ||
                `/book?title=${encodeURIComponent(unavailableNotice.name)}${
                  city !== "All Cities" ? `&city=${encodeURIComponent(city)}` : ""
                }`
              }
              className="px-4 py-2 rounded-xl bg-[#1F2328] text-white text-xs font-bold hover:bg-[#15181C] shrink-0 self-start sm:self-center"
            >
              Send Request →
            </Link>
          </div>

          {unavailableNotice.alternatives.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs font-bold text-amber-950">Available Options:</span>
              {unavailableNotice.alternatives.map((alt) => (
                <Link
                  key={alt.href}
                  href={alt.href}
                  className="rounded-full bg-white dark:bg-[#1F2328] border border-amber-300 dark:border-amber-700 px-3 py-1 text-xs font-semibold text-[#1F2328] dark:text-[#FAF7F3] hover:border-[#E8590C] hover:text-[#E8590C] transition-colors"
                >
                  {alt.label} →
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Results Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Available Professionals ({resolvedTotalCount})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {resolvedTotalCount > 0 && totalPages > 1
              ? `Showing ${showingFrom}–${showingTo} of ${resolvedTotalCount} verified pros • `
              : ""}
            Ranked by match, distance ({city}), ratings, and completed jobs.
          </p>
        </div>

        <Link
          href={activeServiceBookingHref || `/book${city !== "All Cities" ? `?city=${encodeURIComponent(city)}` : ""}`}
          className="px-4 py-2 rounded-lg bg-[#1F2328] text-[#FAF7F3] text-xs font-bold hover:bg-[#15181C] hover:text-[#E8590C] transition self-start sm:self-auto"
        >
          Send a Request →
        </Link>
      </div>

      {/* Results Grid */}
      {results.length === 0 ? (
        <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] p-8 sm:p-10 text-center max-w-xl mx-auto space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#FCEBDD] border border-[#E8590C]/30 text-[#E8590C] mx-auto flex items-center justify-center">
            <Icon
              name={
                selectedCategoryNode
                  ? resolveCatalogueIcon(
                      selectedCategoryNode.icon_name,
                      selectedCategoryNode.slug
                    )
                  : "search"
              }
              className="h-6 w-6"
            />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#1F2328] dark:text-[#FAF7F3]">
              {selectedSubcategoryNode
                ? `No verified professionals listed in ${selectedSubcategoryNode.name}${city !== "All Cities" ? ` (${city})` : ""} yet`
                : selectedCategoryNode
                  ? `No verified professionals listed in ${selectedCategoryNode.name}${city !== "All Cities" ? ` (${city})` : ""} yet`
                  : `No professionals found in ${city} with these filters`}
            </h3>
            <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] mt-1 leading-relaxed">
              Post your requirement with Post a Need and receive quotes as verified Nigerian professionals respond, or clear your filters to browse other sectors.
            </p>
          </div>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
            <Link
              href={activePostNeedHref}
              className="px-5 py-2.5 rounded-xl bg-[#E8590C] text-white text-xs font-bold hover:bg-[#C84A06] transition shadow-xs"
            >
              Post a Need →
            </Link>
            <Link
              href="/pro/register"
              className="px-4 py-2.5 rounded-xl bg-[#1F2328] text-white text-xs font-bold hover:bg-[#15181C] transition shadow-xs"
            >
              Register as a Pro
            </Link>
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF] hover:text-[#1F2328] dark:hover:text-[#FAF7F3] bg-white dark:bg-[#1F2328] cursor-pointer"
            >
              Clear Filters
            </button>
          </div>
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 transition-opacity ${
            isPending ? "opacity-60" : "opacity-100"
          }`}
        >
          {results.map((pro) => (
            <div
              key={pro.professional_id}
              className="bg-white dark:bg-[#1F2328] rounded-2xl border border-[#E6E0D8] dark:border-[#2E343B] p-6 shadow-xs hover:border-[#E8590C] hover:shadow-md transition flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                {/* Pro Avatar & Basic info */}
                <div className="flex items-start gap-3.5">
                  <div className="w-13 h-13 rounded-full bg-[#1F2328] text-white font-black text-lg border border-[#E8590C]/40 flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                    {pro.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={pro.avatar_url}
                        alt={pro.business_name}
                        width={52}
                        height={52}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      pro.business_name.slice(0, 2).toUpperCase()
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <h3 className="font-bold text-sm text-[#1F2328] dark:text-[#FAF7F3] truncate">
                        {pro.business_name}
                      </h3>
                      <VerifiedBadge
                        category="professional"
                        active={Boolean(pro.paid_verified)}
                      />
                    </div>

                    <p className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF] truncate mt-0.5">
                      {pro.headline || `${pro.years_of_experience} Years Field Experience`}
                    </p>

                    <div className="flex items-center gap-2 text-xs mt-1">
                      <span className="font-bold text-amber-500">
                        {Number(pro.review_count) > 0 && Number(pro.average_rating) > 0
                          ? `★ ${Number(pro.average_rating).toFixed(1)}`
                          : "No reviews yet"}
                      </span>
                      <span className="text-slate-400">({pro.review_count} reviews)</span>
                      <span className="text-slate-300">•</span>
                      <span className="text-[#4A525C] dark:text-[#C3C8CF] font-medium">
                        {pro.completed_jobs_count} completed jobs
                      </span>
                    </div>
                  </div>
                </div>

                {/* Bio snippet */}
                <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] line-clamp-2 leading-relaxed">
                  {pro.bio || "Accredited technical trade professional operating on EasyLife."}
                </p>

                {/* Proximity, Availability & Category Badges */}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded-md bg-[#FCEBDD] text-[#E8590C] font-semibold border border-[#E8590C]/30">
                    {pro.category_name}
                  </span>

                  {pro.provider_type && (
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[#4A525C] dark:text-slate-300 font-medium">
                      {getProviderTypeLabel(pro.provider_type)}
                    </span>
                  )}

                  <span className="px-2 py-0.5 rounded-md bg-[#FAF7F3] dark:bg-[#1F2328] text-[#4A525C] dark:text-[#C3C8CF] font-medium">
                    📍 {pro.distance_km < 50 ? `${pro.distance_km.toFixed(1)} km away` : pro.primary_city}
                  </span>

                  {/* Strictly enforce: Do not claim available unless supported by availability data */}
                  {pro.is_available && pro.is_schedule_available ? (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800">
                      ● Available
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-md bg-[#FAF7F3] dark:bg-[#1F2328] text-[#4A525C] dark:text-[#C3C8CF] font-medium">
                      ○ Book in Advance
                    </span>
                  )}
                </div>
              </div>

              {/* Footer Call-out Rate & Actions */}
              <div className="pt-3 border-t border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-[#4A525C] dark:text-[#C3C8CF] block font-medium">
                    Starting Call-out Fee
                  </span>
                  <span className="text-sm font-black text-[#1F2328] dark:text-[#FAF7F3]">
                    {pro.base_callout_fee_kobo > 0
                      ? formatNaira(pro.base_callout_fee_kobo)
                      : "Price available on request"}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    href={`/professionals/${pro.professional_id}`}
                    className="px-3 py-1.5 rounded-lg border border-[#E6E0D8] dark:border-[#2E343B] text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328] bg-white dark:bg-[#1F2328] transition"
                  >
                    Profile
                  </Link>
                  <Link
                    href={
                      activeServiceBookingHref
                        ? `${activeServiceBookingHref}&pro=${encodeURIComponent(pro.professional_id)}`
                        : `/book?pro=${pro.professional_id}`
                    }
                    className="px-4 py-1.5 rounded-lg bg-[#E8590C] text-white text-xs font-bold hover:bg-[#C84A06] transition shadow-xs"
                  >
                    Book
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Server-Backed Pagination Bar */}
      {totalPages > 1 && (
        <nav
          aria-label="Professional directory pagination"
          className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E6E0D8] dark:border-[#2E343B]"
        >
          <p className="text-xs font-medium text-[#4A525C] dark:text-[#C3C8CF]">
            Showing {showingFrom}–{showingTo} of {resolvedTotalCount} verified professionals (Page{" "}
            {currentPage} of {totalPages})
          </p>
          <div className="flex items-center gap-1.5">
            {currentPage > 1 ? (
              <Link
                href={buildPageHref(currentPage - 1)}
                scroll={false}
                className="px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs font-bold text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
              >
                ← Previous
              </Link>
            ) : (
              <span className="px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#1F2328] text-xs font-semibold text-slate-400">
                ← Previous
              </span>
            )}

            {pageNumbers.map((p) => (
              <Link
                key={p}
                href={buildPageHref(p)}
                scroll={false}
                aria-current={p === currentPage ? "page" : undefined}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                  p === currentPage
                    ? "bg-[#1F2328] text-white border-[#1F2328]"
                    : "bg-white dark:bg-[#1F2328] text-[#1F2328] dark:text-[#FAF7F3] border-[#E6E0D8] dark:border-[#2E343B] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328] hover:text-[#E8590C]"
                }`}
              >
                {p}
              </Link>
            ))}

            {currentPage < totalPages ? (
              <Link
                href={buildPageHref(currentPage + 1)}
                scroll={false}
                className="px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs font-bold text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
              >
                Next →
              </Link>
            ) : (
              <span className="px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#1F2328] text-xs font-semibold text-slate-400">
                Next →
              </span>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
