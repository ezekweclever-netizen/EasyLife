import { NextResponse, type NextRequest } from "next/server";
import type { StorageBucketId } from "@easylife/shared-types";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { storageService } from "@/lib/storage/storage-service";

const ALLOWED_CLIENT_BUCKETS = new Set<StorageBucketId>([
  "booking-attachments",
  "message-attachments",
  "verification-documents",
  "avatars",
  "portfolio-media",
  "dispute-evidence",
  "maintenance-invoices",
  "catalogue-assets",
  "applicant-cvs",
]);

export async function POST(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser();
    if (!auth?.user) {
      return NextResponse.json(
        { success: false, error: "Please sign in before uploading files." },
        { status: 401 }
      );
    }

    const body = (await request.json()) as {
      bucketId?: StorageBucketId;
      fileName?: string;
      mimeType?: string;
      sizeBytes?: number;
    };

    const bucketId = body.bucketId;
    const rawFileName = String(body.fileName || "").trim();
    const mimeType = String(body.mimeType || "application/octet-stream").trim().toLowerCase();
    const sizeBytes = Number(body.sizeBytes || 0);

    if (!bucketId || !ALLOWED_CLIENT_BUCKETS.has(bucketId)) {
      return NextResponse.json(
        { success: false, error: "Unsupported storage bucket." },
        { status: 400 }
      );
    }

    if (!rawFileName || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
      return NextResponse.json(
        { success: false, error: "Valid file name and file size are required." },
        { status: 400 }
      );
    }

    let uploaderRole: "admin" | undefined;
    if (bucketId === "catalogue-assets") {
      const adminCheck = await verifyAdminSession();
      if (!adminCheck.ok) {
        return NextResponse.json(
          { success: false, error: "Forbidden: Administrator privileges required." },
          { status: 403 }
        );
      }
      uploaderRole = "admin";
    }

    const sanitizedFileName = rawFileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const randomSuffix = Math.random().toString(36).slice(2, 8);
    const uniqueName = `${Date.now()}_${randomSuffix}_${sanitizedFileName}`;
    const path = `${auth.user.id}/${uniqueName}`;

    const result = await storageService.createSignedUploadUrl({
      bucketId,
      path,
      fileName: sanitizedFileName,
      mimeType,
      sizeBytes,
      userId: auth.user.id,
      uploaderRole,
      upsert: true,
    });

    if (!result.success || !result.signedUrl || !result.path) {
      return NextResponse.json(
        { success: false, error: result.error || "Could not prepare upload." },
        { status: 400 }
      );
    }

    const isPublicBucket =
      bucketId === "portfolio-media" ||
      bucketId === "avatars" ||
      bucketId === "catalogue-assets";

    return NextResponse.json({
      success: true,
      signedUrl: result.signedUrl,
      token: result.token,
      path: result.path,
      publicUrl: isPublicBucket
        ? storageService.getPublicUrl(bucketId, result.path)
        : undefined,
      bucketId,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Failed to prepare file upload.",
      },
      { status: 500 }
    );
  }
}
