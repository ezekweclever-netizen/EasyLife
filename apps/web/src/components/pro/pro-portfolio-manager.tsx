"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  removeProPortfolioPhotoAction,
  uploadProPortfolioPhotoAction,
} from "@/app/actions/pro";

interface ProPortfolioManagerProps {
  professionalId: string;
  initialPhotos?: string[] | null;
}

export function ProPortfolioManager({
  professionalId,
  initialPhotos,
}: ProPortfolioManagerProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<string[]>(
    Array.isArray(initialPhotos) ? initialPhotos.filter(Boolean) : []
  );
  const [isPending, setIsPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    if (file.size > 4 * 1024 * 1024) {
      setErrorMsg("Portfolio photo must not exceed 4 MB.");
      return;
    }

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setErrorMsg("Only JPG, PNG, and WebP images are supported.");
      return;
    }

    const fd = new FormData();
    fd.append("professionalId", professionalId);
    fd.append("file", file);

    setIsPending(true);
    try {
      const res = await uploadProPortfolioPhotoAction(fd);
      if (!res.ok || !res.photos) {
        setErrorMsg(res.error || "Could not upload portfolio photo.");
      } else {
        setPhotos(res.photos);
        setSuccessMsg("Portfolio photo added to your public profile.");
        router.refresh();
      }
    } catch {
      setErrorMsg("Network error uploading portfolio photo.");
    } finally {
      setIsPending(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRemove = async (photoUrl: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsPending(true);
    try {
      const res = await removeProPortfolioPhotoAction(professionalId, photoUrl);
      if (!res.ok || !res.photos) {
        setErrorMsg(res.error || "Could not remove portfolio photo.");
      } else {
        setPhotos(res.photos);
        setSuccessMsg("Portfolio photo removed.");
        router.refresh();
      }
    } catch {
      setErrorMsg("Network error removing portfolio photo.");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <section className="bg-white dark:bg-[#1F2328] rounded-2xl border border-slate-200 dark:border-[#2E343B] p-5 sm:p-6 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
            Work Portfolio Photos ({photos.length}/8)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Showcase real completed projects, designs, installations, or deliverables on your public EasyLife profile.
          </p>
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleUpload}
            disabled={isPending || photos.length >= 8}
            className="hidden"
          />
          <button
            type="button"
            disabled={isPending || photos.length >= 8}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#E8590C] text-white text-xs font-bold hover:bg-[#C84A06] disabled:opacity-50 transition cursor-pointer"
          >
            {isPending ? "Uploading..." : "+ Add Portfolio Photo"}
          </button>
        </div>
      </div>

      {errorMsg && (
        <p
          role="alert"
          className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300"
        >
          {errorMsg}
        </p>
      )}
      {successMsg && (
        <p
          role="status"
          className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
        >
          {successMsg}
        </p>
      )}

      {photos.length === 0 ? (
        <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 text-center space-y-1.5">
          <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
            No portfolio photos uploaded yet
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Upload JPG, PNG, or WebP photos (up to 4 MB each) of your real work so customers can verify your craftsmanship and past results.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {photos.map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              className="group relative rounded-xl overflow-hidden border border-slate-200 dark:border-[#2E343B] bg-slate-100 dark:bg-slate-900 aspect-4/3"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt={`Work portfolio sample ${idx + 1}`}
                className="w-full h-full object-cover"
              />
              <button
                type="button"
                disabled={isPending}
                onClick={() => handleRemove(url)}
                className="absolute top-2 right-2 px-2 py-1 rounded-lg bg-black/75 hover:bg-red-600 text-white text-[10px] font-bold transition cursor-pointer disabled:opacity-50"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
