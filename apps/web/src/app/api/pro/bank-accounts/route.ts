import { NextRequest, NextResponse } from "next/server";
import { requirePrimaryRole } from "@/lib/auth/role-guard";
import { getProfessionalProfile } from "@/lib/supabase/pro";
import {
  addAndVerifyProfessionalBankAccount,
  getWithdrawalPolicy,
  listProfessionalBankAccounts,
} from "@/lib/finance";

export async function GET() {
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

  const [bankAccounts, policy] = await Promise.all([
    listProfessionalBankAccounts(profile.id),
    getWithdrawalPolicy(),
  ]);

  return NextResponse.json(
    { ok: true, bankAccounts, policy },
    { headers: { "Cache-Control": "no-store" } }
  );
}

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

  const result = await addAndVerifyProfessionalBankAccount({
    professionalId: profile.id,
    userId: guard.user.id,
    bankCode: String(body.bankCode || ""),
    bankName: String(body.bankName || ""),
    accountNumber: String(body.accountNumber || ""),
    makeDefault: body.makeDefault !== false,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: result.status });
  }

  return NextResponse.json(result, { status: 201 });
}
