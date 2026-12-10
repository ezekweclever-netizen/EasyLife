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
    return NextResponse.json({ error: res.error || "Unable to load Nigerian banks." }, { status: 502 });
  }

  return NextResponse.json({ ok: true, banks: res.banks });
}
