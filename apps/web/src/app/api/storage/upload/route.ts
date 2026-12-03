import { NextResponse, type NextRequest } from "next/server";
import type { StorageBucketId } from "@easylife/shared-types";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { storageService } from "@/lib/storage/storage-service";

export async function POST(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser();
    if (!auth?.user) {
      return NextResponse.json(
        { success: false, error: "Please sign in before uploading files." },
        { status: 401 }
      );
    }

    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const bucketId = formData.get("bucketId") as StorageBucketId | null;

    if (!file || !bucketId) {
      return NextResponse.json(
        { success: false, error: "Missing file or bucketId in upload request." },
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

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const sanitizedFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const randomSuffix = Math.random().toString(36).slice(2, 8);
    const uniqueName = `${Date.now()}_${randomSuffix}_${sanitizedFileName}`;
    const path = `${auth.user.id}/${uniqueName}`;

    const result = await storageService.uploadFile({
      bucketId,
      path,
      data: buffer,
      mimeType: file.type || "application/octet-stream",
      userId: auth.user.id,
      uploaderRole,
    });

    if (!result.success || !result.path) {
      return NextResponse.json(
        { success: false, error: result.error || "Upload failed." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      path: result.path,
      url: result.url,
      bucketId,
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : "Unexpected upload error.",
      },
      { status: 500 }
    );
  }
}
