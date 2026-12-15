"use server";

import { revalidatePath } from "next/cache";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { requirePrimaryRole } from "@/lib/auth/role-guard";
import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";
import { resolveBusinessEntitlements } from "@/lib/finance/business-monetization-service";
import type { BusinessPromotionRow } from "@easylife/shared-types";

export interface BusinessActionResult {
  ok: boolean;
  message: string;
  data?: Record<string, unknown>;
}

function parseServicesOffered(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(
            parsed
              .map((v) => String(v || "").trim())
              .filter((v) => v.length > 0)
          )
        ).slice(0, 20);
      }
    } catch {
      // Fall back to comma/newline splitting
    }
  }
  return Array.from(
    new Set(
      trimmed
        .split(/[,\n]+/)
        .map((v) => v.trim())
        .filter((v) => v.length > 0)
    )
  ).slice(0, 20);
}

function parsePhotosList(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return Array.from(
        new Set(
          parsed
            .map((v) => String(v || "").trim())
            .filter((v) => v.startsWith("http://") || v.startsWith("https://") || v.startsWith("/"))
        )
      ).slice(0, 8);
    }
  } catch {
    return [];
  }
  return [];
}

function makeSlug(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56);
  return cleaned || `business-${Date.now()}`;
}

/**
 * 1. Register a new Business Hub listing & account
 */
export async function createBusinessAccountAction(
  formData: FormData
): Promise<BusinessActionResult> {
  // Enforce One Account = One Primary Role: only 'business' accounts may create a Business Hub account
  const roleGuard = await requirePrimaryRole(["business"]);
  if (!roleGuard.ok) {
    return {
      ok: false,
      message:
        roleGuard.reason === "unauthenticated"
          ? "Please sign in with a Business account before registering your business."
          : `Only Business accounts can register a Business Hub listing. Your account holds the "${roleGuard.role || "other"}" primary role.`,
    };
  }
  const auth = { user: roleGuard.user, accessToken: roleGuard.accessToken };

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Database configuration missing." };
  }

  const name = String(formData.get("name") || "").trim();
  const rawSlug = String(formData.get("slug") || "").trim();
  const slug = rawSlug ? makeSlug(rawSlug) : `${makeSlug(name)}-${Math.random().toString(36).slice(2, 6)}`;
  const contactEmail = String(formData.get("contactEmail") || "").trim();
  const contactPhone = String(formData.get("contactPhone") || "").trim();
  const businessCategory = String(formData.get("businessCategory") || formData.get("industry") || "General Services").trim();
  const registrationNumber = String(formData.get("registrationNumber") || "").trim();
  const city = String(formData.get("city") || "Port Harcourt").trim();
  const state = String(formData.get("state") || "Rivers State").trim();
  const address = String(formData.get("address") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const website = String(formData.get("website") || "").trim();
  const servicesOffered = parseServicesOffered(String(formData.get("servicesOffered") || ""));
  const logoUrl = String(formData.get("logoUrl") || "").trim() || null;
  const photos = parsePhotosList(String(formData.get("photosJson") || "[]"));

  if (!name || name.length < 2) {
    return { ok: false, message: "Business name must be at least 2 characters." };
  }
  if (!contactEmail || !contactEmail.includes("@")) {
    return { ok: false, message: "A valid business email address is required." };
  }

  const res = await supabaseFetch<Record<string, unknown>>(
    config,
    "/rest/v1/rpc/create_business_account",
    {
      method: "POST",
      accessToken: auth.accessToken,
      body: {
        p_owner_id: auth.user.id,
        p_name: name,
        p_slug: slug,
        p_contact_email: contactEmail,
        p_contact_phone: contactPhone || null,
        p_industry: businessCategory,
        p_registration_number: registrationNumber || null,
        p_city: city,
        p_state: state,
        p_address: address || null,
      },
    }
  );

  if (!res.ok) {
    return { ok: false, message: `Failed to register business: ${res.message}` };
  }

  const businessId = typeof res.data?.business_id === "string" ? res.data.business_id : null;
  if (businessId) {
    await supabaseFetch<unknown>(
      config,
      `/rest/v1/businesses?id=eq.${encodeURIComponent(businessId)}&owner_id=eq.${encodeURIComponent(auth.user.id)}`,
      {
        method: "PATCH",
        accessToken: auth.accessToken,
        body: {
          business_category: businessCategory,
          description: description || null,
          services_offered: servicesOffered,
          website: website || null,
          logo_url: logoUrl,
          photos,
          is_directory_listed: true,
        },
      }
    );
  }

  revalidatePath("/business");
  revalidatePath("/business-hub");
  return { ok: true, message: "Business profile created and listed on EasyLife Business Hub!", data: res.data };
}

/**
 * 2. Update Business Hub Profile, Products/Services, Contact, Logo & Photos
 */
export async function updateBusinessProfileAction(
  formData: FormData
): Promise<BusinessActionResult> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "Please sign in to update your business profile." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Database configuration missing." };
  }

  const businessId = String(formData.get("businessId") || "").trim();
  const name = String(formData.get("name") || "").trim();
  const businessCategory = String(formData.get("businessCategory") || "General Services").trim();
  const description = String(formData.get("description") || "").trim();
  const servicesOffered = parseServicesOffered(String(formData.get("servicesOffered") || ""));
  const contactEmail = String(formData.get("contactEmail") || "").trim();
  const contactPhone = String(formData.get("contactPhone") || "").trim();
  const website = String(formData.get("website") || "").trim();
  const address = String(formData.get("address") || "").trim();
  const city = String(formData.get("city") || "Port Harcourt").trim();
  const state = String(formData.get("state") || "Rivers State").trim();
  const logoUrl = String(formData.get("logoUrl") || "").trim() || null;
  const photos = parsePhotosList(String(formData.get("photosJson") || "[]"));
  const isDirectoryListed = String(formData.get("isDirectoryListed") || "true") === "true";

  if (!businessId) {
    return { ok: false, message: "Business ID is required." };
  }
  if (!name || name.length < 2) {
    return { ok: false, message: "Business name must be at least 2 characters." };
  }
  if (!contactEmail || !contactEmail.includes("@")) {
    return { ok: false, message: "Please enter a valid contact email address." };
  }

  const res = await supabaseFetch<Array<Record<string, unknown>>>(
    config,
    `/rest/v1/businesses?id=eq.${encodeURIComponent(businessId)}&owner_id=eq.${encodeURIComponent(auth.user.id)}`,
    {
      method: "PATCH",
      accessToken: auth.accessToken,
      headers: { Prefer: "return=representation" },
      body: {
        name,
        business_category: businessCategory,
        industry: businessCategory,
        description: description || null,
        services_offered: servicesOffered,
        contact_email: contactEmail.toLowerCase(),
        contact_phone: contactPhone || null,
        website: website || null,
        address: address || null,
        city,
        state,
        logo_url: logoUrl,
        photos,
        is_directory_listed: isDirectoryListed,
        updated_at: new Date().toISOString(),
      },
    }
  );

  if (!res.ok) {
    return { ok: false, message: `Could not update business profile: ${res.message}` };
  }

  if (!Array.isArray(res.data) || res.data.length === 0) {
    return {
      ok: false,
      message: "You do not have permission to edit this business profile.",
    };
  }

  const updated = res.data[0];
  revalidatePath("/business");
  revalidatePath("/business-hub");
  if (typeof updated?.slug === "string") {
    revalidatePath(`/business-hub/${updated.slug}`);
  }

  return {
    ok: true,
    message: "Business profile saved and updated on Business Hub!",
    data: updated,
  };
}

/**
 * 3. Fetch promotions/deals created by or belonging to a business
 */
export async function fetchBusinessPromotions(
  businessId: string
): Promise<BusinessPromotionRow[]> {
  const auth = await getAuthenticatedUser();
  if (!auth) return [];

  const config = getSupabasePublicConfig();
  if (!config) return [];

  const res = await supabaseFetch<BusinessPromotionRow[]>(
    config,
    `/rest/v1/business_promotions?business_id=eq.${encodeURIComponent(businessId)}&deleted_at=is.null&order=created_at.desc`,
    { accessToken: auth.accessToken }
  );

  return res.ok && Array.isArray(res.data) ? res.data : [];
}

/**
 * 4. Publish a new promotion, discount, or seasonal deal
 */
export async function createBusinessPromotionAction(
  formData: FormData
): Promise<BusinessActionResult> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "Please sign in to publish a promotion." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Database configuration missing." };
  }

  const businessId = String(formData.get("businessId") || "").trim();
  const title = String(formData.get("title") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const discountPercentageRaw = String(formData.get("discountPercentage") || "").trim();
  const discountCode = String(formData.get("discountCode") || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "");
  const conditions = String(formData.get("conditions") || "").trim();
  const endDateRaw = String(formData.get("endDate") || "").trim();

  if (!businessId || !title || title.length < 4) {
    return { ok: false, message: "Please provide a clear promotion title (at least 4 characters)." };
  }
  if (!description || description.length < 10) {
    return { ok: false, message: "Please describe your offer in at least 10 characters." };
  }

  // Verify user owns this business
  const bizCheck = await supabaseFetch<Array<{ id: string; slug: string }>>(
    config,
    `/rest/v1/businesses?id=eq.${encodeURIComponent(businessId)}&owner_id=eq.${encodeURIComponent(auth.user.id)}&select=id,slug&limit=1`,
    { accessToken: auth.accessToken }
  );
  if (!bizCheck.ok || !Array.isArray(bizCheck.data) || bizCheck.data.length === 0) {
    return { ok: false, message: "You can only publish promotions for a business you own." };
  }

  // Enforce backend Business Subscription entitlement for max active promotions
  const entitlements = await resolveBusinessEntitlements(businessId, auth.user.id);
  const activePromosRes = await supabaseFetch<Array<{ id: string }>>(
    config,
    `/rest/v1/business_promotions?business_id=eq.${encodeURIComponent(businessId)}&is_active=eq.true&select=id`,
    { accessToken: auth.accessToken }
  );
  const activePromoCount = activePromosRes.ok && Array.isArray(activePromosRes.data) ? activePromosRes.data.length : 0;
  if (activePromoCount >= entitlements.maxActivePromos) {
    return {
      ok: false,
      message: `Your current plan (${entitlements.planName}) allows up to ${entitlements.maxActivePromos} active promotion${entitlements.maxActivePromos === 1 ? "" : "s"}. Deactivate an older promotion or upgrade your Business Subscription to publish more.`,
    };
  }

  const parsedPct = discountPercentageRaw ? Number.parseInt(discountPercentageRaw, 10) : null;
  const discountPercentage =
    parsedPct !== null && Number.isFinite(parsedPct) && parsedPct > 0 && parsedPct <= 100
      ? parsedPct
      : null;

  const slug = `${makeSlug(title)}-${Date.now().toString(36)}`;
  const endDate = endDateRaw ? new Date(`${endDateRaw}T23:59:59Z`).toISOString() : null;

  const res = await supabaseFetch<Array<Record<string, unknown>>>(
    config,
    "/rest/v1/business_promotions",
    {
      method: "POST",
      accessToken: auth.accessToken,
      headers: { Prefer: "return=representation" },
      body: {
        business_id: businessId,
        created_by: auth.user.id,
        title,
        slug,
        description,
        discount_percentage: discountPercentage,
        discount_code: discountCode || null,
        conditions: conditions || null,
        start_date: new Date().toISOString(),
        end_date: endDate,
        is_active: true,
        moderation_status: "approved",
      },
    }
  );

  if (!res.ok) {
    return { ok: false, message: `Could not publish promotion: ${res.message}` };
  }

  revalidatePath("/business");
  revalidatePath("/business-hub");
  if (bizCheck.data[0]?.slug) {
    revalidatePath(`/business-hub/${bizCheck.data[0].slug}`);
  }

  return {
    ok: true,
    message: "Promotion published and live on Business Hub!",
    data: res.data?.[0],
  };
}

/**
 * 5. Pause or activate an existing promotion
 */
export async function toggleBusinessPromotionAction(
  promotionId: string,
  isActive: boolean
): Promise<BusinessActionResult> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "Please sign in first." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Database configuration missing." };
  }

  const res = await supabaseFetch<Array<Record<string, unknown>>>(
    config,
    `/rest/v1/business_promotions?id=eq.${encodeURIComponent(promotionId)}&created_by=eq.${encodeURIComponent(auth.user.id)}`,
    {
      method: "PATCH",
      accessToken: auth.accessToken,
      headers: { Prefer: "return=representation" },
      body: {
        is_active: isActive,
        updated_at: new Date().toISOString(),
      },
    }
  );

  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
    return { ok: false, message: "Could not update promotion status." };
  }

  revalidatePath("/business");
  revalidatePath("/business-hub");
  return {
    ok: true,
    message: isActive ? "Promotion is now live." : "Promotion paused.",
    data: res.data[0],
  };
}

/**
 * 6. Delete (archive) a promotion
 */
export async function deleteBusinessPromotionAction(
  promotionId: string
): Promise<BusinessActionResult> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "Please sign in first." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Database configuration missing." };
  }

  const res = await supabaseFetch<Array<Record<string, unknown>>>(
    config,
    `/rest/v1/business_promotions?id=eq.${encodeURIComponent(promotionId)}&created_by=eq.${encodeURIComponent(auth.user.id)}`,
    {
      method: "PATCH",
      accessToken: auth.accessToken,
      headers: { Prefer: "return=representation" },
      body: {
        is_active: false,
        deleted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    }
  );

  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
    return { ok: false, message: "Could not delete promotion." };
  }

  revalidatePath("/business");
  revalidatePath("/business-hub");
  return { ok: true, message: "Promotion removed." };
}

/**
 * 7. Fetch user's owned or managed businesses
 */
export async function fetchUserBusinesses() {
  const auth = await getAuthenticatedUser();
  if (!auth) return [];

  const config = getSupabasePublicConfig();
  if (!config) return [];

  const userId = encodeURIComponent(auth.user.id);
  const [ownedRes, memberRes] = await Promise.all([
    supabaseFetch<Array<Record<string, unknown>>>(
      config,
      `/rest/v1/businesses?owner_id=eq.${userId}&deleted_at=is.null&select=*&order=created_at.desc`,
      { accessToken: auth.accessToken }
    ),
    supabaseFetch<Array<{ business?: Record<string, unknown> | null }>>(
      config,
      `/rest/v1/business_members?user_id=eq.${userId}&is_active=eq.true&select=business:businesses(*)`,
      { accessToken: auth.accessToken }
    ),
  ]);

  const byId = new Map<string, Record<string, unknown>>();
  if (ownedRes.ok && Array.isArray(ownedRes.data)) {
    for (const biz of ownedRes.data) {
      if (typeof biz.id === "string") {
        byId.set(biz.id, biz);
      }
    }
  }
  if (memberRes.ok && Array.isArray(memberRes.data)) {
    for (const row of memberRes.data) {
      const biz = row?.business;
      if (biz && typeof biz.id === "string" && !biz.deleted_at && !byId.has(biz.id)) {
        byId.set(biz.id, biz);
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) =>
    String(b.created_at || "").localeCompare(String(a.created_at || ""))
  );
}

/**
 * 8. Get active business for the authenticated user
 */
export async function getActiveBusiness(): Promise<Record<string, any> | null> {
  const businesses = await fetchUserBusinesses();
  if (businesses && businesses.length > 0) {
    return businesses[0] ?? null;
  }

  return null;
}
