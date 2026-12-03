"use client";

import type { StorageBucketId } from "@easylife/shared-types";

export interface PreparedAttachment {
  id: string;
  name: string;
  originalSize: number;
  size: number;
  type: string;
  file: File;
  status: "ready" | "optimizing" | "uploading" | "uploaded" | "error";
  progress: number;
  storagePath?: string;
  storageBucket?: StorageBucketId;
  error?: string;
}

export interface UploadedAttachmentPayload {
  storage_bucket: StorageBucketId;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  public_url?: string;
}

const COMPRESSIBLE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_DIMENSION_PX = 1600;
const SKIP_COMPRESSION_THRESHOLD_BYTES = 280 * 1024; // 280 KB
const TARGET_QUALITY = 0.82;

function replaceFileExtension(fileName: string, newExt: string): string {
  const cleaned = fileName.replace(/\.[^.]+$/, "");
  return `${cleaned}.${newExt}`;
}

/**
 * Compresses and resizes browser image files using Canvas to dramatically speed up
 * mobile and desktop uploads without losing visual clarity for trade diagnostics.
 * Leaves PDFs and already-small images untouched.
 */
export async function optimizeImageForUpload(file: File): Promise<File> {
  const mime = (file.type || "").toLowerCase();
  if (!COMPRESSIBLE_IMAGE_TYPES.has(mime)) {
    return file;
  }
  if (file.size <= SKIP_COMPRESSION_THRESHOLD_BYTES) {
    return file;
  }
  if (typeof window === "undefined" || typeof document === "undefined") {
    return file;
  }

  let objectUrl: string | null = null;
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = objectUrl!;
    });

    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) return file;

    let targetW = w;
    let targetH = h;
    if (w > MAX_DIMENSION_PX || h > MAX_DIMENSION_PX) {
      const ratio = Math.min(MAX_DIMENSION_PX / w, MAX_DIMENSION_PX / h);
      targetW = Math.max(1, Math.round(w * ratio));
      targetH = Math.max(1, Math.round(h * ratio));
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Prefer WebP when supported, else JPEG for smallest payload
    const outputMime = mime === "image/webp" ? "image/webp" : "image/jpeg";
    const outputExt = outputMime === "image/webp" ? "webp" : "jpg";

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), outputMime, TARGET_QUALITY);
    });

    if (!blob || blob.size <= 0 || blob.size >= file.size) {
      return file;
    }

    return new File([blob], replaceFileExtension(file.name, outputExt), {
      type: outputMime,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

function uploadBlobWithProgress(
  url: string,
  file: File,
  onProgress: (percent: number) => void,
  timeoutMs = 30000
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    xhr.timeout = timeoutMs;
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.setRequestHeader("x-upsert", "true");

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new Error(`Storage upload failed (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error("Network error during direct file upload."));
    xhr.ontimeout = () => reject(new Error("Upload timed out. Please check your connection."));

    xhr.send(file);
  });
}

async function uploadViaFallbackApi(
  bucketId: StorageBucketId,
  file: File
): Promise<{ path: string; url?: string }> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("bucketId", bucketId);

  const res = await fetch("/api/storage/upload", {
    method: "POST",
    body: formData,
    signal: AbortSignal.timeout(30000),
  });

  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    path?: string;
    url?: string;
    error?: string;
  };

  if (!res.ok || !json.success || !json.path) {
    throw new Error(json.error || `Fallback upload failed (HTTP ${res.status}).`);
  }

  return { path: json.path, url: json.url };
}

/**
 * Uploads a single file directly to Supabase Storage via a signed upload URL with progress
 * tracking, one automatic retry on transient failure, and server-side multipart fallback.
 */
export async function uploadSingleAttachment(options: {
  bucketId: StorageBucketId;
  file: File;
  onProgress?: (percent: number) => void;
}): Promise<UploadedAttachmentPayload> {
  const { bucketId, file, onProgress } = options;
  const mimeType = file.type || "application/octet-stream";

  // Attempt direct signed upload (up to 2 tries)
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      onProgress?.(attempt === 1 ? 8 : 15);
      const signRes = await fetch("/api/storage/signed-upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bucketId,
          fileName: file.name,
          mimeType,
          sizeBytes: file.size,
        }),
        signal: AbortSignal.timeout(15000),
      });

      const signJson = (await signRes.json().catch(() => ({}))) as {
        success?: boolean;
        signedUrl?: string;
        path?: string;
        publicUrl?: string;
        error?: string;
      };

      if (!signRes.ok || !signJson.success || !signJson.signedUrl || !signJson.path) {
        // Non-retryable validation or auth errors (400/401/403) should surface immediately
        if (signRes.status === 400 || signRes.status === 401 || signRes.status === 403) {
          throw new Error(signJson.error || "File validation or authentication failed.");
        }
        throw new Error(signJson.error || `Could not initialize upload (HTTP ${signRes.status}).`);
      }

      await uploadBlobWithProgress(
        signJson.signedUrl,
        file,
        (pct) => onProgress?.(pct),
        30000
      );

      return {
        storage_bucket: bucketId,
        storage_path: signJson.path,
        file_name: file.name,
        mime_type: mimeType,
        file_size_bytes: file.size,
        public_url: signJson.publicUrl,
      };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error("Upload failed.");
      const msg = lastError.message.toLowerCase();
      if (
        msg.includes("sign in") ||
        msg.includes("not permitted") ||
        msg.includes("exceeds maximum") ||
        msg.includes("forbidden")
      ) {
        throw lastError;
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 600));
      }
    }
  }

  // Fallback to server-side multipart API route (useful if client CORS/firewall blocks direct Storage PUT)
  if (file.size <= 4 * 1024 * 1024) {
    onProgress?.(40);
    const fallback = await uploadViaFallbackApi(bucketId, file);
    onProgress?.(100);
    return {
      storage_bucket: bucketId,
      storage_path: fallback.path,
      file_name: file.name,
      mime_type: mimeType,
      file_size_bytes: file.size,
      public_url: fallback.url,
    };
  }

  throw lastError || new Error(`Failed to upload "${file.name}". Please retry.`);
}
