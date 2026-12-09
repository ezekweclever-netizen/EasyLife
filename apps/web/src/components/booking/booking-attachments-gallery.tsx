"use client";

import React, { useState } from "react";

export interface BookingAttachmentDisplayItem {
  id: string;
  file_name: string;
  mime_type?: string | null;
  file_size_bytes?: number | null;
  storage_bucket?: string;
  storage_path?: string;
  signed_url?: string | null;
  attachment_stage?: string | null;
}

interface BookingAttachmentsGalleryProps {
  attachments?: BookingAttachmentDisplayItem[] | null;
  serviceImageUrl?: string | null;
  serviceName?: string | null;
  variant?: "compact" | "full";
  title?: string;
}

function isImageAttachment(att: BookingAttachmentDisplayItem): boolean {
  const mime = (att.mime_type || "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  const ext = (att.file_name || "").toLowerCase().split(".").pop() || "";
  return ["jpg", "jpeg", "png", "webp", "gif", "heic", "avif"].includes(ext);
}

function resolveAttachmentSrc(att: BookingAttachmentDisplayItem): string {
  return att.signed_url || `/api/bookings/attachments/${encodeURIComponent(att.id)}`;
}

export function BookingAttachmentsGallery({
  attachments,
  serviceImageUrl,
  serviceName,
  variant = "full",
  title = "Uploaded Service Photos & Files",
}: BookingAttachmentsGalleryProps) {
  const [lightboxItem, setLightboxItem] = useState<{ src: string; name: string } | null>(null);
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});

  const items = Array.isArray(attachments) ? attachments : [];
  const imageItems = items.filter(isImageAttachment);
  const fileItems = items.filter((a) => !isImageAttachment(a));

  if (items.length === 0 && !serviceImageUrl) {
    return null;
  }

  if (variant === "compact") {
    const visibleImages = imageItems.slice(0, 4);
    const overflowCount = Math.max(0, imageItems.length - 4);

    if (visibleImages.length === 0 && serviceImageUrl) {
      return (
        <div className="flex items-center gap-2.5 pt-1">
          <div className="w-12 h-12 rounded-xl overflow-hidden border border-[#E6E0D8] dark:border-[#2E343B] bg-slate-100 dark:bg-slate-800 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={serviceImageUrl}
              alt={serviceName || "Requested service"}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          </div>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
            {serviceName || "Service photo attached"}
          </span>
        </div>
      );
    }

    if (visibleImages.length === 0 && fileItems.length > 0) {
      return (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {fileItems.slice(0, 2).map((f) => (
            <a
              key={f.id}
              href={`/api/bookings/attachments/${encodeURIComponent(f.id)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:text-[#E8590C] truncate max-w-[180px]"
            >
              <span aria-hidden="true">📎</span>
              <span className="truncate">{f.file_name}</span>
            </a>
          ))}
        </div>
      );
    }

    return (
      <>
        <div className="space-y-1.5 pt-1">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Service Photos ({imageItems.length})
          </p>
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            {visibleImages.map((att, idx) => {
              const src = resolveAttachmentSrc(att);
              const isLastOverflow = idx === 3 && overflowCount > 0;
              return (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => setLightboxItem({ src, name: att.file_name })}
                  aria-label={`View uploaded photo ${att.file_name}`}
                  className="relative w-16 h-16 rounded-xl overflow-hidden border border-[#E6E0D8] dark:border-[#2E343B] bg-slate-100 dark:bg-slate-800 shrink-0 hover:ring-2 hover:ring-[#E8590C] transition cursor-pointer"
                >
                  {brokenIds[att.id] ? (
                    <span className="w-full h-full flex items-center justify-center text-[10px] font-bold text-slate-500 px-1 text-center">
                      Photo
                    </span>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={src}
                      alt={att.file_name}
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        const fallback = `/api/bookings/attachments/${encodeURIComponent(att.id)}`;
                        if (e.currentTarget.src !== window.location.origin + fallback) {
                          e.currentTarget.src = fallback;
                        } else {
                          setBrokenIds((prev) => ({ ...prev, [att.id]: true }));
                        }
                      }}
                      className="w-full h-full object-cover"
                    />
                  )}
                  {isLastOverflow && (
                    <span className="absolute inset-0 bg-black/55 text-white text-xs font-extrabold flex items-center justify-center">
                      +{overflowCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {lightboxItem && (
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setLightboxItem(null)}
            role="dialog"
            aria-modal="true"
            aria-label={lightboxItem.name}
          >
            <div
              className="relative max-w-3xl w-full max-h-[90dvh] flex flex-col items-center gap-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-full flex items-center justify-between gap-2 text-white">
                <span className="text-xs sm:text-sm font-semibold truncate">
                  {lightboxItem.name}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={lightboxItem.src}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold text-white"
                  >
                    Open Full Size
                  </a>
                  <button
                    type="button"
                    onClick={() => setLightboxItem(null)}
                    aria-label="Close photo preview"
                    className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white font-bold flex items-center justify-center cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightboxItem.src}
                alt={lightboxItem.name}
                className="max-h-[78dvh] max-w-full rounded-2xl object-contain bg-black/40 shadow-2xl"
              />
            </div>
          </div>
        )}
      </>
    );
  }

  // Full gallery variant (Booking Details / Pro Job Details)
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
          {title} ({items.length || (serviceImageUrl ? 1 : 0)})
        </h3>
      </div>

      {imageItems.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {imageItems.map((att) => {
            const src = resolveAttachmentSrc(att);
            return (
              <div
                key={att.id}
                className="group rounded-2xl overflow-hidden border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setLightboxItem({ src, name: att.file_name })}
                  className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800 cursor-pointer"
                  aria-label={`Inspect ${att.file_name}`}
                >
                  {brokenIds[att.id] ? (
                    <div className="w-full h-full flex items-center justify-center text-xs font-semibold text-slate-500 p-3 text-center">
                      Unable to preview image
                    </div>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={src}
                      alt={att.file_name}
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        const fallback = `/api/bookings/attachments/${encodeURIComponent(att.id)}`;
                        if (e.currentTarget.src !== window.location.origin + fallback) {
                          e.currentTarget.src = fallback;
                        } else {
                          setBrokenIds((prev) => ({ ...prev, [att.id]: true }));
                        }
                      }}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  )}
                </button>
                <div className="px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {att.file_name}
                  </span>
                  <a
                    href={`/api/bookings/attachments/${encodeURIComponent(att.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#E8590C] font-bold hover:underline shrink-0"
                  >
                    Open
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {imageItems.length === 0 && serviceImageUrl && (
        <div className="rounded-2xl overflow-hidden border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] max-w-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={serviceImageUrl}
            alt={serviceName || "Requested service"}
            loading="lazy"
            decoding="async"
            className="w-full aspect-[16/10] object-cover"
          />
          {serviceName && (
            <p className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
              {serviceName}
            </p>
          )}
        </div>
      )}

      {fileItems.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {fileItems.map((att) => (
            <a
              key={att.id}
              href={`/api/bookings/attachments/${encodeURIComponent(att.id)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#16191D] hover:border-[#E8590C] transition-colors text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 dark:text-white truncate">
                  📎 {att.file_name}
                </p>
                {att.file_size_bytes ? (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {Math.max(1, Math.round(att.file_size_bytes / 1024))} KB
                  </p>
                ) : null}
              </div>
              <span className="text-[#E8590C] font-bold shrink-0">View →</span>
            </a>
          ))}
        </div>
      )}

      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxItem(null)}
          role="dialog"
          aria-modal="true"
          aria-label={lightboxItem.name}
        >
          <div
            className="relative max-w-3xl w-full max-h-[90dvh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between gap-2 text-white">
              <span className="text-xs sm:text-sm font-semibold truncate">
                {lightboxItem.name}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={lightboxItem.src}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold text-white"
                >
                  Open Full Size
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxItem(null)}
                  aria-label="Close photo preview"
                  className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white font-bold flex items-center justify-center cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxItem.src}
              alt={lightboxItem.name}
              className="max-h-[78dvh] max-w-full rounded-2xl object-contain bg-black/40 shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
