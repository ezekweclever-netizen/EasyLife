import { NextRequest, NextResponse } from "next/server";
import { requirePrimaryRole } from "@/lib/auth/role-guard";
import { paystackTransfersService } from "@/lib/payments/paystack-transfers-service";

export async function POST(req: NextRequest) {
  const guard = await requirePrimaryRole(["professional"]);
  if (!guard.ok) {
    return NextResponse.json(
      { error: "Professional authentication required." },
      { status: guard.reason === "unauthenticated" ? 401 : 403 }
    );
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const res = await paystackTransfersService.resolveNigerianBankAccount({
    accountNumber: String(body.accountNumber || ""),
    bankCode: String(body.bankCode || ""),
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error || "Account verification failed." }, { status: 422 });
  }

  return NextResponse.json(res);
}
