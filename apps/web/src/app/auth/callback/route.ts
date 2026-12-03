import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { getSupabasePublicConfig } from "@/lib/supabase/rest";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import {
  persistSession,
  persistRecoveryToken,
  isSessionPayload,
} from "@/lib/auth/session";
import { resolveUserDashboardPath } from "@/lib/auth/admin-guard";
import { SELF_REGISTRABLE_ROLES } from "@/lib/validation/forms";
import { emailService } from "@/lib/email/email-service";

async function ensureEmployerProfileRow(user: {
  id: string;
  email?: string | null;
  fullName: string;
  city?: string;
  state?: string;
  phone?: string | null;
}) {
  const cleanSlugBase = user.fullName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  const slugBase = cleanSlugBase.length >= 2 ? cleanSlugBase.slice(0, 40) : "employer";
  const slug = `${slugBase}-${user.id.replace(/-/g, "").slice(0, 8)}`;

  await supabaseAdminFetch("/rest/v1/employer_profiles", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates" },
    body: {
      user_id: user.id,
      company_name: user.fullName,
      slug,
      contact_email: user.email || null,
      contact_phone: user.phone || null,
      city: user.city || "Port Harcourt",
      state: user.state || "Rivers State",
      is_active: true,
    },
  });
}

export async function ensureOAuthUserProfile(
  user: {
    id: string;
    email?: string | null;
    user_metadata?: Record<string, unknown>;
  },
  intendedRoleRaw?: string | null,
  oauthIntent: "login" | "register" = "login",
  originUrl?: string
): Promise<{ isNewAccount: boolean }> {
  const safeRole =
    intendedRoleRaw &&
    (SELF_REGISTRABLE_ROLES as readonly string[]).includes(intendedRoleRaw)
      ? intendedRoleRaw
      : "customer";

  const meta = user.user_metadata || {};
  const fullName =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    user.email?.split("@")[0] ||
    "EasyLife User";

  const avatarUrl =
    (typeof meta.avatar_url === "string" && meta.avatar_url.trim()) ||
    (typeof meta.picture === "string" && meta.picture.trim()) ||
    null;

  const profileCheck = await supabaseAdminFetch<
    Array<{
      id: string;
      primary_role: string | null;
      created_at?: string | null;
      city?: string | null;
      state?: string | null;
      phone?: string | null;
    }>
  >(
    `/rest/v1/profiles?id=eq.${user.id}&limit=1&select=id,primary_role,created_at,city,state,phone`
  );

  const existingProfile =
    profileCheck.ok && Array.isArray(profileCheck.data) ? profileCheck.data[0] : undefined;

  const sendGoogleWelcomeEmail = async (roleLabel: string) => {
    if (!user.email) return;
    const baseUrl = (
      originUrl ||
      process.env.NEXT_PUBLIC_APP_URL?.trim() ||
      "https://easylife-blue.vercel.app"
    ).replace(/\/+$/, "");
    const safeName = fullName
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
    await emailService
      .sendEmail({
        to: user.email,
        type: "account_verification",
        subject: "Welcome to EasyLife — Your Account is Confirmed",
        text: `Hello ${fullName},\n\nYour EasyLife ${roleLabel} account has been created and confirmed via Google Sign-In.\n\nVisit your dashboard: ${baseUrl}/login\n\n— EasyLife Nigeria`,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1F2328;">
            <h2 style="color:#E8590C;">Welcome to EasyLife!</h2>
            <p>Hello ${safeName},</p>
            <p>Your EasyLife <strong>${roleLabel}</strong> account has been created and confirmed via Google Sign-In.</p>
            <p style="margin:24px 0;">
              <a href="${baseUrl}/login" style="background:#E8590C;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold;">
                Open Your EasyLife Dashboard
              </a>
            </p>
            <p style="font-size:12px;color:#4A525C;">EasyLife Nigeria — Everyday Problems, Smarter Solutions.</p>
          </div>
        `,
      })
      .catch(() => {});
  };

  if (existingProfile) {
    // Handle race where Postgres on_auth_user_created trigger already created a default
    // 'customer' profile moments before /auth/callback ran with a chosen registration role.
    // IMPORTANT: Never overwrite existing accounts' roles when signing in!
    const createdAtMs = existingProfile.created_at ? Date.parse(existingProfile.created_at) : NaN;
    const isFreshAccount =
      Number.isFinite(createdAtMs) && Date.now() - createdAtMs < 15 * 60 * 1000;

    if (
      isFreshAccount &&
      oauthIntent === "register" &&
      safeRole !== "customer" &&
      existingProfile.primary_role === "customer"
    ) {
      await supabaseAdminFetch(`/rest/v1/profiles?id=eq.${user.id}`, {
        method: "PATCH",
        body: { primary_role: safeRole },
      });

      await supabaseAdminFetch("/rest/v1/user_roles", {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates" },
        body: {
          user_id: user.id,
          role: safeRole,
          is_active: true,
        },
      });

      // Remove the premature trigger-assigned 'customer' role on this brand-new non-customer signup
      await supabaseAdminFetch(
        `/rest/v1/user_roles?user_id=eq.${user.id}&role=eq.customer`,
        { method: "DELETE" }
      );

      if (safeRole === "employer") {
        await ensureEmployerProfileRow({
          id: user.id,
          email: user.email,
          fullName,
          city: existingProfile.city || "Port Harcourt",
          state: existingProfile.state || "Rivers State",
          phone: existingProfile.phone || null,
        });
      }

      await sendGoogleWelcomeEmail(safeRole.replace("_", " "));
      return { isNewAccount: true };
    }

    // Even if user registered as 'employer' directly via trigger, guarantee employer_profiles exists
    if (existingProfile.primary_role === "employer") {
      await ensureEmployerProfileRow({
        id: user.id,
        email: user.email,
        fullName,
        city: existingProfile.city || "Port Harcourt",
        state: existingProfile.state || "Rivers State",
        phone: existingProfile.phone || null,
      });
    }

    if (isFreshAccount && oauthIntent === "register") {
      await sendGoogleWelcomeEmail(existingProfile.primary_role || "customer");
      return { isNewAccount: true };
    }

    return { isNewAccount: false };
  }

  // Fallback path if DB trigger did not yet insert the profile row
  await supabaseAdminFetch("/rest/v1/profiles", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates" },
    body: {
      id: user.id,
      email: user.email || "",
      full_name: fullName,
      display_name: fullName,
      avatar_url: avatarUrl,
      primary_role: safeRole,
      city: "Port Harcourt",
      state: "Rivers State",
    },
  });

  await supabaseAdminFetch("/rest/v1/user_roles", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates" },
    body: {
      user_id: user.id,
      role: safeRole,
      is_active: true,
    },
  });

  if (safeRole === "employer") {
    await ensureEmployerProfileRow({
      id: user.id,
      email: user.email,
      fullName,
    });
  }

  await sendGoogleWelcomeEmail(safeRole.replace("_", " "));
  return { isNewAccount: true };
}

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const error = url.searchParams.get("error");
  const errorCode = url.searchParams.get("error_code");
  const errorDescription = url.searchParams.get("error_description");

  // Handle recovery link errors cleanly on /forgot-password
  if (type === "recovery" && (error || errorCode || errorDescription)) {
    const msg =
      errorDescription ||
      "This password reset link is invalid or has expired. Please request a new reset link.";
    return NextResponse.redirect(
      new URL(`/forgot-password?error=${encodeURIComponent(msg)}`, request.url)
    );
  }

  // Check if error is related to email verification link
  if (
    errorCode === "otp_expired" ||
    (errorDescription &&
      (errorDescription.toLowerCase().includes("email link") ||
        errorDescription.toLowerCase().includes("otp") ||
        errorDescription.toLowerCase().includes("expired") ||
        errorDescription.toLowerCase().includes("token")))
  ) {
    return NextResponse.redirect(
      new URL(
        `/auth/verified?status=error&message=${encodeURIComponent(
          errorDescription || "The verification link is invalid, expired, or has already been used."
        )}`,
        request.url
      )
    );
  }

  if (error || errorDescription) {
    const msg = errorDescription || error || "Google authentication was cancelled or failed.";
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(msg)}`, request.url)
    );
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return NextResponse.redirect(
      new URL("/login?error=Supabase%20configuration%20is%20missing", request.url)
    );
  }

  // Handle email verification or password recovery token_hash
  if (tokenHash && type) {
    try {
      const verifyRes = await fetch(`${config.url}/auth/v1/verify`, {
        method: "POST",
        headers: {
          apikey: config.anonKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          token_hash: tokenHash,
          type,
        }),
        cache: "no-store",
      });

      if (!verifyRes.ok) {
        let errMsg =
          type === "recovery"
            ? "This password reset link is invalid, expired, or has already been used. Please request a new one."
            : "The verification link is invalid, expired, or has already been used.";
        try {
          const errJson = (await verifyRes.json()) as {
            message?: string;
            msg?: string;
            error_description?: string;
          };
          errMsg = errJson.error_description || errJson.message || errJson.msg || errMsg;
        } catch {
          // keep fallback
        }
        if (type === "recovery") {
          return NextResponse.redirect(
            new URL(`/forgot-password?error=${encodeURIComponent(errMsg)}`, request.url)
          );
        }
        return NextResponse.redirect(
          new URL(`/auth/verified?status=error&message=${encodeURIComponent(errMsg)}`, request.url)
        );
      }

      const verifiedSession = (await verifyRes.json()) as Record<string, unknown>;

      // Password recovery flow: store dedicated HttpOnly recovery token (do NOT open normal login session yet)
      if (type === "recovery") {
        const accessToken =
          typeof verifiedSession.access_token === "string"
            ? verifiedSession.access_token
            : null;
        if (!accessToken) {
          return NextResponse.redirect(
            new URL(
              `/forgot-password?error=${encodeURIComponent(
                "Could not establish a password reset session. Please request a new reset link."
              )}`,
              request.url
            )
          );
        }
        await persistRecoveryToken(accessToken);
        return NextResponse.redirect(new URL("/forgot-password?mode=reset", request.url));
      }

      if (isSessionPayload(verifiedSession)) {
        await persistSession(verifiedSession);
        const userMeta = (
          verifiedSession.user as {
            id: string;
            email?: string | null;
            user_metadata?: Record<string, unknown>;
          }
        );
        const metaRole =
          typeof userMeta.user_metadata?.role === "string"
            ? userMeta.user_metadata.role
            : null;
        await ensureOAuthUserProfile(userMeta, metaRole, "register", url.origin);
      }

      return NextResponse.redirect(new URL("/auth/verified?status=success", request.url));
    } catch {
      if (type === "recovery") {
        return NextResponse.redirect(
          new URL(
            `/forgot-password?error=${encodeURIComponent(
              "An error occurred while verifying your reset link. Please request a new one."
            )}`,
            request.url
          )
        );
      }
      return NextResponse.redirect(
        new URL(
          `/auth/verified?status=error&message=${encodeURIComponent(
            "An error occurred while confirming your email. Please try again."
          )}`,
          request.url
        )
      );
    }
  }

  // If no code query parameter was supplied, redirect to the client-side hash fragment catcher
  if (!code) {
    return NextResponse.redirect(new URL("/auth/callback/session", request.url));
  }

  const cookieStore = await cookies();
  const verifier = cookieStore.get("el_pkce_verifier")?.value
    ? decodeURIComponent(cookieStore.get("el_pkce_verifier")!.value)
    : undefined;
  const intendedRole = cookieStore.get("el_oauth_role")?.value
    ? decodeURIComponent(cookieStore.get("el_oauth_role")!.value)
    : "customer";
  const oauthIntentRaw = cookieStore.get("el_oauth_intent")?.value
    ? decodeURIComponent(cookieStore.get("el_oauth_intent")!.value)
    : "login";
  const oauthIntent: "login" | "register" =
    oauthIntentRaw === "register" ? "register" : "login";
  const nextPath = cookieStore.get("el_oauth_next")?.value
    ? decodeURIComponent(cookieStore.get("el_oauth_next")!.value)
    : null;

  if (!verifier) {
    cookieStore.delete("el_oauth_role");
    cookieStore.delete("el_oauth_intent");
    cookieStore.delete("el_oauth_next");
    return NextResponse.redirect(
      new URL(
        `/login?error=${encodeURIComponent(
          "Your sign-in session expired or browser cookies were interrupted. Please try again."
        )}`,
        request.url
      )
    );
  }

  // Exchange authorization code with Supabase Auth PKCE endpoint
  const tokenRes = await fetch(`${config.url}/auth/v1/token?grant_type=pkce`, {
    method: "POST",
    headers: {
      apikey: config.anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
    cache: "no-store",
  });

  if (!tokenRes.ok) {
    let errMsg = "Could not complete Google authentication.";
    try {
      const errJson = (await tokenRes.json()) as {
        error_description?: string;
        msg?: string;
        message?: string;
      };
      errMsg = errJson.error_description || errJson.msg || errJson.message || errMsg;
    } catch {
      // keep default
    }
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(errMsg)}`, request.url)
    );
  }

  const sessionData = await tokenRes.json();
  if (!isSessionPayload(sessionData)) {
    return NextResponse.redirect(
      new URL("/login?error=Invalid%20OAuth%20session%20response", request.url)
    );
  }

  await persistSession(sessionData);
  await ensureOAuthUserProfile(
    sessionData.user as {
      id: string;
      email?: string | null;
      user_metadata?: Record<string, unknown>;
    },
    intendedRole,
    oauthIntent,
    url.origin
  );

  // Clean up temporary OAuth cookies
  cookieStore.delete("el_pkce_verifier");
  cookieStore.delete("el_oauth_role");
  cookieStore.delete("el_oauth_intent");
  cookieStore.delete("el_oauth_next");

  const dashboardPath = await resolveUserDashboardPath(
    sessionData.user.id,
    sessionData.access_token
  );
  const destination =
    nextPath && nextPath.startsWith("/") && !nextPath.startsWith("/admin")
      ? nextPath
      : dashboardPath;

  return NextResponse.redirect(new URL(destination, request.url));
}
