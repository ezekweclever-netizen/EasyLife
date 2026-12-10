import { NextRequest, NextResponse } from "next/server";
import { requirePrimaryRole } from "@/lib/auth/role-guard";
import { getProfessionalProfile } from "@/lib/supabase/pro";
import { requestVerifiedProWithdrawal } from "@/lib/finance";

export async function POST(req: NextRequest) {
  const guard = await requirePrimaryRole(["professional"]);
  if (!guard.ok) {
    return NextResponse.json(
      { error: "Professional authentication required." },
      { status: guard.reason === "unauthenticated" ? 401 : 403 }
    );
  }

  const profile = await getProfessionalProfile(guard.user.id, guard.accessToken);
  if (!profile) {
    return NextResponse.json({ error: "Professional profile not found." }, { status: 404 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const result = await requestVerifiedProWithdrawal({
    professionalId: profile.id,
    userId: guard.user.id,
    bankAccountId: String(body.bankAccountId || ""),
    amountNaira: Number(body.amountNaira || 0),
    notes: typeof body.notes === "string" ? body.notes : undefined,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }

  return NextResponse.json(result, { status: 201 });
}
