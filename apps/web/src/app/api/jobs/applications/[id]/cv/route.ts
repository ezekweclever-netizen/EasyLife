import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { storageService } from "@/lib/storage/storage-service";

interface ApplicationCvRecord {
  id: string;
  applicant_id: string;
  cv_storage_bucket: string | null;
  cv_storage_path: string | null;
  cv_file_name: string | null;
  vacancy?: {
    id: string;
    posted_by: string;
    employer_id: string | null;
    business_id: string | null;
    employer?: { user_id: string } | null;
    business?: { owner_id: string } | null;
  } | null;
}

/**
 * Authorized CV document viewer endpoint.
 * Strictly restricts private CV access to:
 *  1. The applicant who uploaded the CV
 *  2. The authorized employer / business owner for the associated vacancy
 *  3. Platform administrators
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: applicationId } = await context.params;
  if (!applicationId || !/^[0-9a-f-]{36}$/i.test(applicationId)) {
    return NextResponse.json(
      { ok: false, error: "Invalid job application identifier." },
      { status: 400 }
    );
  }

  const auth = await getAuthenticatedUser();
  if (!auth?.user) {
    return NextResponse.json(
      { ok: false, error: "Authentication required to view CV documents." },
      { status: 401 }
    );
  }

  const appRes = await supabaseAdminFetch<ApplicationCvRecord[]>(
    `/rest/v1/job_applications?id=eq.${applicationId}&select=id,applicant_id,cv_storage_bucket,cv_storage_path,cv_file_name,vacancy:job_vacancies(id,posted_by,employer_id,business_id,employer:employer_profiles(user_id),business:businesses(owner_id))&limit=1`
  );

  if (!appRes.ok || !Array.isArray(appRes.data) || !appRes.data[0]) {
    return NextResponse.json(
      { ok: false, error: "Job application not found." },
      { status: 404 }
    );
  }

  const record = appRes.data[0];
  if (!record.cv_storage_path || !record.cv_storage_bucket) {
    return NextResponse.json(
      { ok: false, error: "No uploaded CV document is attached to this application." },
      { status: 404 }
    );
  }

  // Strict authorization check
  const isApplicant = record.applicant_id === auth.user.id;
  const isVacancyPoster = record.vacancy?.posted_by === auth.user.id;
  const isEmployerOwner = record.vacancy?.employer?.user_id === auth.user.id;
  const isBusinessOwner = record.vacancy?.business?.owner_id === auth.user.id;

  let isAuthorized = isApplicant || isVacancyPoster || isEmployerOwner || isBusinessOwner;

  if (!isAuthorized) {
    const adminCheck = await verifyAdminSession();
    isAuthorized = adminCheck.ok;
  }

  if (!isAuthorized) {
    return NextResponse.json(
      { ok: false, error: "Forbidden: You are not authorized to access this applicant CV." },
      { status: 403 }
    );
  }

  const { signedUrl, error } = await storageService.createSignedUrl(
    "applicant-cvs",
    record.cv_storage_path,
    600 // 10-minute short-lived signed URL
  );

  if (error || !signedUrl) {
    return NextResponse.json(
      { ok: false, error: error || "Could not generate secure document link." },
      { status: 500 }
    );
  }

  const mode = request.nextUrl.searchParams.get("mode");
  if (mode === "json") {
    return NextResponse.json(
      {
        ok: true,
        url: signedUrl,
        fileName: record.cv_file_name || "applicant-cv.pdf",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.redirect(signedUrl, {
    status: 302,
    headers: { "Cache-Control": "no-store" },
  });
}
