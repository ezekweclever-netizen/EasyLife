import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";
import { storageService } from "@/lib/storage/storage-service";
import type { StorageBucketId } from "@easylife/shared-types";

interface AttachmentRow {
  id: string;
  booking_id: string;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Authorized booking attachment media endpoint.
 * Enforces Supabase RLS (`can_access_booking`) under the caller's session token
 * before redirecting to a short-lived signed storage URL.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!id || !UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: "Invalid attachment ID." }, { status: 400 });
  }

  const auth = await getAuthenticatedUser();
  if (!auth?.user) {
    return NextResponse.json({ ok: false, error: "Authentication required." }, { status: 401 });
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return NextResponse.json({ ok: false, error: "Storage configuration missing." }, { status: 500 });
  }

  // Query under the caller's JWT so RLS `booking_attachments_select_authorized` enforces access!
  let att: AttachmentRow | null = null;
  const userRes = await supabaseFetch<AttachmentRow[]>(
    config,
    `/rest/v1/booking_attachments?id=eq.${encodeURIComponent(id)}&select=id,booking_id,storage_bucket,storage_path,file_name,mime_type&limit=1`,
    { accessToken: auth.accessToken }
  );

  if (userRes.ok && Array.isArray(userRes.data) && userRes.data[0]) {
    att = userRes.data[0];
  } else {
    const adminCheck = await verifyAdminSession();
    if (adminCheck.ok) {
      const { supabaseAdminFetch } = await import("@/lib/supabase/admin");
      const adminRes = await supabaseAdminFetch<AttachmentRow[]>(
        `/rest/v1/booking_attachments?id=eq.${encodeURIComponent(id)}&select=id,booking_id,storage_bucket,storage_path,file_name,mime_type&limit=1`
      );
      if (adminRes.ok && Array.isArray(adminRes.data) && adminRes.data[0]) {
        att = adminRes.data[0];
      }
    }
  }

  if (!att) {
    return NextResponse.json(
      { ok: false, error: "Attachment not found or access denied." },
      { status: 404 }
    );
  }

  const bucketId = (att.storage_bucket || "booking-attachments") as StorageBucketId;
  if (storageService.isPublic(bucketId)) {
    return NextResponse.redirect(storageService.getPublicUrl(bucketId, att.storage_path), {
      status: 302,
      headers: { "Cache-Control": "private, max-age=300" },
    });
  }

  const { signedUrl, error } = await storageService.createSignedUrl(
    bucketId,
    att.storage_path,
    3600
  );

  if (error || !signedUrl) {
    return NextResponse.json(
      { ok: false, error: error || "Could not sign attachment URL." },
      { status: 500 }
    );
  }

  return NextResponse.redirect(signedUrl, {
    status: 302,
    headers: { "Cache-Control": "private, max-age=300" },
  });
}
