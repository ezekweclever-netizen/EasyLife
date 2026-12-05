import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getUserVerificationSummary } from "@/lib/verification/verification-service";

export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json(
      { ok: false, error: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const summary = await getUserVerificationSummary(auth.user.id);
  return NextResponse.json(
    { ok: true, ...summary },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
