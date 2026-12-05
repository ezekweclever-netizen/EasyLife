import { NextRequest, NextResponse } from "next/server";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { runVerificationExpirySweep } from "@/lib/verification/verification-service";

/**
 * Server-Side Verification Expiry & Upcoming-Expiry Reminder Endpoint.
 *
 * Authorised callers:
 *   1. Scheduled Vercel Cron / server scheduler passing `Authorization: Bearer <CRON_SECRET>`
 *   2. Verified Platform Administrator session (one-click trigger from Admin Verification Management)
 */
async function handleExpirySweep(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization")?.trim() || "";
  const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

  if (!isCronAuthorized) {
    const adminCheck = await verifyAdminSession();
    if (!adminCheck.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            adminCheck.reason === "unauthenticated"
              ? "Authentication or CRON_SECRET required."
              : "Administrator access required.",
        },
        { status: adminCheck.reason === "unauthenticated" ? 401 : 403 }
      );
    }
  }

  const result = await runVerificationExpirySweep();
  return NextResponse.json(
    { ok: true, ...result },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(req: NextRequest) {
  return handleExpirySweep(req);
}

export async function POST(req: NextRequest) {
  return handleExpirySweep(req);
}
