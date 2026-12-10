import { NextResponse } from "next/server";
import { getPublicRevenueStreamStatuses } from "@/lib/finance";

export const dynamic = "force-dynamic";

/**
 * Public operational availability endpoint for EasyLife revenue streams.
 * Exposes ONLY operational enablement flags and user-facing disabled notices
 * (never exposes administrator IDs, emails, reasons, or audit history).
 */
export async function GET() {
  const streams = await getPublicRevenueStreamStatuses();
  return NextResponse.json(
    { ok: true, streams },
    { headers: { "Cache-Control": "no-store" } }
  );
}
