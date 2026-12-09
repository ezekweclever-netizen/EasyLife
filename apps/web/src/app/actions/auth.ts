"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  validateLogin,
  validateRegistration,
  validateContact,
  getPasswordIssue,
  type FormActionState,
  type LoginField,
  type RegisterField,
  type ContactField,
} from "@/lib/validation/forms";
import {
  checkRateLimit,
  RATE_LIMIT_POLICIES,
} from "@/lib/security/rate-limit";
import {
  getSupabasePublicConfig,
  supabaseFetch,
} from "@/lib/supabase/rest";
import {
  persistSession,
  clearSession,
  persistRecoveryToken,
  readRecoveryToken,
  clearRecoveryToken,
  isSessionPayload,
} from "@/lib/auth/session";
import { resolveUserDashboardPath } from "@/lib/auth/admin-guard";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { emailService } from "@/lib/email/email-service";

async function resolveAppUrl(): Promise<string> {
  const headerList = await headers();
  const forwardedHost = headerList.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || headerList.get("host")?.trim();
  const forwardedProto = headerList.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");

  const isHostLocal = !host || host.startsWith("localhost") || host.startsWith("127.0.0.1");
  const isConfiguredLocal =
    !configured || configured.includes("localhost") || configured.includes("127.0.0.1");

  // Prefer active production request origin if NEXT_PUBLIC_APP_URL is unset or points to localhost
  if (host && !isHostLocal && (!configured || isConfiguredLocal)) {
    const proto = forwardedProto || "https";
    return `${proto}://${host}`;
  }

  if (configured) {
    return configured;
  }

  if (host) {
    const proto = forwardedProto || (isHostLocal ? "http" : "https");
    return `${proto}://${host}`;
  }

  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) {
    return `https://${vercelProd.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  }

  return "https://easylife-blue.vercel.app";
}

async function getClientIp(): Promise<string> {
  const headerList = await headers();
  const forwarded = headerList.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headerList.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "127.0.0.1";
}

export async function loginAction(
  _prevState: FormActionState<LoginField>,
  formData: FormData
): Promise<FormActionState<LoginField>> {
  const raw: Record<string, unknown> = {};
  formData.forEach((value, key) => {
    raw[key] = value;
  });

  const validation = validateLogin(raw);
  if (!validation.ok) {
    return {
      status: "error",
      message: "Please check your login details and try again.",
      fieldErrors: validation.fieldErrors,
      values: { email: String(raw.email ?? "") },
    };
  }

  const { email, password } = validation.data;
  const clientIp = await getClientIp();

  // Rate limit by IP + email key to prevent brute-force
  const rateLimitResult = checkRateLimit(
    RATE_LIMIT_POLICIES.AUTH_ATTEMPT,
    `${clientIp}:${email}`
  );

  if (!rateLimitResult.allowed) {
    return {
      status: "error",
      message: `Too many login attempts. Please wait ${rateLimitResult.retryAfterSeconds} seconds before trying again.`,
      fieldErrors: {},
      values: { email },
    };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return {
      status: "error",
      message:
        "The EasyLife authentication backend is not configured in this environment (missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY).",
      fieldErrors: {},
      values: { email },
    };
  }

  const res = await supabaseFetch<{
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: { id: string; email?: string };
    error_description?: string;
    message?: string;
  }>(config, "/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });

  if (!res.ok) {
    const errorMsg = res.message || "";
    if (
      errorMsg.toLowerCase().includes("email not confirmed") ||
      errorMsg.toLowerCase().includes("not confirmed")
    ) {
      return {
        status: "error",
        message:
          "Your email address has not been verified. Please check your inbox and verify your email before logging in.",
        fieldErrors: {},
        values: { email },
      };
    }

    return {
      status: "error",
      message:
        res.status === 400
          ? "Invalid email or password. Please check your credentials."
          : res.message || "Failed to log in. Please try again.",
      fieldErrors: {},
      values: { email },
    };
  }

  if (isSessionPayload(res.data)) {
    // Enforce email verification for password sign-ins
    const user = res.data.user as {
      id: string;
      email?: string;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
      app_metadata?: { provider?: string; providers?: string[] };
    };

    const isConfirmed = Boolean(user.email_confirmed_at || user.confirmed_at);
    const isGoogle = user.app_metadata?.provider === "google" || user.app_metadata?.providers?.includes("google");

    if (!isConfirmed && !isGoogle) {
      return {
        status: "error",
        message:
          "Your email address has not been verified. Please check your inbox and verify your email before logging in.",
        fieldErrors: {},
        values: { email },
      };
    }

    await persistSession(res.data);

    const rawNext = typeof raw.next === "string" ? raw.next : null;
    const nextPath =
      rawNext &&
      rawNext.startsWith("/") &&
      !rawNext.startsWith("//") &&
      !rawNext.startsWith("/\\")
        ? rawNext
        : null;
    if (nextPath && !nextPath.startsWith("/login") && !nextPath.startsWith("/admin/login")) {
      redirect(nextPath);
    }

    const destination = await resolveUserDashboardPath(res.data.user.id, res.data.access_token);
    redirect(destination);
  } else {
    return {
      status: "error",
      message: "Unexpected response from authentication server.",
      fieldErrors: {},
      values: { email },
    };
  }
}

export async function adminLoginAction(
  _prevState: FormActionState<LoginField>,
  formData: FormData
): Promise<FormActionState<LoginField>> {
  const raw: Record<string, unknown> = {};
  formData.forEach((value, key) => {
    raw[key] = value;
  });

  const validation = validateLogin(raw);
  if (!validation.ok) {
    return {
      status: "error",
      message: "Please enter a valid administrator email and password.",
      fieldErrors: validation.fieldErrors,
      values: { email: String(raw.email ?? "") },
    };
  }

  const { email, password } = validation.data;
  const clientIp = await getClientIp();

  const rateLimitResult = checkRateLimit(
    RATE_LIMIT_POLICIES.AUTH_ATTEMPT,
    `admin:${clientIp}:${email}`
  );

  if (!rateLimitResult.allowed) {
    return {
      status: "error",
      message: `Too many sign-in attempts. Please wait ${rateLimitResult.retryAfterSeconds} seconds.`,
      fieldErrors: {},
      values: { email },
    };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return {
      status: "error",
      message: "Supabase authentication environment variables are missing.",
      fieldErrors: {},
      values: { email },
    };
  }

  const res = await supabaseFetch<{
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: { id: string; email?: string };
  }>(config, "/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });

  if (!res.ok) {
    return {
      status: "error",
      message:
        res.status === 400
          ? "Invalid administrator email or password."
          : res.message || "Authentication failed.",
      fieldErrors: {},
      values: { email },
    };
  }

  if (!isSessionPayload(res.data)) {
    return {
      status: "error",
      message: "Unexpected response from authentication server.",
      fieldErrors: {},
      values: { email },
    };
  }

  // Verify admin privileges strictly before persisting admin session
  const [profileRes, roleRes] = await Promise.all([
    supabaseAdminFetch<Array<{ primary_role: string | null; is_suspended: boolean }>>(
      `/rest/v1/profiles?id=eq.${res.data.user.id}&limit=1&select=primary_role,is_suspended`
    ),
    supabaseAdminFetch<Array<{ role: string }>>(
      `/rest/v1/user_roles?user_id=eq.${res.data.user.id}&role=eq.admin&is_active=eq.true&limit=1&select=role`
    ),
  ]);

  const profile =
    profileRes.ok && Array.isArray(profileRes.data) && profileRes.data[0]
      ? profileRes.data[0]
      : null;
  const hasAdminRole =
    roleRes.ok && Array.isArray(roleRes.data) && roleRes.data.length > 0;

  if (profile?.is_suspended) {
    return {
      status: "error",
      message: "This administrator account has been suspended.",
      fieldErrors: {},
      values: { email },
    };
  }

  if (profile?.primary_role !== "admin" && !hasAdminRole) {
    await clearSession();
    return {
      status: "error",
      message:
        "Access denied: This account does not have Administrator privileges. Please use a customer or professional login.",
      fieldErrors: {},
      values: { email },
    };
  }

  await persistSession(res.data);
  const nextPath =
    typeof raw.next === "string" && raw.next.startsWith("/admin") && raw.next !== "/admin/login"
      ? raw.next
      : "/admin";
  redirect(nextPath);
}

export async function registerAction(
  _prevState: FormActionState<RegisterField>,
  formData: FormData
): Promise<FormActionState<RegisterField>> {
  const raw: Record<string, unknown> = {};
  formData.forEach((value, key) => {
    raw[key] = value;
  });

  const validation = validateRegistration(raw);
  if (!validation.ok) {
    return {
      status: "error",
      message: "Please fix the highlighted errors to create your account.",
      fieldErrors: validation.fieldErrors,
      values: {
        fullName: String(raw.fullName ?? ""),
        email: String(raw.email ?? ""),
        phone: String(raw.phone ?? ""),
        role: String(raw.role ?? ""),
        city: String(raw.city ?? ""),
      },
    };
  }

  const { fullName, email, phone, password, role, city, state } = validation.data;
  const clientIp = await getClientIp();

  const rateLimitResult = checkRateLimit(
    RATE_LIMIT_POLICIES.REGISTRATION_ATTEMPT,
    clientIp
  );

  if (!rateLimitResult.allowed) {
    return {
      status: "error",
      message: `Too many sign-up requests. Please wait ${rateLimitResult.retryAfterSeconds} seconds before trying again.`,
      fieldErrors: {},
      values: { fullName, email, phone: phone ?? "", role, city },
    };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return {
      status: "error",
      message:
        "The EasyLife backend is not configured in this environment (missing Supabase environment variables).",
      fieldErrors: {},
      values: { fullName, email, phone: phone ?? "", role, city },
    };
  }

  const appUrl = await resolveAppUrl();

  const res = await supabaseFetch<{
    id?: string;
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    identities?: unknown[];
    user?: { id: string; email?: string; identities?: unknown[] };
  }>(config, `/auth/v1/signup?redirect_to=${encodeURIComponent(`${appUrl}/auth/callback`)}`, {
    method: "POST",
    body: {
      email,
      password,
      data: {
        full_name: fullName,
        role,
        city,
        state,
        phone,
      },
    },
  });

  if (!res.ok) {
    const lowerErr = (res.message || "").toLowerCase();
    const isRateLimited = res.status === 429 || lowerErr.includes("rate limit");
    return {
      status: "error",
      message: isRateLimited
        ? "Too many confirmation emails were sent recently. Please wait a few minutes and try again."
        : res.status === 422 || lowerErr.includes("already registered")
        ? "An account with this email address already exists. Please log in instead."
        : res.message || "Failed to create account. Please try again.",
      fieldErrors: {},
      values: { fullName, email, phone: phone ?? "", role, city },
    };
  }

  // Supabase GoTrue returns HTTP 200 with an empty identities array when email is already registered
  const identities = res.data?.user?.identities ?? res.data?.identities;
  if (Array.isArray(identities) && identities.length === 0) {
    return {
      status: "error",
      message:
        "An account with this email address already exists. Please sign in or use Forgot Password to recover access.",
      fieldErrors: {},
      values: { fullName, email, phone: phone ?? "", role, city },
    };
  }

  // Defense-in-depth: guarantee newly registered Business/Employer profile & employer_profiles row are provisioned cleanly
  const createdUserId = res.data?.user?.id || res.data?.id;
  if (createdUserId && role === "business") {
    await supabaseAdminFetch(`/rest/v1/profiles?id=eq.${createdUserId}`, {
      method: "PATCH",
      body: { primary_role: "business" },
    }).catch(() => {});

    await supabaseAdminFetch("/rest/v1/user_roles", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: { user_id: createdUserId, role: "business", is_active: true },
    }).catch(() => {});

    const cleanSlug = fullName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    const employerSlug = `${(cleanSlug.length >= 2 ? cleanSlug : "business").slice(0, 40)}-${createdUserId.replace(/-/g, "").slice(0, 8)}`;

    await supabaseAdminFetch("/rest/v1/employer_profiles", {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates" },
      body: {
        user_id: createdUserId,
        company_name: fullName,
        slug: employerSlug,
        contact_email: email,
        contact_phone: phone || null,
        city,
        state,
        is_active: true,
      },
    }).catch(() => {});
  }

  if (isSessionPayload(res.data)) {
    await persistSession(res.data);
    const destination = await resolveUserDashboardPath(res.data.user.id, res.data.access_token);
    redirect(destination);
  }

  return {
    status: "success",
    message:
      "Your EasyLife account has been created! We sent a confirmation link to your email address. Please check your inbox and spam folder to verify your email before logging in.",
    values: { email },
  };
}

export async function contactAction(
  _prevState: FormActionState<ContactField>,
  formData: FormData
): Promise<FormActionState<ContactField>> {
  const raw: Record<string, unknown> = {};
  formData.forEach((value, key) => {
    raw[key] = value;
  });

  const validation = validateContact(raw);
  if (!validation.ok) {
    return {
      status: "error",
      message: "Please complete all required fields correctly.",
      fieldErrors: validation.fieldErrors,
      values: {
        fullName: String(raw.fullName ?? ""),
        email: String(raw.email ?? ""),
        phone: String(raw.phone ?? ""),
        inquiryType: String(raw.inquiryType ?? ""),
        city: String(raw.city ?? ""),
        subject: String(raw.subject ?? ""),
        message: String(raw.message ?? ""),
      },
    };
  }

  const clientIp = await getClientIp();
  const rateLimitResult = checkRateLimit(
    RATE_LIMIT_POLICIES.CONTACT_SUBMISSION,
    clientIp
  );

  if (!rateLimitResult.allowed) {
    return {
      status: "error",
      message: `You have submitted multiple inquiries recently. Please wait ${rateLimitResult.retryAfterSeconds} seconds before sending another message.`,
      fieldErrors: {},
      values: {
        fullName: validation.data.fullName,
        email: validation.data.email,
        phone: validation.data.phone ?? "",
        inquiryType: validation.data.inquiryType,
        city: validation.data.city ?? "",
        subject: validation.data.subject,
        message: validation.data.message,
      },
    };
  }

  const ticketRef = `TKT-WEB-${Date.now().toString(36).toUpperCase()}`;
  const formattedBody = [
    `Sender: ${validation.data.fullName} <${validation.data.email}>`,
    validation.data.phone ? `Phone: ${validation.data.phone}` : null,
    `Inquiry Type: ${validation.data.inquiryType}`,
    validation.data.city ? `City Hub: ${validation.data.city}` : null,
    "",
    validation.data.message,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  const ticketRes = await supabaseAdminFetch("/rest/v1/support_tickets", {
    method: "POST",
    body: {
      ticket_ref: ticketRef,
      session_id: `web-contact-${clientIp}`,
      subject: `[${validation.data.inquiryType}] ${validation.data.subject}`,
      category: "general",
      priority: "medium",
      status: "open",
      user_message: formattedBody,
      ai_summary: `Web contact inquiry from ${validation.data.fullName} (${validation.data.email}) — ${validation.data.city || "Nigeria"}`,
    },
  });

  if (!ticketRes.ok) {
    return {
      status: "error",
      message: "We could not record your inquiry right now. Please try again shortly.",
      fieldErrors: {},
      values: {
        fullName: validation.data.fullName,
        email: validation.data.email,
        phone: validation.data.phone ?? "",
        inquiryType: validation.data.inquiryType,
        city: validation.data.city ?? "",
        subject: validation.data.subject,
        message: validation.data.message,
      },
    };
  }

  const escapeHtml = (input: string) =>
    input
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  await emailService.sendEmail({
    to: "support@easylife.ng",
    type: "booking_confirmation",
    subject: `[EasyLife Support ${ticketRef}] ${validation.data.subject}`,
    text: formattedBody,
    html: `<p><strong>Ticket Reference:</strong> ${escapeHtml(ticketRef)}</p><pre style="font-family:sans-serif;white-space:pre-wrap;">${escapeHtml(formattedBody)}</pre>`,
  });

  return {
    status: "success",
    message: `Thank you for contacting EasyLife. Your inquiry (Reference: ${ticketRef}) has been logged with our Nigerian operations desk (Port Harcourt, Lagos, and Abuja), and a support specialist will respond within one business day.`,
    values: {},
  };
}

export interface PasswordRecoveryState {
  status: "idle" | "success" | "error";
  message: string;
}

export async function requestPasswordResetAction(
  _prevState: PasswordRecoveryState,
  formData: FormData
): Promise<PasswordRecoveryState> {
  const email = String(formData.get("email") || "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      status: "error",
      message: "Please enter a valid registered email address.",
    };
  }

  const clientIp = await getClientIp();
  const rateLimitResult = checkRateLimit(
    RATE_LIMIT_POLICIES.AUTH_ATTEMPT,
    `recover:${clientIp}:${email}`
  );
  if (!rateLimitResult.allowed) {
    return {
      status: "error",
      message: `Too many password reset requests. Please wait ${rateLimitResult.retryAfterSeconds} seconds.`,
    };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return {
      status: "error",
      message: "Authentication service is not configured.",
    };
  }

  const appUrl = await resolveAppUrl();

  const res = await supabaseFetch<unknown>(
    config,
    `/auth/v1/recover?redirect_to=${encodeURIComponent(`${appUrl}/auth/callback`)}`,
    {
      method: "POST",
      body: { email },
    }
  );

  if (!res.ok) {
    const lowerErr = (res.message || "").toLowerCase();
    if (res.status === 429 || lowerErr.includes("rate limit")) {
      return {
        status: "error",
        message:
          "Too many reset emails were requested recently. Please wait a few minutes and try again.",
      };
    }
    if (res.status >= 500 || lowerErr.includes("smtp") || lowerErr.includes("email")) {
      return {
        status: "error",
        message:
          "Unable to send the password reset email right now due to an email delivery issue. Please try again shortly.",
      };
    }
  }

  return {
    status: "success",
    message:
      "If an account exists for that email address, a password reset link has been sent. Please check your inbox and spam folder.",
  };
}

export async function verifyRecoveryTokenAction(
  tokenHash: string
): Promise<{ ok: boolean; message?: string }> {
  const cleanHash = tokenHash.trim();
  if (!cleanHash) {
    return {
      ok: false,
      message: "The password reset link is incomplete or invalid. Please request a new reset link.",
    };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Authentication service is not configured." };
  }

  try {
    const verifyRes = await fetch(`${config.url}/auth/v1/verify`, {
      method: "POST",
      headers: {
        apikey: config.anonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        token_hash: cleanHash,
        type: "recovery",
      }),
      cache: "no-store",
    });

    if (!verifyRes.ok) {
      let errMsg =
        "This password reset link is invalid, expired, or has already been used. Please request a new reset link.";
      try {
        const errJson = (await verifyRes.json()) as {
          error_description?: string;
          message?: string;
          msg?: string;
        };
        errMsg = errJson.error_description || errJson.message || errJson.msg || errMsg;
      } catch {
        // keep fallback
      }
      return { ok: false, message: errMsg };
    }

    const verified = (await verifyRes.json()) as { access_token?: string };
    if (!verified.access_token) {
      return {
        ok: false,
        message: "Could not verify your reset link. Please request a new password reset link.",
      };
    }

    await persistRecoveryToken(verified.access_token);
    return { ok: true };
  } catch {
    return {
      ok: false,
      message: "Network error while verifying your password reset link. Please try again.",
    };
  }
}

export async function updatePasswordAction(
  _prevState: PasswordRecoveryState,
  formData: FormData
): Promise<PasswordRecoveryState> {
  const formToken = String(formData.get("accessToken") || "").trim();
  const cookieToken = await readRecoveryToken();
  const accessToken = formToken || cookieToken || "";
  const newPassword = String(formData.get("newPassword") || "");
  const confirmPassword = String(formData.get("confirmPassword") || "");

  if (!accessToken) {
    return {
      status: "error",
      message:
        "Your password reset link is missing or has expired. Please request a new password reset link.",
    };
  }

  const passwordIssue = getPasswordIssue(newPassword);
  if (passwordIssue) {
    return {
      status: "error",
      message: `Invalid password: ${passwordIssue}`,
    };
  }

  if (newPassword !== confirmPassword) {
    return {
      status: "error",
      message: "Passwords do not match. Please confirm your new password.",
    };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return {
      status: "error",
      message: "Authentication service is not configured.",
    };
  }

  const res = await fetch(`${config.url}/auth/v1/user`, {
    method: "PUT",
    headers: {
      apikey: config.anonKey,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ password: newPassword }),
    cache: "no-store",
  });

  if (!res.ok) {
    let errMsg = "Could not update password. Your reset link may have expired. Please request a new link.";
    try {
      const errJson = (await res.json()) as { message?: string; msg?: string; error_description?: string };
      errMsg = errJson.error_description || errJson.message || errJson.msg || errMsg;
    } catch {
      // keep default
    }
    return {
      status: "error",
      message: errMsg,
    };
  }

  await clearRecoveryToken();
  await clearSession();

  return {
    status: "success",
    message: "Your password has been updated successfully. You can now sign in with your new password.",
  };
}

export async function resendVerificationEmailAction(
  email: string
): Promise<{ ok: boolean; message: string }> {
  const trimmed = email.trim().toLowerCase();
  if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { ok: false, message: "Please enter a valid registered email address." };
  }

  const clientIp = await getClientIp();
  const rateLimitResult = checkRateLimit(
    RATE_LIMIT_POLICIES.AUTH_ATTEMPT,
    `resend_verify:${clientIp}:${trimmed}`
  );
  if (!rateLimitResult.allowed) {
    return {
      ok: false,
      message: `Too many resend attempts. Please wait ${rateLimitResult.retryAfterSeconds} seconds.`,
    };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Authentication service is not configured." };
  }

  const appUrl = await resolveAppUrl();

  try {
    const res = await fetch(
      `${config.url}/auth/v1/resend?redirect_to=${encodeURIComponent(`${appUrl}/auth/callback`)}`,
      {
        method: "POST",
        headers: {
          apikey: config.anonKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          type: "signup",
          email: trimmed,
          options: {
            emailRedirectTo: `${appUrl}/auth/callback`,
          },
        }),
        cache: "no-store",
      }
    );

    if (!res.ok) {
      let errMsg = "Could not resend verification email. Please verify the email address or try again later.";
      try {
        const errJson = (await res.json()) as { message?: string; msg?: string; error_description?: string };
        errMsg = errJson.error_description || errJson.message || errJson.msg || errMsg;
      } catch {
        // keep default
      }
      return { ok: false, message: errMsg };
    }

    return {
      ok: true,
      message: "A fresh verification link has been sent to your email. Please check your inbox and spam folder.",
    };
  } catch {
    return {
      ok: false,
      message: "An unexpected network error occurred while requesting verification email.",
    };
  }
}
