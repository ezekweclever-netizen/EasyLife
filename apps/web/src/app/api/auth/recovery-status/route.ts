import { NextResponse } from "next/server";
import { readRecoveryToken } from "@/lib/auth/session";

export async function GET() {
  const token = await readRecoveryToken();
  return NextResponse.json(
    { hasRecoverySession: Boolean(token) },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
