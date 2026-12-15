import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { recordBusinessAnalyticsEvent } from "@/lib/finance";

const ALLOWED_EVENTS = new Set([
  "profile_view",
  "contact_click",
  "whatsapp_click",
  "phone_click",
  "website_click",
  "promotion_view",
  "ad_impression",
  "ad_click",
]);

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const businessId = String(body.businessId || "").trim();
  const eventType = String(body.eventType || "").trim();
  if (!businessId || !ALLOWED_EVENTS.has(eventType)) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const auth = await getAuthenticatedUser();
  const ok = await recordBusinessAnalyticsEvent({
    businessId,
    eventType: eventType as any,
    campaignId: typeof body.campaignId === "string" ? body.campaignId : null,
    promotionId: typeof body.promotionId === "string" ? body.promotionId : null,
    actorUserId: auth?.user?.id || null,
    city: typeof body.city === "string" ? body.city : null,
    sourcePath: typeof body.sourcePath === "string" ? body.sourcePath.slice(0, 200) : null,
  });

  return NextResponse.json({ ok }, { status: ok ? 200 : 500 });
}
