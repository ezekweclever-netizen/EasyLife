"use client";

import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  removeProCoverPhotoAction,
  uploadProCoverPhotoAction,
} from "@/app/actions/pro";

interface ProCoverPhotoUploaderProps {
  professionalId: string;
  currentCoverUrl?: string | null;
  businessName: string;
}

export function ProCoverPhotoUploader({
  professionalId,
  currentCoverUrl,
  businessName,
}: ProCoverPhotoUploaderProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(currentCoverUrl || null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    if (file.size > 4 * 1024 * 1024) {
      setErrorMsg("Cover photo must not exceed 4 MB.");
      return;
    }

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setErrorMsg("Please choose a JPG, PNG, or WebP image.");
      return;
    }

    const fd = new FormData();
    fd.append("professionalId", professionalId);
    fd.append("file", file);

    setIsPending(true);
    try {
      const res = await uploadProCoverPhotoAction(fd);
      if (!res.ok || !res.coverUrl) {
        setErrorMsg(res.error || "Could not upload cover photo.");
      } else {
        setCoverUrl(res.coverUrl);
        setSuccessMsg("Cover photo updated!");
        router.refresh();
      }
    } catch {
      setErrorMsg("Network error uploading cover photo.");
    } finally {
      setIsPending(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRemove = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsPending(true);
    try {
      const res = await removeProCoverPhotoAction(professionalId);
      if (!res.ok) {
        setErrorMsg(res.error || "Could not remove cover photo.");
      } else {
        setCoverUrl(null);
        setSuccessMsg("Cover photo removed.");
        router.refresh();
      }
    } catch {
      setErrorMsg("Network error removing cover photo.");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="relative h-32 sm:h-40 w-full bg-gradient-to-r from-[#1F2328] via-[#2B3038] to-[#3B2618] overflow-hidden">
        {coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={coverUrl}
            alt={`${businessName} cover photo`}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center px-4 text-center">
            <span className="text-xs font-semibold text-white/70">
              Add a cover photo to personalize your profile
            </span>
          </div>
        )}

        {isPending && (
          <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
            <span className="text-xs font-bold text-white">Uploading...</span>
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          disabled={isPending}
          className="hidden"
        />

        <div className="absolute bottom-2.5 right-2.5 flex items-center gap-2">
          <button
            type="button"
            disabled={isPending}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-black/70 hover:bg-black/85 text-white text-xs font-bold backdrop-blur-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            {coverUrl ? "Change Cover" : "Upload Cover"}
          </button>
          {coverUrl && (
            <button
              type="button"
              disabled={isPending}
              onClick={handleRemove}
              className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-red-600/85 hover:bg-red-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              Remove
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <p role="alert" className="px-4 text-xs font-semibold text-red-600 dark:text-red-400">
          {errorMsg}
        </p>
      )}
      {successMsg && (
        <p role="status" className="px-4 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          {successMsg}
        </p>
      )}
    </div>
  );
}
