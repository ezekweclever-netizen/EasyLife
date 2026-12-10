import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { paystackTransfersService } from "@/lib/payments/paystack-transfers-service";

export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const res = await paystackTransfersService.listNigerianBanks();
  if (!res.ok) {
    const status = res.errorCode === "PAYSTACK_NOT_CONFIGURED" ? 503 : 502;
    return NextResponse.json(
      {
        ok: false,
        mode: res.mode,
        errorCode: res.errorCode,
        error: res.error || "Unable to load Nigerian banks.",
      },
      { status }
    );
  }

  return NextResponse.json(
    { ok: true, mode: res.mode, banks: res.banks },
    { headers: { "Cache-Control": "no-store" } }
  );
}
