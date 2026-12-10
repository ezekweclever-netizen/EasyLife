import { NextRequest, NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/auth/admin-guard";
import {
  adminUpdateVerificationPricing,
  getVerificationPricingConfigs,
  isValidVerificationCategory,
} from "@/lib/verification/verification-service";

export async function GET() {
  const perm = await requireAdminPermission("verifications", "read");
  if (!perm.ok) {
    return NextResponse.json({ ok: false, error: perm.message }, { status: perm.status });
  }

  const configs = await getVerificationPricingConfigs();
  return NextResponse.json(
    { ok: true, configs },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(req: NextRequest) {
  const perm = await requireAdminPermission("verifications", "edit");
  if (!perm.ok) {
    return NextResponse.json({ ok: false, error: perm.message }, { status: perm.status });
  }
  const adminCheck = perm.admin;

  let body: {
    category?: string;
    priceNaira?: number;
    validityMonths?: number;
    isEnabled?: boolean;
    description?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  if (!isValidVerificationCategory(body.category)) {
    return NextResponse.json(
      { ok: false, error: "Valid category (professional, business, employer) is required." },
      { status: 400 }
    );
  }

  const res = await adminUpdateVerificationPricing({
    category: body.category,
    priceNaira: typeof body.priceNaira === "number" ? body.priceNaira : undefined,
    validityMonths: typeof body.validityMonths === "number" ? body.validityMonths : undefined,
    isEnabled: typeof body.isEnabled === "boolean" ? body.isEnabled : undefined,
    description: typeof body.description === "string" ? body.description : undefined,
    adminUserId: adminCheck.user.id,
  });

  return NextResponse.json(res, { status: res.ok ? 200 : 400 });
}
