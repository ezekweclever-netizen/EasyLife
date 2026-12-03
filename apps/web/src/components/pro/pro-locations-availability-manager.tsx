"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  addProfessionalServiceAreaAction,
  removeProfessionalServiceAreaAction,
  saveProfessionalWeeklyAvailabilityAction,
  setPrimaryServiceAreaAction,
  toggleProfessionalServiceAreaAction,
} from "@/app/actions/pro";
import { PILOT_CITIES } from "@/lib/validation/forms";
import { SelectableWithOther } from "@/components/ui/selectable-with-other";
import type {
  ProfessionalAreaItem,
  ProfessionalAvailabilityItem,
} from "@/lib/supabase/pro";
import type { OperatingNeighbourhood } from "@/lib/supabase/matching";

interface ProLocationsAvailabilityManagerProps {
  professionalId: string;
  primaryCity: string;
  primaryState: string;
  areas: ProfessionalAreaItem[];
  availability: ProfessionalAvailabilityItem[];
  neighbourhoods: OperatingNeighbourhood[];
}

const WEEKDAY_CONFIG = [
  { day: 1, label: "Monday" },
  { day: 2, label: "Tuesday" },
  { day: 3, label: "Wednesday" },
  { day: 4, label: "Thursday" },
  { day: 5, label: "Friday" },
  { day: 6, label: "Saturday" },
  { day: 0, label: "Sunday" },
];

export function ProLocationsAvailabilityManager({
  professionalId,
  primaryCity,
  primaryState,
  areas,
  availability,
  neighbourhoods,
}: ProLocationsAvailabilityManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  // Area form state
  const [showAddArea, setShowAddArea] = useState(false);
  const [areaCity, setAreaCity] = useState(primaryCity || "Port Harcourt");
  const [selectedNeighbourhoodId, setSelectedNeighbourhoodId] = useState("");
  const [customLga, setCustomLga] = useState("");
  const [radiusKm, setRadiusKm] = useState("25");
  const [areaFeedback, setAreaFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const cityNeighbourhoods = useMemo(
    () => neighbourhoods.filter((n) => n.city.toLowerCase() === areaCity.toLowerCase()),
    [neighbourhoods, areaCity]
  );

  // Weekly availability state
  const [schedule, setSchedule] = useState(() =>
    WEEKDAY_CONFIG.map((cfg) => {
      const existing = availability.find((a) => a.day_of_week === cfg.day);
      return {
        dayOfWeek: cfg.day,
        label: cfg.label,
        isAvailable: existing ? existing.is_available : cfg.day !== 0,
        startTime: existing?.start_time?.slice(0, 5) || "08:00",
        endTime: existing?.end_time?.slice(0, 5) || "18:00",
      };
    })
  );
  const [availFeedback, setAvailFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const handleAddArea = (e: React.FormEvent) => {
    e.preventDefault();
    setAreaFeedback(null);

    startTransition(async () => {
      const res = await addProfessionalServiceAreaAction({
        professionalId,
        city: areaCity,
        neighbourhoodId: selectedNeighbourhoodId || undefined,
        lgaOrDistrict: customLga.trim() || undefined,
        serviceRadiusKm: parseInt(radiusKm, 10) || 25,
        isPrimary: areas.length === 0,
      });

      setAreaFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) {
        setSelectedNeighbourhoodId("");
        setCustomLga("");
        setShowAddArea(false);
        router.refresh();
      }
    });
  };

  const handleToggleArea = (areaId: string, nextActive: boolean) => {
    setAreaFeedback(null);
    startTransition(async () => {
      const res = await toggleProfessionalServiceAreaAction(areaId, professionalId, nextActive);
      setAreaFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) router.refresh();
    });
  };

  const handleSetPrimary = (areaId: string) => {
    setAreaFeedback(null);
    startTransition(async () => {
      const res = await setPrimaryServiceAreaAction(areaId, professionalId);
      setAreaFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) router.refresh();
    });
  };

  const handleRemoveArea = (areaId: string) => {
    setAreaFeedback(null);
    startTransition(async () => {
      const res = await removeProfessionalServiceAreaAction(areaId, professionalId);
      setAreaFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) router.refresh();
    });
  };

  const updateScheduleDay = (
    dayOfWeek: number,
    patch: Partial<{ isAvailable: boolean; startTime: string; endTime: string }>
  ) => {
    setSchedule((prev) =>
      prev.map((row) => (row.dayOfWeek === dayOfWeek ? { ...row, ...patch } : row))
    );
  };

  const handleSaveSchedule = () => {
    setAvailFeedback(null);
    startTransition(async () => {
      const res = await saveProfessionalWeeklyAvailabilityAction({
        professionalId,
        schedule: schedule.map((s) => ({
          dayOfWeek: s.dayOfWeek,
          isAvailable: s.isAvailable,
          startTime: s.startTime,
          endTime: s.endTime,
        })),
      });
      setAvailFeedback({ ok: res.ok, msg: res.message });
      if (res.ok) router.refresh();
    });
  };

  return (
    <div className="space-y-8">
      {/* Operating Hubs & Approved Service Areas */}
      <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-slate-200 dark:border-[#2E343B] p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Operating Hubs &amp; Approved Coverage ({areas.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Operate across approved hubs in Port Harcourt, Lagos, and Abuja with neighbourhood-level matching.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddArea((prev) => !prev)}
            className="px-3.5 py-2 rounded-xl bg-[#E8590C] text-white text-xs font-bold hover:bg-[#E8590C] transition shadow-xs"
          >
            {showAddArea ? "Cancel" : "+ Add Service Location"}
          </button>
        </div>

        {areaFeedback && (
          <div
            className={`p-3 rounded-xl text-xs font-medium border ${
              areaFeedback.ok
                ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900"
                : "bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300"
            }`}
          >
            {areaFeedback.msg}
          </div>
        )}

        {showAddArea && (
          <form
            onSubmit={handleAddArea}
            className="p-4 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/60/40 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Operating City *
                </label>
                <SelectableWithOther
                  options={PILOT_CITIES}
                  value={areaCity}
                  onChange={(nextCity) => {
                    setAreaCity(nextCity);
                    setSelectedNeighbourhoodId("");
                  }}
                  otherLabel="Other (Enter city)"
                  customPlaceholder="Enter city (e.g. Enugu, Warri, Uyo)"
                  required
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Approved Neighbourhood ({cityNeighbourhoods.length} available)
                </label>
                <select
                  value={selectedNeighbourhoodId}
                  onChange={(e) => setSelectedNeighbourhoodId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                >
                  <option value="">-- Optional: Select Approved Neighbourhood --</option>
                  {cityNeighbourhoods.map((nb) => (
                    <option key={nb.id} value={nb.id}>
                      {nb.name} ({nb.lga})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  LGA / District Name (if no neighbourhood picked)
                </label>
                <input
                  type="text"
                  value={customLga}
                  onChange={(e) => setCustomLga(e.target.value)}
                  disabled={Boolean(selectedNeighbourhoodId)}
                  placeholder="e.g. Obio/Akpor, Ikeja, Maitama"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white disabled:bg-slate-100 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                  Coverage Radius (km)
                </label>
                <input
                  type="number"
                  min="1"
                  max="200"
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isPending}
                className="px-4 py-2 rounded-lg bg-[#E8590C] text-white text-xs font-bold hover:bg-[#E8590C] disabled:opacity-50"
              >
                {isPending ? "Adding..." : "Save Service Location"}
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2.5">
          <div className="p-3 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/60/40 text-xs flex items-center justify-between">
            <div>
              <span className="font-bold text-teal-900 block">
                Primary Base: {primaryCity}, {primaryState}
              </span>
              <span className="text-[11px] text-teal-700 dark:text-teal-400 mt-0.5 block">
                Used as your default city anchor for customer discovery.
              </span>
            </div>
          </div>

          {areas.map((a) => (
            <div
              key={a.id}
              className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                a.is_active
                  ? "border-slate-200 dark:border-[#2E343B] bg-slate-50 dark:bg-[#1F2328]"
                  : "border-slate-200 dark:border-[#2E343B] bg-slate-100 dark:bg-slate-800/70 opacity-75"
              }`}
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-slate-900 dark:text-white">
                    {a.neighbourhood ? `${a.neighbourhood} • ${a.lga_or_district}` : a.lga_or_district} ({a.city})
                  </span>
                  {a.is_primary && (
                    <span className="px-2 py-0.5 rounded bg-teal-100 text-[#E8590C] text-[10px] font-bold">
                      Primary Hub
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      a.is_active
                        ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                        : "bg-slate-200 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {a.is_active ? "Active" : "Paused"}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5 block">
                  {a.service_radius_km} km coverage radius
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {!a.is_primary && (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSetPrimary(a.id)}
                    className="px-2.5 py-1 rounded-lg border border-teal-200 dark:border-teal-800 text-[#E8590C] hover:bg-teal-50 dark:bg-teal-950/60 text-[11px] font-semibold"
                  >
                    Set Primary
                  </button>
                )}
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleToggleArea(a.id, !a.is_active)}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#1F2328] text-[11px] font-semibold"
                >
                  {a.is_active ? "Pause" : "Activate"}
                </button>
                {areas.length > 1 && (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleRemoveArea(a.id)}
                    className="px-2.5 py-1 rounded-lg border border-red-200 dark:border-red-800 text-red-600 hover:bg-red-50 dark:bg-red-950/60 text-[11px] font-semibold"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Weekly Working Schedule */}
      <div className="bg-white dark:bg-[#1F2328] rounded-2xl border border-slate-200 dark:border-[#2E343B] p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Working Hours &amp; Weekly Schedule
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Set the exact days and operating hours when customers can book you.
            </p>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={handleSaveSchedule}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50 transition shadow-xs"
          >
            {isPending ? "Saving Schedule..." : "Save Working Hours"}
          </button>
        </div>

        {availFeedback && (
          <div
            className={`p-3 rounded-xl text-xs font-medium border ${
              availFeedback.ok
                ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900"
                : "bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300"
            }`}
          >
            {availFeedback.msg}
          </div>
        )}

        <div className="divide-y divide-slate-100 border border-slate-200 dark:border-[#2E343B] rounded-xl overflow-hidden">
          {schedule.map((row) => (
            <div
              key={row.dayOfWeek}
              className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#1F2328] hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#1F2328]/70"
            >
              <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 dark:text-white cursor-pointer w-36">
                <input
                  type="checkbox"
                  checked={row.isAvailable}
                  onChange={(e) =>
                    updateScheduleDay(row.dayOfWeek, { isAvailable: e.target.checked })
                  }
                  className="h-4 w-4 rounded text-[#E8590C] focus:ring-[#E8590C] border-slate-300 dark:border-slate-700"
                />
                <span>{row.label}</span>
              </label>

              {row.isAvailable ? (
                <div className="flex items-center gap-2 text-xs">
                  <input
                    type="time"
                    value={row.startTime}
                    onChange={(e) =>
                      updateScheduleDay(row.dayOfWeek, { startTime: e.target.value })
                    }
                    className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                  />
                  <span className="text-slate-400">to</span>
                  <input
                    type="time"
                    value={row.endTime}
                    onChange={(e) =>
                      updateScheduleDay(row.dayOfWeek, { endTime: e.target.value })
                    }
                    className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1F2328] text-xs text-slate-900 dark:text-white"
                  />
                </div>
              ) : (
                <span className="text-[11px] text-slate-400 font-medium">
                  Day Off (Not Accepting Bookings)
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
