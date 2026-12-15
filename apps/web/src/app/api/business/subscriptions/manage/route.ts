import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { cancelBusinessSubscription } from "@/lib/finance";

export async function POST(req: NextRequest) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const action = String(body.action || "");
  if (action === "cancel") {
    const subscriptionId = String(body.subscriptionId || "").trim();
    if (!subscriptionId) {
      return NextResponse.json({ error: "subscriptionId is required." }, { status: 400 });
    }
    const res = await cancelBusinessSubscription(auth.user.id, subscriptionId);
    return NextResponse.json(res, { status: res.status });
  }

  return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
}
