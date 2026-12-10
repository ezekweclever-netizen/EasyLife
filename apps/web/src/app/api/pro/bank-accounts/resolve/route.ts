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
    bypassCache: body.bypassCache === true,
  });

  if (!res.ok) {
    const status =
      res.errorCode === "PAYSTACK_NOT_CONFIGURED"
        ? 503
        : res.errorCode === "TEST_MODE_RATE_LIMIT"
          ? 429
          : res.errorCode === "INVALID_FORMAT"
            ? 400
            : 422;
    return NextResponse.json(
      {
        ok: false,
        mode: res.mode,
        errorCode: res.errorCode,
        error: res.error || "Account verification failed.",
      },
      { status }
    );
  }

  return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
}
