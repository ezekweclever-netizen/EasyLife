/**
 * EasyLife Supabase Storage Service
 * 
 * Strict compliance:
 * - Public vs Private access separation
 *   - Public: 'avatars', 'portfolio-media'
 *   - Private: 'booking-attachments', 'verification-documents', 'maintenance-invoices', 'service-request-media'
 * - Server-side signed URLs for private asset access
 * - Input validation against file types and size quotas
 */

import { StorageBucketId, UserRole } from "@easylife/shared-types";
import { getSupabasePublicConfig } from "@/lib/supabase/rest";
import { getSupabaseAdminKey } from "@/lib/supabase/admin";
import {
  STORAGE_BUCKET_RULES,
  validateStorageUpload,
} from "@/lib/security/file-validation";

export interface StorageUploadOptions {
  bucketId: StorageBucketId;
  path: string;
  data: Buffer | Uint8Array;
  mimeType: string;
  userId: string;
  uploaderRole?: UserRole;
  upsert?: boolean;
}

export interface StorageUploadResult {
  success: boolean;
  path?: string;
  url?: string;
  isPublic?: boolean;
  error?: string;
}

export class StorageService {
  /**
   * Checks if a bucket is marked public
   */
  isPublic(bucketId: StorageBucketId): boolean {
    return STORAGE_BUCKET_RULES[bucketId]?.isPublic ?? false;
  }

  /**
   * Generates public CDN URL for public buckets
   */
  getPublicUrl(bucketId: StorageBucketId, path: string): string {
    const config = getSupabasePublicConfig();
    const cleanPath = path.startsWith("/") ? path.slice(1) : path;
    const baseUrl = config?.url || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    return `${baseUrl}/storage/v1/object/public/${bucketId}/${cleanPath}`;
  }

  /**
   * Generates a time-limited signed URL for private bucket objects
   */
  async createSignedUrl(
    bucketId: StorageBucketId,
    path: string,
    expiresInSeconds: number = 3600
  ): Promise<{ signedUrl: string | null; error?: string }> {
    const config = getSupabasePublicConfig();
    const adminKey = getSupabaseAdminKey();

    if (!config || !adminKey) {
      return {
        signedUrl: null,
        error: "Supabase configuration or admin key is missing.",
      };
    }

    const cleanPath = path.startsWith("/") ? path.slice(1) : path;
    const signUrl = `${config.url}/storage/v1/object/sign/${bucketId}/${cleanPath}`;

    try {
      const res = await fetch(signUrl, {
        method: "POST",
        headers: {
          apikey: adminKey,
          Authorization: `Bearer ${adminKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ expiresIn: expiresInSeconds }),
      });

      if (!res.ok) {
        const errText = await res.text();
        return {
          signedUrl: null,
          error: `Storage sign failed (${res.status}): ${errText}`,
        };
      }

      const json = await res.json();
      if (!json.signedURL) {
        return { signedUrl: null, error: "Missing signedURL in response." };
      }

      // Supabase returns relative or absolute path; ensure full URL
      const relative = json.signedURL.startsWith("/")
        ? json.signedURL
        : `/${json.signedURL}`;
      const fullUrl = `${config.url}/storage/v1${relative}`;

      return { signedUrl: fullUrl };
    } catch (err: any) {
      return { signedUrl: null, error: err.message };
    }
  }

  /**
   * Generates a short-lived signed upload URL for direct browser-to-Supabase Storage uploads.
   * Enforces full file type, extension, size, and user-folder ownership validation before signing.
   */
  async createSignedUploadUrl(options: {
    bucketId: StorageBucketId;
    path: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    userId: string;
    uploaderRole?: UserRole;
    upsert?: boolean;
  }): Promise<{
    success: boolean;
    signedUrl?: string;
    token?: string;
    path?: string;
    error?: string;
  }> {
    const {
      bucketId,
      path,
      fileName,
      mimeType,
      sizeBytes,
      userId,
      uploaderRole,
      upsert = true,
    } = options;

    const validation = validateStorageUpload({
      bucketId,
      storagePath: path,
      fileName,
      mimeType,
      sizeBytes,
      uploaderUserId: userId,
      uploaderRole,
    });

    if (!validation.valid) {
      return {
        success: false,
        error: validation.reason || "File validation failed.",
      };
    }

    const config = getSupabasePublicConfig();
    const adminKey = getSupabaseAdminKey();

    if (!config || !adminKey) {
      return {
        success: false,
        error: "Supabase storage configuration is missing.",
      };
    }

    const cleanPath = path.startsWith("/") ? path.slice(1) : path;
    const signUploadUrl = `${config.url}/storage/v1/object/upload/sign/${bucketId}/${cleanPath}`;

    try {
      const res = await fetch(signUploadUrl, {
        method: "POST",
        headers: {
          apikey: adminKey,
          Authorization: `Bearer ${adminKey}`,
          "Content-Type": "application/json",
          "x-upsert": upsert ? "true" : "false",
        },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        const errText = await res.text();
        return {
          success: false,
          error: `Could not prepare upload URL (${res.status}): ${errText}`,
        };
      }

      const json = (await res.json()) as { url?: string; token?: string };
      if (!json.url) {
        return {
          success: false,
          error: "Storage server did not return a signed upload URL.",
        };
      }

      const relative = json.url.startsWith("/") ? json.url : `/${json.url}`;
      const fullUrl = relative.startsWith("/storage/v1")
        ? `${config.url}${relative}`
        : `${config.url}/storage/v1${relative}`;

      return {
        success: true,
        signedUrl: fullUrl,
        token: json.token,
        path: cleanPath,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to initialize upload.";
      return {
        success: false,
        error: msg,
      };
    }
  }

  /**
   * Uploads file binary to specified bucket with ownership and validation check
   */
  async uploadFile(options: StorageUploadOptions): Promise<StorageUploadResult> {
    const {
      bucketId,
      path,
      data,
      mimeType,
      userId,
      uploaderRole,
      upsert = true,
    } = options;

    // 1. Validation check
    const fileName = path.split("/").pop() || "file";
    const validation = validateStorageUpload({
      bucketId,
      storagePath: path,
      fileName,
      mimeType,
      sizeBytes: data.byteLength,
      uploaderUserId: userId,
      uploaderRole,
    });

    if (!validation.valid) {
      return {
        success: false,
        error: validation.reason || "File validation failed.",
      };
    }

    const config = getSupabasePublicConfig();
    const adminKey = getSupabaseAdminKey();

    if (!config || !adminKey) {
      return {
        success: false,
        error: "Supabase admin key or URL is unconfigured.",
      };
    }

    const cleanPath = path.startsWith("/") ? path.slice(1) : path;
    const uploadUrl = `${config.url}/storage/v1/object/${bucketId}/${cleanPath}`;

    try {
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          apikey: adminKey,
          Authorization: `Bearer ${adminKey}`,
          "Content-Type": mimeType,
          "x-upsert": upsert ? "true" : "false",
        },
        body: data as unknown as BodyInit,
      });

      if (!res.ok) {
        const errText = await res.text();
        return {
          success: false,
          error: `Storage upload failed (${res.status}): ${errText}`,
        };
      }

      const isPub = this.isPublic(bucketId);
      const url = isPub ? this.getPublicUrl(bucketId, cleanPath) : undefined;

      return {
        success: true,
        path: cleanPath,
        url,
        isPublic: isPub,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err.message,
      };
    }
  }

  /**
   * Deletes a file from bucket
   */
  async deleteFile(
    bucketId: StorageBucketId,
    path: string
  ): Promise<{ success: boolean; error?: string }> {
    const config = getSupabasePublicConfig();
    const adminKey = getSupabaseAdminKey();

    if (!config || !adminKey) {
      return { success: false, error: "Missing storage configuration." };
    }

    const cleanPath = path.startsWith("/") ? path.slice(1) : path;
    const deleteUrl = `${config.url}/storage/v1/object/${bucketId}/${cleanPath}`;

    try {
      const res = await fetch(deleteUrl, {
        method: "DELETE",
        headers: {
          apikey: adminKey,
          Authorization: `Bearer ${adminKey}`,
        },
      });

      return { success: res.ok };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }
}

export const storageService = new StorageService();
