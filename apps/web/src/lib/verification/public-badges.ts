/**
 * Public Active Verification Badge Lookup & Cache Revalidation Helpers (Stage 3)
 *
 * Strictly backed by `public.public_active_verification_badges` view, which
 * returns ONLY administrator-approved, active, unexpired (`expires_at > now()`)
 * verification badges.
 */

import { revalidatePath } from "next/cache";
import type { VerificationCategory } from "@easylife/shared-types";
import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";

export interface ActivePublicBadge {
  user_id: string;
  category: VerificationCategory;
  badge_label: string;
  activated_at: string;
  expires_at: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Batch-fetches active, admin-approved, unexpired paid verification badges
 * for a list of user IDs in a single PostgREST query.
 */
export async function getActiveVerificationBadgesByUserIds(
  userIds: ReadonlyArray<string | null | undefined>,
  expectedCategory?: VerificationCategory
): Promise<Map<string, ActivePublicBadge>> {
  const map = new Map<string, ActivePublicBadge>();
  const uniqueIds = Array.from(
    new Set(
      userIds
        .filter((id): id is string => typeof id === "string" && UUID_RE.test(id.trim()))
        .map((id) => id.trim())
    )
  );
  if (uniqueIds.length === 0) return map;

  const config = getSupabasePublicConfig();
  if (!config) return map;

  const filters = [`user_id=in.(${uniqueIds.join(",")})`];
  if (expectedCategory) {
    if (expectedCategory === "business" || expectedCategory === "employer") {
      filters.push("category=in.(business,employer)");
    } else {
      filters.push(`category=eq.${encodeURIComponent(expectedCategory)}`);
    }
  }

  const res = await supabaseFetch<ActivePublicBadge[]>(
    config,
    `/rest/v1/public_active_verification_badges?${filters.join("&")}&select=user_id,category,badge_label,activated_at,expires_at`
  );

  if (!res.ok || !Array.isArray(res.data)) {
    return map;
  }

  const nowMs = Date.now();
  for (const row of res.data) {
    if (!row.expires_at || Date.parse(row.expires_at) <= nowMs) continue;
    map.set(row.user_id, row);
  }
  return map;
}

/**
 * Fetches a single user's active, unexpired public verification badge.
 */
export async function getActiveVerificationBadgeForUser(
  userId: string | null | undefined,
  expectedCategory?: VerificationCategory
): Promise<ActivePublicBadge | null> {
  if (!userId || !UUID_RE.test(userId.trim())) return null;
  const map = await getActiveVerificationBadgesByUserIds([userId], expectedCategory);
  return map.get(userId.trim()) ?? null;
}

/**
 * Immediately invalidates cached public profiles, search results, Business Hub
 * listings, job listings, and dashboards whenever a badge activates, expires,
 * is suspended, reinstated, or revoked.
 */
export function revalidatePublicBadgeSurfaces(): void {
  const paths: Array<{ path: string; type?: "page" | "layout" }> = [
    { path: "/" },
    { path: "/services", type: "layout" },
    { path: "/explore-services" },
    { path: "/professionals", type: "layout" },
    { path: "/business-hub", type: "layout" },
    { path: "/jobs", type: "layout" },
    { path: "/dashboard" },
    { path: "/pro/dashboard" },
    { path: "/business" },
    { path: "/business/jobs" },
    { path: "/admin/paid-verifications" },
  ];

  for (const item of paths) {
    try {
      if (item.type) {
        revalidatePath(item.path, item.type);
      } else {
        revalidatePath(item.path);
      }
    } catch {
      // Safe fallback when invoked outside a Next.js request context
    }
  }
}
