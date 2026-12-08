"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { registerProfessionalAction } from "@/app/actions/pro";
import { PILOT_CITIES } from "@/lib/validation/forms";
import { SelectableWithOther } from "@/components/ui/selectable-with-other";
import type { ServiceCategoryItem } from "@/lib/supabase/customer";
import type { OperatingNeighbourhood } from "@/lib/supabase/matching";
import { PROVIDER_TYPE_OPTIONS } from "@/lib/provider-types";
import type {
  CatalogueCategoryNode,
  CatalogueServiceItem,
  ProviderType,
} from "@easylife/shared-types";

interface ProRegisterWizardProps {
  categories: ServiceCategoryItem[];
  catalogueTree?: CatalogueCategoryNode[];
  neighbourhoods?: OperatingNeighbourhood[];
  defaultUser?: {
    fullName?: string;
    email?: string;
    phone?: string | null;
  } | null;
}

interface ServiceQualificationDraft {
  qualificationNotes: string;
  certificationReference: string;
  yearsExperienceInService: string;
  minPriceNaira?: string;
}

const WEEKDAYS = [
  { day: 1, short: "Mon" },
  { day: 2, short: "Tue" },
  { day: 3, short: "Wed" },
  { day: 4, short: "Thu" },
  { day: 5, short: "Fri" },
  { day: 6, short: "Sat" },
  { day: 0, short: "Sun" },
];

export function ProRegisterWizard({
  categories,
  catalogueTree = [],
  neighbourhoods = [],
  defaultUser,
}: ProRegisterWizardProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [currentStep, setCurrentStep] = useState(1);

  // Step 1 fields
  const [providerType, setProviderType] = useState<ProviderType>("trade_technician");
  const [agentDisclaimerAccepted, setAgentDisclaimerAccepted] = useState(false);
  const [vehicleType, setVehicleType] = useState("Motorcycle");
  const [businessName, setBusinessName] = useState("");
  const [headline, setHeadline] = useState("");
  const [bio, setBio] = useState("");
  const [yearsExperience, setYearsExperience] = useState(3);

  // Step 2: 12-sector + 186-subcategory + 3-tier catalogue & qualification state
  const [activeMainCatId, setActiveMainCatId] = useState<string>(
    catalogueTree[0]?.id || categories[0]?.id || ""
  );
  const [specialtySearch, setSpecialtySearch] = useState("");
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [serviceQualifications, setServiceQualifications] = useState<
    Record<string, ServiceQualificationDraft>
  >({});
  const [categoryDetails, setCategoryDetails] = useState<
    Record<string, ServiceQualificationDraft>
  >({});

  // Step 2: Location & neighbourhoods
  const [city, setCity] = useState("Port Harcourt");
  const [selectedNeighbourhoodIds, setSelectedNeighbourhoodIds] = useState<string[]>([]);
  const [lgaOrDistrict, setLgaOrDistrict] = useState("");

  // Step 3: Schedule & fee (0 = Price on request)
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [startTime, setStartTime] = useState("08:00");
  const [endTime, setEndTime] = useState("18:00");
  const [baseCalloutFee, setBaseCalloutFee] = useState(0);

  // Lookup map of all catalogue services
  const allCatalogueServicesMap = useMemo(() => {
    const map = new Map<string, CatalogueServiceItem>();
    for (const main of catalogueTree) {
      for (const ds of main.direct_services || []) {
        map.set(ds.id, ds);
      }
      for (const sub of main.subcategories || []) {
        for (const s of sub.services || []) {
          map.set(s.id, s);
        }
      }
    }
    return map;
  }, [catalogueTree]);

  const activeMainCategory = useMemo(
    () => catalogueTree.find((c) => c.id === activeMainCatId) || catalogueTree[0] || null,
    [catalogueTree, activeMainCatId]
  );

  // Flat lookup of all subcategories across the 12 parent sectors
  const allSubcategoriesFlat = useMemo(() => {
    const list: Array<{
      id: string;
      name: string;
      slug: string;
      description: string | null;
      keywords: string[];
      parentId: string;
      parentName: string;
      parentSlug: string;
      isIndustrial: boolean;
      services: CatalogueServiceItem[];
    }> = [];
    for (const main of catalogueTree) {
      const isIndustrial = main.slug === "industrial-engineering-specialist-technical";
      for (const sub of main.subcategories || []) {
        list.push({
          id: sub.id,
          name: sub.name,
          slug: sub.slug,
          description: sub.description ?? null,
          keywords: Array.isArray(sub.keywords) ? sub.keywords : [],
          parentId: main.id,
          parentName: main.name,
          parentSlug: main.slug,
          isIndustrial,
          services: sub.services || [],
        });
      }
    }
    return list;
  }, [catalogueTree]);

  const subcategoryMap = useMemo(
    () => new Map(allSubcategoriesFlat.map((s) => [s.id, s])),
    [allSubcategoriesFlat]
  );

  const visibleSubcategories = useMemo(() => {
    const q = specialtySearch.trim().toLowerCase();
    if (q) {
      return allSubcategoriesFlat.filter((sub) => {
        const hay = [
          sub.name,
          sub.parentName,
          sub.description || "",
          ...sub.keywords,
          ...sub.services.map((s) => s.name),
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
    }
    if (!activeMainCategory) return [];
    return allSubcategoriesFlat.filter((sub) => sub.parentId === activeMainCategory.id);
  }, [allSubcategoriesFlat, activeMainCategory, specialtySearch]);

  const hasIndustrialSelection = useMemo(
    () => selectedCategories.some((id) => subcategoryMap.get(id)?.isIndustrial),
    [selectedCategories, subcategoryMap]
  );

  const cityNeighbourhoods = useMemo(
    () => neighbourhoods.filter((n) => n.city.toLowerCase() === city.toLowerCase()),
    [neighbourhoods, city]
  );

  const selectedServicesList = useMemo(
    () =>
      selectedServiceIds
        .map((id) => allCatalogueServicesMap.get(id))
        .filter((s): s is CatalogueServiceItem => Boolean(s)),
    [selectedServiceIds, allCatalogueServicesMap]
  );

  const requiredCredentialSummary = useMemo(() => {
    const needsCac = selectedServicesList.some((s) => s.requires_business_registration);
    const maxMinYears = selectedServicesList.reduce(
      (max, s) => Math.max(max, s.min_years_experience || 0),
      0
    );
    const mismatchedTypes = selectedServicesList.filter(
      (s) =>
        Array.isArray(s.eligible_provider_types) &&
        s.eligible_provider_types.length > 0 &&
        !s.eligible_provider_types.includes(providerType)
    );
    return { needsCac, maxMinYears, mismatchedTypes };
  }, [selectedServicesList, providerType]);

  const toggleService = (srv: CatalogueServiceItem) => {
    if (selectedServiceIds.includes(srv.id)) {
      setSelectedServiceIds((prev) => prev.filter((id) => id !== srv.id));
    } else {
      setSelectedServiceIds((prev) => [...prev, srv.id]);
      setServiceQualifications((prev) => {
        if (prev[srv.id]) return prev;
        return {
          ...prev,
          [srv.id]: {
            qualificationNotes: "",
            certificationReference: "",
            yearsExperienceInService: String(yearsExperience),
          },
        };
      });
    }
  };

  const toggleCategory = (catId: string) => {
    if (selectedCategories.includes(catId)) {
      setSelectedCategories((prev) => prev.filter((id) => id !== catId));
    } else {
      setSelectedCategories((prev) => [...prev, catId]);
      setCategoryDetails((prev) => {
        if (prev[catId]) return prev;
        return {
          ...prev,
          [catId]: {
            qualificationNotes: "",
            certificationReference: "",
            yearsExperienceInService: String(yearsExperience),
            minPriceNaira: "",
          },
        };
      });
    }
  };

  const updateCategoryDetailField = (
    catId: string,
    field: keyof ServiceQualificationDraft,
    value: string
  ) => {
    setCategoryDetails((prev) => ({
      ...prev,
      [catId]: {
        qualificationNotes: prev[catId]?.qualificationNotes || "",
        certificationReference: prev[catId]?.certificationReference || "",
        yearsExperienceInService:
          prev[catId]?.yearsExperienceInService || String(yearsExperience),
        minPriceNaira: prev[catId]?.minPriceNaira || "",
        [field]: value,
      },
    }));
  };

  const toggleNeighbourhood = (id: string) => {
    setSelectedNeighbourhoodIds((prev) =>
      prev.includes(id) ? prev.filter((n) => n !== id) : [...prev, id]
    );
  };

  const toggleWorkingDay = (day: number) => {
    setWorkingDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const updateQualificationField = (
    serviceId: string,
    field: keyof ServiceQualificationDraft,
    value: string
  ) => {
    setServiceQualifications((prev) => ({
      ...prev,
      [serviceId]: {
        qualificationNotes: prev[serviceId]?.qualificationNotes || "",
        certificationReference: prev[serviceId]?.certificationReference || "",
        yearsExperienceInService: prev[serviceId]?.yearsExperienceInService || String(yearsExperience),
        [field]: value,
      },
    }));
  };

  const handleCityChange = (newCity: string) => {
    setCity(newCity);
    setSelectedNeighbourhoodIds([]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (providerType === "property_agent" && !agentDisclaimerAccepted) {
      setErrorMessage("You must accept the EasyLife property advisory policy prohibiting property listings.");
      setCurrentStep(1);
      return;
    }

    if (!businessName || businessName.length < 3) {
      setErrorMessage("Please enter your business or artisan trade name.");
      setCurrentStep(1);
      return;
    }

    if (!bio || bio.length < 20) {
      setErrorMessage("Please provide at least 20 characters describing your skills and trade background.");
      setCurrentStep(1);
      return;
    }

    if (selectedServiceIds.length === 0 && selectedCategories.length === 0) {
      setErrorMessage("Please select at least one specific service or trade category.");
      setCurrentStep(2);
      return;
    }

    if (workingDays.length === 0) {
      setErrorMessage("Please select at least one active working day.");
      setCurrentStep(3);
      return;
    }

    if (startTime >= endTime) {
      setErrorMessage("Closing time must be later than opening time.");
      setCurrentStep(3);
      return;
    }

    const qualPayload: Record<
      string,
      {
        qualificationNotes: string;
        certificationReference: string;
        yearsExperienceInService: number | null;
      }
    > = {};

    for (const sId of selectedServiceIds) {
      const draft = serviceQualifications[sId];
      if (draft) {
        const parsedYears = parseInt(draft.yearsExperienceInService, 10);
        qualPayload[sId] = {
          qualificationNotes: draft.qualificationNotes.trim(),
          certificationReference: draft.certificationReference.trim(),
          yearsExperienceInService: Number.isNaN(parsedYears) ? null : parsedYears,
        };
      }
    }

    const catDetailsPayload: Record<
      string,
      {
        serviceTitle?: string;
        minPriceNaira?: number | null;
        qualificationNotes: string;
        certificationReference: string;
        yearsExperienceInService: number | null;
      }
    > = {};

    for (const cId of selectedCategories) {
      const draft = categoryDetails[cId];
      const subMeta = subcategoryMap.get(cId);
      const parsedYears = draft ? parseInt(draft.yearsExperienceInService, 10) : NaN;
      const parsedPrice =
        draft && draft.minPriceNaira && draft.minPriceNaira.trim() !== ""
          ? parseFloat(draft.minPriceNaira)
          : null;
      catDetailsPayload[cId] = {
        serviceTitle: subMeta?.name,
        minPriceNaira:
          parsedPrice !== null && !Number.isNaN(parsedPrice) && parsedPrice >= 0
            ? parsedPrice
            : null,
        qualificationNotes: draft?.qualificationNotes?.trim() || "",
        certificationReference: draft?.certificationReference?.trim() || "",
        yearsExperienceInService: Number.isNaN(parsedYears) ? null : parsedYears,
      };
    }

    const formData = new FormData();
    formData.append("providerType", providerType);
    formData.append("agentDisclaimerAccepted", agentDisclaimerAccepted ? "true" : "false");
    if (providerType === "dispatch_rider") {
      formData.append("vehicleType", vehicleType);
    }
    formData.append("businessName", businessName);
    formData.append("headline", headline);
    formData.append("bio", bio);
    formData.append("yearsExperience", yearsExperience.toString());
    formData.append("city", city);
    formData.append("lgaOrDistrict", lgaOrDistrict);
    formData.append("baseCalloutFee", baseCalloutFee.toString());
    formData.append("startTime", startTime);
    formData.append("endTime", endTime);
    formData.append("serviceQualificationsJson", JSON.stringify(qualPayload));
    formData.append("categoryDetailsJson", JSON.stringify(catDetailsPayload));

    for (const srvId of selectedServiceIds) {
      formData.append("serviceIds", srvId);
    }
    for (const catId of selectedCategories) {
      formData.append("categoryIds", catId);
    }
    for (const nbId of selectedNeighbourhoodIds) {
      formData.append("neighbourhoodIds", nbId);
    }
    for (const day of workingDays) {
      formData.append("workingDays", String(day));
    }

    startTransition(async () => {
      const res = await registerProfessionalAction(
        { status: "idle", message: "" },
        formData
      );

      if (res.status === "error") {
        setErrorMessage(res.message);
      } else {
        setSuccessMessage(res.message);
        setTimeout(() => {
          router.push("/pro/profile#documents");
        }, 1200);
      }
    });
  };

  const hasCatalogueTree = catalogueTree.length > 0 && allSubcategoriesFlat.length > 0;

  return (
    <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-slate-200 dark:border-[#2E343B] shadow-sm p-6 sm:p-10">
      {/* Wizard Step Indicator */}
      <div className="mb-8">
        <div className="flex items-center justify-between max-w-lg mx-auto">
          {[
            { num: 1, label: "Identity & Trade" },
            { num: 2, label: "Services & Hubs" },
            { num: 3, label: "Schedule & KYC" },
          ].map((st) => (
            <div key={st.num} className="flex flex-col items-center">
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs transition-colors ${
                  currentStep === st.num
                    ? "bg-[#E8590C] text-white ring-4 ring-teal-100"
                    : currentStep > st.num
                    ? "bg-emerald-500 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                }`}
              >
                {currentStep > st.num ? "✓" : st.num}
              </div>
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mt-1.5">
                {st.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {errorMessage && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-800 dark:text-red-300">
          {errorMessage}
        </div>
      )}

      {successMessage && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-900">
          ✓ {successMessage}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* STEP 1: Personal & Business Identity */}
        {currentStep === 1 && (
          <div className="space-y-5 animate-in fade-in duration-200">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                1. Provider Role &amp; Trade Details
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Select your service provider classification, trading identity, and practical background.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-2">
                Provider Classification *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {PROVIDER_TYPE_OPTIONS.map((role) => (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setProviderType(role.id)}
                    className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                      providerType === role.id
                        ? "bg-teal-50 dark:bg-teal-950/60/70 border-[#E8590C] ring-2 ring-[#E8590C]/30 shadow-xs"
                        : "bg-white dark:bg-[#1F2328] border-slate-200 dark:border-[#2E343B] hover:border-slate-300 dark:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-1">
                      <span className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                        {role.label}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                          providerType === role.id
                            ? "bg-[#E8590C] text-white"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {role.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {role.description}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {providerType === "dispatch_rider" && (
              <div className="p-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/60/60 border border-teal-200 dark:border-teal-800 text-xs">
                <label className="block font-semibold text-teal-950 mb-1.5">
                  Primary Delivery Vehicle *
                </label>
                <SelectableWithOther
                  options={[
                    { value: "Motorcycle", label: "Motorcycle (Express Dispatch)" },
                    { value: "Bicycle", label: "Bicycle / E-Cargo Bike" },
                    { value: "Minivan / Car", label: "Minivan / Car (Parcel Delivery)" },
                    { value: "Truck / Haulage", label: "Truck / Cargo Haulage (Heavy Delivery)" },
                  ]}
                  value={vehicleType}
                  onChange={setVehicleType}
                  otherLabel="Other (Enter vehicle type)"
                  customPlaceholder="e.g. Tricycle (Keke), Pick-up Van"
                  required
                  className="w-full h-10 px-3 rounded-lg border border-teal-300 dark:border-teal-700 text-xs text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
                />
              </div>
            )}

            {providerType === "property_agent" && (
              <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-xs text-amber-950 space-y-2">
                <div className="font-bold flex items-center gap-1.5 text-amber-900">
                  <span>⚠️</span> Strict Anti-Listing Platform Policy
                </div>
                <p className="text-[11px] leading-relaxed text-amber-900">
                  EasyLife is a service platform, <strong>NOT a property listing website</strong>. You may offer rental assistance, tenancy consulting, and inspection services, and <strong>you are strictly prohibited from listing properties for rent or sale</strong>.
                </p>
                <label className="flex items-start gap-2 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={agentDisclaimerAccepted}
                    onChange={(e) => setAgentDisclaimerAccepted(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-400 text-[#E8590C] focus:ring-[#E8590C]"
                  />
                  <span className="text-[11px] font-semibold text-amber-950">
                    I acknowledge EasyLife does not provide property listings and agree never to upload property advertisements. *
                  </span>
                </label>
              </div>
            )}

            {defaultUser && (
              <div className="p-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/60/50 border border-teal-200 dark:border-teal-800 text-xs text-slate-700 dark:text-slate-200 flex items-center justify-between">
                <div>
                  <span className="font-bold text-slate-900 dark:text-white">Account Owner: </span>
                  <span>{defaultUser.fullName || defaultUser.email}</span>
                </div>
                {defaultUser.phone && (
                  <span className="text-slate-500 dark:text-slate-400 font-mono">{defaultUser.phone}</span>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                Business Name or Trade Brand Name *
              </label>
              <input
                type="text"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g. Chukwuma Electricals & AC Services"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                Professional Headline
              </label>
              <input
                type="text"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="e.g. Certified Generator Technician & Industrial Electrician"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                Trade Bio &amp; Experience Overview *
              </label>
              <textarea
                rows={4}
                required
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Describe your training, equipment brands you service, and workmanship guarantees..."
                className="w-full p-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
              />
              <span className="text-[11px] text-slate-400">Minimum 20 characters.</span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                Years of Practical Experience *
              </label>
              <input
                type="number"
                min="0"
                max="70"
                required
                value={yearsExperience}
                onChange={(e) => setYearsExperience(parseInt(e.target.value, 10) || 0)}
                className="w-32 h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
              />
            </div>

            <div className="pt-4 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (providerType === "property_agent" && !agentDisclaimerAccepted) {
                    setErrorMessage("You must accept the EasyLife property advisory policy prohibiting property listings.");
                    return;
                  }
                  if (!businessName || businessName.trim().length < 3 || bio.trim().length < 20) {
                    setErrorMessage("Please complete your business name (min 3 chars) and bio (min 20 chars).");
                    return;
                  }
                  setErrorMessage(null);
                  setCurrentStep(2);
                }}
                className="px-6 py-2.5 rounded-lg bg-[#E8590C] text-white text-xs font-bold hover:bg-[#E8590C] transition shadow-xs"
              >
                Continue to Services &amp; Hubs →
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: 12 Sectors, 186 Subcategories, Catalogue Services & Operating Hubs */}
        {currentStep === 2 && (
          <div className="space-y-6 animate-in fade-in duration-200">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                2. Service Sectors, Subcategories &amp; Operating Locations
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pick one or more subcategories across EasyLife&apos;s 12 sectors, optionally declare certifications &amp; starting pricing, and choose your service locations.
              </p>
            </div>

            {hasCatalogueTree ? (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Select Your Specialties * ({selectedCategories.length + selectedServiceIds.length} selected)
                  </label>
                  <input
                    type="search"
                    value={specialtySearch}
                    onChange={(e) => setSpecialtySearch(e.target.value)}
                    placeholder="Search all 186 subcategories (e.g. Website, Accounting, Solar, Welding)..."
                    className="w-full sm:w-80 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white placeholder:text-slate-400"
                  />
                </div>

                {/* Selected Specialties Quick Pills */}
                {(selectedCategories.length > 0 || selectedServiceIds.length > 0) && (
                  <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800">
                    {selectedCategories.map((catId) => {
                      const sub = subcategoryMap.get(catId);
                      if (!sub) return null;
                      return (
                        <button
                          key={catId}
                          type="button"
                          onClick={() => toggleCategory(catId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white dark:bg-[#1F2328] border border-[#E8590C]/40 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:border-red-400"
                          title="Click to remove"
                        >
                          <span>{sub.name}</span>
                          <span className="text-[#E8590C] font-bold">×</span>
                        </button>
                      );
                    })}
                    {selectedServiceIds.map((srvId) => {
                      const srv = allCatalogueServicesMap.get(srvId);
                      if (!srv) return null;
                      return (
                        <button
                          key={srvId}
                          type="button"
                          onClick={() => toggleService(srv)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E8590C] text-white text-[11px] font-semibold"
                          title="Click to remove"
                        >
                          <span>{srv.name}</span>
                          <span className="font-bold">×</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* 12 Parent Sector Tabs (hidden while global search active) */}
                {!specialtySearch.trim() && (
                  <div className="flex flex-wrap gap-1.5">
                    {catalogueTree.map((main) => {
                      const subSelectedCount = (main.subcategories || []).filter((sub) =>
                        selectedCategories.includes(sub.id)
                      ).length;
                      const srvSelectedCount =
                        (main.direct_services || []).filter((s) =>
                          selectedServiceIds.includes(s.id)
                        ).length +
                        (main.subcategories || []).reduce(
                          (sum, sub) =>
                            sum +
                            (sub.services || []).filter((s) =>
                              selectedServiceIds.includes(s.id)
                            ).length,
                          0
                        );
                      const countInMain = subSelectedCount + srvSelectedCount;
                      const isActive = activeMainCategory?.id === main.id;
                      return (
                        <button
                          key={main.id}
                          type="button"
                          onClick={() => setActiveMainCatId(main.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                            isActive
                              ? "bg-slate-900 dark:bg-[#E8590C] text-white border-slate-900 dark:border-[#E8590C]"
                              : "bg-slate-50 dark:bg-[#1F2328] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#2E343B] hover:border-slate-300 dark:border-slate-700"
                          }`}
                        >
                          {main.name}
                          {countInMain > 0 && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-600 text-white">
                              {countInMain}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Subcategories & Nested Catalogue Services List */}
                <div className="grid grid-cols-1 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {visibleSubcategories.length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-[#2E343B] text-xs text-slate-500 dark:text-slate-400 text-center">
                      No subcategories match &ldquo;{specialtySearch}&rdquo;. Try another keyword.
                    </div>
                  ) : (
                    visibleSubcategories.map((sub) => {
                      const isCatSelected = selectedCategories.includes(sub.id);
                      const draft = categoryDetails[sub.id] || {
                        qualificationNotes: "",
                        certificationReference: "",
                        yearsExperienceInService: String(yearsExperience),
                        minPriceNaira: "",
                      };

                      return (
                        <div
                          key={sub.id}
                          className={`rounded-xl border transition ${
                            isCatSelected
                              ? "bg-teal-50/50 dark:bg-teal-950/30 border-[#E8590C] ring-1 ring-[#E8590C]/35"
                              : "bg-white dark:bg-[#1F2328] border-slate-200 dark:border-[#2E343B] hover:border-slate-300 dark:border-slate-700"
                          }`}
                        >
                          <label className="p-3.5 flex items-start justify-between gap-3 cursor-pointer">
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold text-slate-900 dark:text-white">
                                  {sub.name}
                                </span>
                                {specialtySearch.trim() && (
                                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                                    {sub.parentName}
                                  </span>
                                )}
                                {sub.isIndustrial && (
                                  <span className="px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-950/50 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-[10px] font-semibold">
                                    Specialist / Technical
                                  </span>
                                )}
                              </div>
                              {sub.description && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                  {sub.description}
                                </p>
                              )}
                            </div>

                            <input
                              type="checkbox"
                              checked={isCatSelected}
                              onChange={() => toggleCategory(sub.id)}
                              className="mt-1 h-4 w-4 rounded text-[#E8590C] focus:ring-[#E8590C] border-slate-300 dark:border-slate-700 shrink-0"
                            />
                          </label>

                          {isCatSelected && (
                            <div className="px-3.5 pb-3.5 pt-2 border-t border-teal-200/70 dark:border-teal-800/70 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 bg-white/80 dark:bg-[#1F2328]/80 rounded-b-xl">
                              <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 mb-1">
                                  Starting Price (₦, Optional)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="500"
                                  value={draft.minPriceNaira || ""}
                                  onChange={(e) =>
                                    updateCategoryDetailField(sub.id, "minPriceNaira", e.target.value)
                                  }
                                  placeholder="Price on request"
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 mb-1">
                                  Years in Specialty
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  max="70"
                                  value={draft.yearsExperienceInService}
                                  onChange={(e) =>
                                    updateCategoryDetailField(
                                      sub.id,
                                      "yearsExperienceInService",
                                      e.target.value
                                    )
                                  }
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 mb-1">
                                  Cert / Licence No. (Optional)
                                </label>
                                <input
                                  type="text"
                                  value={draft.certificationReference}
                                  onChange={(e) =>
                                    updateCategoryDetailField(
                                      sub.id,
                                      "certificationReference",
                                      e.target.value
                                    )
                                  }
                                  placeholder="e.g. COREN / ICAN / CompTIA / HSE"
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 mb-1">
                                  Scope / Qualification Notes
                                </label>
                                <input
                                  type="text"
                                  value={draft.qualificationNotes}
                                  onChange={(e) =>
                                    updateCategoryDetailField(
                                      sub.id,
                                      "qualificationNotes",
                                      e.target.value
                                    )
                                  }
                                  placeholder="e.g. React/Next.js, CAC filings, ASME IX"
                                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
                                />
                              </div>
                            </div>
                          )}

                          {/* Optional granular catalogue services inside this subcategory */}
                          {sub.services.length > 0 && (
                            <div className="px-3.5 pb-3 pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                Specific Catalogue Packages ({sub.services.length})
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {sub.services.map((srv) => {
                                  const isSrvSelected = selectedServiceIds.includes(srv.id);
                                  return (
                                    <button
                                      key={srv.id}
                                      type="button"
                                      onClick={() => toggleService(srv)}
                                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                                        isSrvSelected
                                          ? "bg-[#E8590C] text-white border-[#E8590C]"
                                          : "bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#2E343B] hover:border-[#E8590C]"
                                      }`}
                                    >
                                      {isSrvSelected ? "✓ " : "+ "}
                                      {srv.name}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-2">
                  Select Your Service Specialties *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {categories.map((cat) => {
                    const isChecked = selectedCategories.includes(cat.id);
                    return (
                      <label
                        key={cat.id}
                        className={`p-3 rounded-xl border cursor-pointer flex items-center justify-between transition-colors ${
                          isChecked
                            ? "bg-teal-50 dark:bg-teal-950/60/60 border-[#E8590C] ring-1 ring-[#E8590C]"
                            : "bg-white dark:bg-[#1F2328] border-slate-200 dark:border-[#2E343B] hover:border-slate-300 dark:border-slate-700"
                        }`}
                      >
                        <div>
                          <span className="text-xs font-bold text-slate-900 dark:text-white block">
                            {cat.name}
                          </span>
                          {cat.description && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate max-w-[200px]">
                              {cat.description}
                            </span>
                          )}
                        </div>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleCategory(cat.id)}
                          className="h-4 w-4 rounded text-[#E8590C] focus:ring-[#E8590C] border-slate-300 dark:border-slate-700"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Approved Pilot City & Operating Neighbourhoods */}
            <div className="pt-4 border-t border-slate-200 dark:border-[#2E343B] space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                    Primary Operating City *
                  </label>
                  <SelectableWithOther
                    options={PILOT_CITIES}
                    value={city}
                    onChange={handleCityChange}
                    otherLabel="Other (Enter your city)"
                    customPlaceholder="Enter your city (e.g. Enugu, Warri, Ibadan)"
                    required
                    className="w-full h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                    Custom LGA / Workshop Landmark (Optional)
                  </label>
                  <input
                    type="text"
                    value={lgaOrDistrict}
                    onChange={(e) => setLgaOrDistrict(e.target.value)}
                    placeholder="e.g. Trans-Amadi, Ikeja, or Wuse II"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
                  />
                </div>
              </div>

              {cityNeighbourhoods.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-2">
                    Approved Neighbourhoods Covered in {city} ({selectedNeighbourhoodIds.length} selected)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-2.5 rounded-xl border border-slate-200 dark:border-[#2E343B] bg-slate-50 dark:bg-[#1F2328]/70">
                    {cityNeighbourhoods.map((nb) => {
                      const active = selectedNeighbourhoodIds.includes(nb.id);
                      return (
                        <label
                          key={nb.id}
                          className={`px-2.5 py-2 rounded-lg border text-xs flex items-center gap-2 cursor-pointer transition ${
                            active
                              ? "bg-teal-50 dark:bg-teal-950/60 border-[#E8590C] text-teal-950 font-semibold"
                              : "bg-white dark:bg-[#1F2328] border-slate-200 dark:border-[#2E343B] text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:border-slate-700"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() => toggleNeighbourhood(nb.id)}
                            className="h-3.5 w-3.5 rounded text-[#E8590C] border-slate-300 dark:border-slate-700"
                          />
                          <div className="min-w-0">
                            <span className="block truncate">{nb.name}</span>
                            <span className="block text-[10px] text-slate-400 truncate">
                              {nb.lga}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#1F2328]"
              >
                ← Back
              </button>
              <button
                type="button"
                onClick={() => {
                  if (selectedServiceIds.length === 0 && selectedCategories.length === 0) {
                    setErrorMessage("Please select at least one individual service or trade category.");
                    return;
                  }
                  setErrorMessage(null);
                  setCurrentStep(3);
                }}
                className="px-6 py-2.5 rounded-lg bg-[#E8590C] text-white text-xs font-bold hover:bg-[#E8590C] transition shadow-xs"
              >
                Continue to Schedule &amp; KYC →
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: Working Days, Hours, Rates & KYC Preview */}
        {currentStep === 3 && (
          <div className="space-y-5 animate-in fade-in duration-200">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                3. Working Schedule, Inspection Fee &amp; Verification Preview
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Configure your weekly operating days and verify the documents you&apos;ll submit right after creating your profile.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-2">
                Active Working Days *
              </label>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((wd) => {
                  const active = workingDays.includes(wd.day);
                  return (
                    <button
                      key={wd.day}
                      type="button"
                      onClick={() => toggleWorkingDay(wd.day)}
                      className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition ${
                        active
                          ? "bg-[#E8590C] text-white border-[#E8590C]"
                          : "bg-slate-50 dark:bg-[#1F2328] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#2E343B] hover:border-slate-300 dark:border-slate-700"
                      }`}
                    >
                      {wd.short}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                  Available From
                </label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                  Available Until
                </label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-100 mb-1.5">
                Base Call-out / Consultation Fee (₦ — Optional; set 0 for Price on Request)
              </label>
              <input
                type="number"
                min="0"
                step="500"
                value={baseCalloutFee}
                onChange={(e) => setBaseCalloutFee(Math.max(0, parseFloat(e.target.value) || 0))}
                placeholder="0 (Price on request)"
                className="w-56 h-11 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white bg-white dark:bg-[#1F2328]"
              />
            </div>

            {/* Required Credentials Summary */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1F2328] border border-slate-200 dark:border-[#2E343B] text-xs text-slate-700 dark:text-slate-200 space-y-2">
              <span className="font-bold text-slate-900 dark:text-white block">
                Verification &amp; Credentials Checklist After Registration:
              </span>
              <ul className="list-disc pl-5 space-y-1 text-[11px]">
                <li>
                  <strong>Mandatory Government ID:</strong> NIN, Voter&apos;s Card, Driver&apos;s Licence, or International Passport
                </li>
                {hasIndustrialSelection && (
                  <li className="text-purple-800 dark:text-purple-300">
                    <strong>Specialist / Industrial Qualifications Recommended:</strong> Upload relevant trade licences, HSE/NDT/COREN certificates, or CAC registration on your Profile to boost client trust.
                  </li>
                )}
                {requiredCredentialSummary.needsCac && (
                  <li className="text-purple-900 dark:text-purple-300">
                    <strong>CAC Business Certificate Required:</strong> Selected service(s) require RC/BN corporate registration proof
                  </li>
                )}
                {requiredCredentialSummary.maxMinYears > yearsExperience && (
                  <li className="text-rose-800">
                    <strong>Experience Threshold Advisory:</strong> Selected service(s) require up to {requiredCredentialSummary.maxMinYears} years of experience.
                  </li>
                )}
                {requiredCredentialSummary.mismatchedTypes.length > 0 && (
                  <li className="text-rose-800">
                    <strong>Provider Type Notice:</strong> {requiredCredentialSummary.mismatchedTypes.length} selected service(s) typically target another provider type.
                  </li>
                )}
              </ul>
            </div>

            <div className="pt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#1F2328]"
              >
                ← Back
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="px-8 py-3 rounded-lg bg-[#E8590C] text-white text-sm font-bold hover:bg-[#E8590C] disabled:opacity-50 transition shadow-xs"
              >
                {isPending ? "Saving Onboarding Profile..." : "Complete Registration & Upload KYC →"}
              </button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
