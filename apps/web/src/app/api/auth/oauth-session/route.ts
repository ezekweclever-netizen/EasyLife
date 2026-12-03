import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";
import { persistSession, persistRecoveryToken } from "@/lib/auth/session";
import { resolveUserDashboardPath } from "@/lib/auth/admin-guard";
import { ensureOAuthUserProfile } from "@/app/auth/callback/route";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      intended_role?: string;
      oauth_intent?: string;
      auth_type?: string;
    };

    if (!body.access_token) {
      return NextResponse.json(
        { ok: false, message: "Missing authentication token." },
        { status: 400 }
      );
    }

    const config = getSupabasePublicConfig();
    if (!config) {
      return NextResponse.json(
        { ok: false, message: "Supabase configuration is missing." },
        { status: 500 }
      );
    }

    // Verify access token against Supabase Auth directly
    const userRes = await supabaseFetch<{
      id: string;
      email?: string | null;
      user_metadata?: Record<string, unknown>;
    }>(config, "/auth/v1/user", {
      accessToken: body.access_token,
    });

    if (!userRes.ok || !userRes.data?.id) {
      return NextResponse.json(
        { ok: false, message: "This link is invalid or has expired. Please request a new one." },
        { status: 401 }
      );
    }

    // Handle password recovery tokens received via hash fragment
    if (body.auth_type === "recovery") {
      await persistRecoveryToken(body.access_token);
      return NextResponse.json({
        ok: true,
        redirectPath: "/forgot-password?mode=reset",
      });
    }

    if (!body.refresh_token) {
      return NextResponse.json(
        { ok: false, message: "Missing refresh token in session payload." },
        { status: 400 }
      );
    }

    await persistSession({
      access_token: body.access_token,
      refresh_token: body.refresh_token,
      expires_in: typeof body.expires_in === "number" ? body.expires_in : 3600,
      user: {
        id: userRes.data.id,
        email: userRes.data.email ?? null,
      },
    });

    const metaRole =
      typeof userRes.data.user_metadata?.role === "string"
        ? userRes.data.user_metadata.role
        : undefined;
    const effectiveIntendedRole = body.intended_role || metaRole;
    const oauthIntent: "login" | "register" =
      body.oauth_intent === "register" || body.auth_type === "signup"
        ? "register"
        : "login";

    await ensureOAuthUserProfile(
      userRes.data,
      effectiveIntendedRole,
      oauthIntent,
      request.nextUrl.origin
    );

    if (body.auth_type === "signup" || body.auth_type === "email") {
      return NextResponse.json({
        ok: true,
        redirectPath: "/auth/verified?status=success",
      });
    }

    const redirectPath = await resolveUserDashboardPath(
      userRes.data.id,
      body.access_token
    );

    return NextResponse.json({ ok: true, redirectPath });
  } catch {
    return NextResponse.json(
      { ok: false, message: "Failed to finalize authentication session." },
      { status: 500 }
    );
  }
}
