import { NextRequest, NextResponse } from "next/server";
import { requirePrimaryRole } from "@/lib/auth/role-guard";
import { getProfessionalProfile } from "@/lib/supabase/pro";
import {
  deactivateProfessionalBankAccount,
  setDefaultProfessionalBankAccount,
} from "@/lib/finance";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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

  const { id } = await context.params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const action = String(body.action || "");
  if (action === "set_default") {
    const res = await setDefaultProfessionalBankAccount({
      professionalId: profile.id,
      userId: guard.user.id,
      bankAccountId: id,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === "remove") {
    const res = await deactivateProfessionalBankAccount({
      professionalId: profile.id,
      userId: guard.user.id,
      bankAccountId: id,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  return NextResponse.json({ error: "Action must be 'set_default' or 'remove'." }, { status: 400 });
}
