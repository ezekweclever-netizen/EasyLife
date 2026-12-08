"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  addProfessionalServiceAction,
  deleteProfessionalServiceAction,
  updateProfessionalServiceAction,
} from "@/app/actions/pro";
import type { ProfessionalServiceItem } from "@/lib/supabase/pro";
import type { ServiceCategoryItem } from "@/lib/supabase/customer";
import type {
  CatalogueCategoryNode,
  CatalogueServiceItem,
  ProfessionalServiceEligibilityResult,
} from "@easylife/shared-types";

interface ProServicesManagerProps {
  professionalId: string;
  services: ProfessionalServiceItem[];
  categories: ServiceCategoryItem[];
  catalogueTree?: CatalogueCategoryNode[];
  eligibilities?: Record<string, ProfessionalServiceEligibilityResult>;
  defaultYearsExperience?: number;
}

export function ProServicesManager({
  professionalId,
  services,
  categories,
  catalogueTree = [],
  eligibilities = {},
  defaultYearsExperience = 0,
}: ProServicesManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showAddForm, setShowAddForm] = useState(false);

  // Add form state (12-sector + 186-subcategory + optional individual service cascade)
  const [quickSearch, setQuickSearch] = useState("");
  const [selectedMainCatId, setSelectedMainCatId] = useState(
    catalogueTree[0]?.id || categories[0]?.id || ""
  );
  const [selectedSubcatId, setSelectedSubcatId] = useState("all");
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [serviceTitle, setServiceTitle] = useState("");
  const [minPriceNaira, setMinPriceNaira] = useState("");
  const [maxPriceNaira, setMaxPriceNaira] = useState("");
  const [description, setDescription] = useState("");
  const [qualificationNotes, setQualificationNotes] = useState("");
  const [certificationReference, setCertificationReference] = useState("");
  const [yearsExperienceInService, setYearsExperienceInService] = useState(
    String(defaultYearsExperience)
  );
  const [isPrimary, setIsPrimary] = useState(services.length === 0);

  // Inline edit state
  const [editingOfferingId, setEditingOfferingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editMinPrice, setEditMinPrice] = useState("0");
  const [editMaxPrice, setEditMaxPrice] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editQualNotes, setEditQualNotes] = useState("");
  const [editCertRef, setEditCertRef] = useState("");
  const [editYearsExp, setEditYearsExp] = useState("");
  const [editIsPrimary, setEditIsPrimary] = useState(false);

  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const activeMainNode = useMemo(
    () => catalogueTree.find((c) => c.id === selectedMainCatId) || null,
    [catalogueTree, selectedMainCatId]
  );

  const availableSubcategories = useMemo(
    () => activeMainNode?.subcategories || [],
    [activeMainNode]
  );

  const availableCatalogueServices = useMemo(() => {
    if (!activeMainNode) return [] as CatalogueServiceItem[];
    if (selectedSubcatId === "all") {
      const list = [...(activeMainNode.direct_services || [])];
      for (const sub of activeMainNode.subcategories) {
        list.push(...(sub.services || []));
      }
      return list;
    }
    const sub = activeMainNode.subcategories.find((s) => s.id === selectedSubcatId);
    return sub?.services || [];
  }, [activeMainNode, selectedSubcatId]);

  const pickedCatalogueService = useMemo(
    () => availableCatalogueServices.find((s) => s.id === selectedServiceId) || null,
    [availableCatalogueServices, selectedServiceId]
  );

  const quickSearchMatches = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{
      mainId: string;
      mainName: string;
      subId: string;
      subName: string;
    }> = [];
    for (const main of catalogueTree) {
      for (const sub of main.subcategories || []) {
        const hay = [
          sub.name,
          main.name,
          sub.description || "",
          ...(Array.isArray(sub.keywords) ? sub.keywords : []),
        ]
          .join(" ")
          .toLowerCase();
        if (hay.includes(q)) {
          results.push({
            mainId: main.id,
            mainName: main.name,
            subId: sub.id,
            subName: sub.name,
          });
        }
      }
    }
    return results.slice(0, 10);
  }, [catalogueTree, quickSearch]);

  const handleSelectMainCategory = (mainId: string) => {
    setSelectedMainCatId(mainId);
    setSelectedSubcatId("all");
    setSelectedServiceId("");
  };

  const handleSelectSubcategory = (subId: string, mainOverride?: string) => {
    if (mainOverride) {
      setSelectedMainCatId(mainOverride);
    }
    setSelectedSubcatId(subId);
    setSelectedServiceId("");
    const mainNode = catalogueTree.find((c) => c.id === (mainOverride || selectedMainCatId));
    const sub = mainNode?.subcategories.find((s) => s.id === subId);
    if (sub) {
      setServiceTitle(sub.name);
    }
  };

  const handleSelectCatalogueService = (srvId: string) => {
    setSelectedServiceId(srvId);
    const srv = availableCatalogueServices.find((s) => s.id === srvId);
    if (srv) {
      setServiceTitle(srv.name);
      if (srv.base_price_min_kobo > 0) {
        setMinPriceNaira(String(Math.round(srv.base_price_min_kobo / 100)));
      }
      if (srv.base_price_max_kobo) {
        setMaxPriceNaira(String(Math.round(srv.base_price_max_kobo / 100)));
      }
    }
  };

  const handleAddService = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const effectiveCategoryId =
      pickedCatalogueService?.subcategory_id ||
      (selectedSubcatId !== "all" ? selectedSubcatId : selectedMainCatId) ||
      categories[0]?.id ||
      "";

    const parsedYears = parseInt(yearsExperienceInService, 10);

    startTransition(async () => {
      const res = await addProfessionalServiceAction({
        professionalId,
        categoryId: effectiveCategoryId,
        serviceId: selectedServiceId || null,
        serviceTitle: serviceTitle || pickedCatalogueService?.name || "",
        minPriceNaira: parseFloat(minPriceNaira) || 0,
        maxPriceNaira: maxPriceNaira ? parseFloat(maxPriceNaira) : null,
        description,
        isPrimary,
        qualificationNotes,
        certificationReference,
        yearsExperienceInService: Number.isNaN(parsedYears) ? null : parsedYears,
      });

      setFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) {
        setSelectedServiceId("");
        setServiceTitle("");
        setMinPriceNaira("");
        setDescription("");
        setMaxPriceNaira("");
        setQuickSearch("");
        setQualificationNotes("");
        setCertificationReference("");
        setIsPrimary(false);
        setShowAddForm(false);
        router.refresh();
      }
    });
  };

  const openEditForm = (s: ProfessionalServiceItem) => {
    setEditingOfferingId(s.id);
    setEditTitle(s.service_title || s.service?.name || s.category?.name || "");
    setEditMinPrice(String(Math.round((s.min_price_kobo || 0) / 100)));
    setEditMaxPrice(s.max_price_kobo ? String(Math.round(s.max_price_kobo / 100)) : "");
    setEditDesc(s.description || "");
    setEditQualNotes(s.qualification_notes || "");
    setEditCertRef(s.certification_reference || "");
    setEditYearsExp(
      s.years_experience_in_service !== null && s.years_experience_in_service !== undefined
        ? String(s.years_experience_in_service)
        : String(defaultYearsExperience)
    );
    setEditIsPrimary(s.is_primary_skill);
  };

  const handleSaveEdit = (s: ProfessionalServiceItem) => {
    setFeedback(null);
    const parsedYears = parseInt(editYearsExp, 10);

    startTransition(async () => {
      const res = await updateProfessionalServiceAction({
        offeringId: s.id,
        professionalId,
        serviceId: s.service_id,
        serviceTitle: editTitle,
        minPriceNaira: parseFloat(editMinPrice) || 0,
        maxPriceNaira: editMaxPrice ? parseFloat(editMaxPrice) : null,
        description: editDesc,
        isPrimary: editIsPrimary,
        qualificationNotes: editQualNotes,
        certificationReference: editCertRef,
        yearsExperienceInService: Number.isNaN(parsedYears) ? null : parsedYears,
      });

      setFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) {
        setEditingOfferingId(null);
        router.refresh();
      }
    });
  };

  const handleToggleActive = (s: ProfessionalServiceItem) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateProfessionalServiceAction({
        offeringId: s.id,
        professionalId,
        serviceId: s.service_id,
        minPriceNaira: Math.round((s.min_price_kobo || 0) / 100),
        maxPriceNaira: s.max_price_kobo ? Math.round(s.max_price_kobo / 100) : null,
        description: s.description || "",
        isActive: !s.is_active,
        qualificationNotes: s.qualification_notes || "",
        certificationReference: s.certification_reference || "",
        yearsExperienceInService: s.years_experience_in_service ?? null,
      });
      setFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) router.refresh();
    });
  };

  const handleDelete = (offeringId: string) => {
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteProfessionalServiceAction(offeringId, professionalId);
      setFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) router.refresh();
    });
  };

  return (
    <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-slate-200 dark:border-[#2E343B] p-6 shadow-xs space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Service Offerings, Qualifications &amp; Eligibility ({services.length})
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Select verified services from Main Categories &amp; Subcategories, declare service-specific credentials, and inspect eligibility status.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="px-3.5 py-2 rounded-xl bg-[#E8590C] text-white text-xs font-bold hover:bg-[#E8590C] transition shadow-xs"
        >
          {showAddForm ? "Cancel" : "+ Add Service Offering"}
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs font-medium border ${
            feedback.ok
              ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900"
              : "bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300"
          }`}
        >
          {feedback.msg}
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAddService}
          className="p-4 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/60/40 space-y-4"
        >
          {catalogueTree.length > 0 ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Quick Search All 186 Subcategories
                </label>
                <input
                  type="search"
                  value={quickSearch}
                  onChange={(e) => setQuickSearch(e.target.value)}
                  placeholder="Type a skill (e.g. Website, Accounting, Solar, Welding, Catering)..."
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                />
                {quickSearchMatches.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {quickSearchMatches.map((m) => (
                      <button
                        key={m.subId}
                        type="button"
                        onClick={() => {
                          handleSelectSubcategory(m.subId, m.mainId);
                          setQuickSearch("");
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1F2328] border border-teal-300 dark:border-teal-700 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:border-[#E8590C] cursor-pointer"
                      >
                        {m.subName}{" "}
                        <span className="text-[10px] text-slate-400">({m.mainName})</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    1. Parent Sector *
                  </label>
                  <select
                    value={selectedMainCatId}
                    onChange={(e) => handleSelectMainCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                  >
                    {catalogueTree.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    2. Subcategory *
                  </label>
                  <select
                    value={selectedSubcatId}
                    onChange={(e) => handleSelectSubcategory(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                  >
                    <option value="all">-- Select Subcategory ({availableSubcategories.length}) --</option>
                    {availableSubcategories.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name}
                        {sub.services.length > 0 ? ` (${sub.services.length} pkgs)` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    3. Specific Package (Optional)
                  </label>
                  <select
                    value={selectedServiceId}
                    onChange={(e) => handleSelectCatalogueService(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                  >
                    <option value="">-- Use Subcategory or Custom Title --</option>
                    {availableCatalogueServices.map((srv) => (
                      <option key={srv.id} value={srv.id}>
                        {srv.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">Category *</label>
              <select
                value={selectedMainCatId}
                onChange={(e) => setSelectedMainCatId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {pickedCatalogueService && (
            <div className="p-3 rounded-lg bg-white dark:bg-[#1F2328] border border-teal-200 dark:border-teal-800 text-xs space-y-1.5">
              <div className="font-bold text-teal-950">
                Service Eligibility Requirements for &quot;{pickedCatalogueService.name}&quot;
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                  Min Experience: {pickedCatalogueService.min_years_experience} yrs
                </span>
                {pickedCatalogueService.requires_business_registration && (
                  <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200">
                    CAC Certificate Required
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Offering Display Title *
              </label>
              <input
                type="text"
                required
                value={serviceTitle}
                onChange={(e) => setServiceTitle(e.target.value)}
                placeholder="e.g. Split AC Installation & Regassing"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Starting Price (₦ NGN, Optional)
              </label>
              <input
                type="number"
                min="0"
                step="500"
                value={minPriceNaira}
                onChange={(e) => setMinPriceNaira(e.target.value)}
                placeholder="Blank = Price on request"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Upper Estimate (₦ NGN, Optional)
              </label>
              <input
                type="number"
                min="0"
                step="500"
                value={maxPriceNaira}
                onChange={(e) => setMaxPriceNaira(e.target.value)}
                placeholder="Optional"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Years Experience in Service
              </label>
              <input
                type="number"
                min="0"
                max="70"
                value={yearsExperienceInService}
                onChange={(e) => setYearsExperienceInService(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Certification / Licence Reference
              </label>
              <input
                type="text"
                value={certificationReference}
                onChange={(e) => setCertificationReference(e.target.value)}
                placeholder="e.g. NABTEB / COREN / City & Guilds"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                Service-Specific Qualifications
              </label>
              <input
                type="text"
                value={qualificationNotes}
                onChange={(e) => setQualificationNotes(e.target.value)}
                placeholder="e.g. Certified in Inverter & Daikin systems"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              Scope / Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly describe what is included in this service..."
              className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={isPrimary}
                onChange={(e) => setIsPrimary(e.target.checked)}
                className="h-4 w-4 rounded text-[#E8590C] border-slate-300 dark:border-slate-700"
              />
              <span>Mark as my Primary Specialty</span>
            </label>

            <button
              type="submit"
              disabled={isPending}
              className="px-4 py-2 rounded-lg bg-[#E8590C] text-white text-xs font-bold hover:bg-[#E8590C] disabled:opacity-50"
            >
              {isPending ? "Saving..." : "Save Service Offering"}
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        {services.length > 0 ? (
          services.map((s) => {
            const minPrice = (s.min_price_kobo || 0) / 100;
            const maxPrice = s.max_price_kobo ? s.max_price_kobo / 100 : null;
            const eligibility = s.service_id ? eligibilities[s.service_id] : undefined;
            const isEditingThis = editingOfferingId === s.id;
            const proRequirements = (s.service?.requirements || []).filter(
              (r) => r.applies_to === "professional" || r.applies_to === "both"
            );

            return (
              <div
                key={s.id}
                className={`p-4 rounded-xl border text-xs space-y-3 ${
                  s.is_active
                    ? "border-slate-200 dark:border-[#2E343B] bg-slate-50 dark:bg-[#1F2328]"
                    : "border-slate-200 dark:border-[#2E343B] bg-slate-100 dark:bg-slate-800/70 opacity-75"
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-white text-sm">
                        {s.service_title || s.service?.name || s.category?.name || "Specialty Service"}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-[#E8590C] border border-teal-200 dark:border-teal-800 text-[10px] font-semibold">
                        {s.category?.name || "Trade"}
                      </span>
                      {s.service && (
                        <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 dark:text-slate-200 text-[10px] font-mono">
                          {s.service.service_code}
                        </span>
                      )}
                      {s.is_primary_skill && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-bold">
                          Primary Skill
                        </span>
                      )}
                      {!s.is_active && (
                        <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                          Paused
                        </span>
                      )}
                      {eligibility && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            eligibility.eligible
                              ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                              : "bg-amber-50 dark:bg-amber-950/60 text-amber-900 border-amber-200 dark:border-amber-800"
                          }`}
                        >
                          {eligibility.eligible ? "Eligible ✓" : "Requirements Pending"}
                        </span>
                      )}
                    </div>

                    {s.description && (
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{s.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="text-[#E8590C] font-bold text-xs">
                        {minPrice > 0
                          ? `₦${minPrice.toLocaleString("en-NG")}${
                              maxPrice ? ` – ₦${maxPrice.toLocaleString("en-NG")}` : "+"
                            }`
                          : "Price on request"}
                      </span>
                      {s.years_experience_in_service !== null &&
                        s.years_experience_in_service !== undefined && (
                          <span>• {s.years_experience_in_service} yrs service exp</span>
                        )}
                      {s.certification_reference && (
                        <span className="font-mono">• Cert: {s.certification_reference}</span>
                      )}
                      {s.qualification_notes && (
                        <span>• {s.qualification_notes}</span>
                      )}
                    </div>

                    {eligibility && !eligibility.eligible && eligibility.missing_requirements.length > 0 && (
                      <div className="mt-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/60/90 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-950">
                        <span className="font-bold block mb-0.5">
                          Missing to Unlock Verified Eligibility:
                        </span>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {eligibility.missing_requirements.map((req) => (
                            <li key={req}>{req}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {proRequirements.length > 0 && (
                      <div className="pt-1 flex flex-wrap gap-1.5">
                        {proRequirements.map((req) => (
                          <span
                            key={req.id}
                            className="px-2 py-0.5 rounded bg-white dark:bg-[#1F2328] border border-slate-200 dark:border-[#2E343B] text-[10px] text-slate-600 dark:text-slate-300"
                          >
                            {req.title}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() =>
                        isEditingThis ? setEditingOfferingId(null) : openEditForm(s)
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold"
                    >
                      {isEditingThis ? "Close Edit" : "Edit & Qualifications"}
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleToggleActive(s)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold"
                    >
                      {s.is_active ? "Pause" : "Activate"}
                    </button>
                    {(!s.is_primary_skill || services.length > 1) && (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleDelete(s.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-800 text-red-600 hover:bg-red-50 dark:bg-red-950/60 text-[11px] font-semibold"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                {isEditingThis && (
                  <div className="p-3.5 rounded-xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-[#1F2328] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                          Offering Title
                        </label>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                          Starting Price (₦)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="500"
                          value={editMinPrice}
                          onChange={(e) => setEditMinPrice(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                          Upper Estimate (₦)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="500"
                          value={editMaxPrice}
                          onChange={(e) => setEditMaxPrice(e.target.value)}
                          placeholder="Optional"
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                          Service Experience (Yrs)
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="70"
                          value={editYearsExp}
                          onChange={(e) => setEditYearsExp(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                          Certification Reference
                        </label>
                        <input
                          type="text"
                          value={editCertRef}
                          onChange={(e) => setEditCertRef(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                          Qualification Notes
                        </label>
                        <input
                          type="text"
                          value={editQualNotes}
                          onChange={(e) => setEditQualNotes(e.target.value)}
                          className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                        Description
                      </label>
                      <textarea
                        rows={2}
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editIsPrimary}
                          onChange={(e) => setEditIsPrimary(e.target.checked)}
                          className="h-4 w-4 rounded text-[#E8590C] border-slate-300 dark:border-slate-700"
                        />
                        <span>Set as Primary Skill</span>
                      </label>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingOfferingId(null)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleSaveEdit(s)}
                          className="px-4 py-1.5 rounded-lg bg-[#E8590C] text-white text-xs font-bold hover:bg-[#E8590C] disabled:opacity-50"
                        >
                          {isPending ? "Saving..." : "Update Offering"}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <p className="text-xs text-slate-400">
            No services listed yet. Click &quot;+ Add Service Offering&quot; above to add your services.
          </p>
        )}
      </div>
    </div>
  );
}
