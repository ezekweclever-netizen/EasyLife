import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  dashboardPathForRole,
  getAuthoritativeProfile,
} from "@/lib/auth/role-guard";
import { getUnreadMessageCount } from "@/lib/supabase/messages";
import { getUnreadNotificationCount } from "@/lib/supabase/notifications";
import type { PrimaryAccountRole } from "@easylife/shared-types";

const DASHBOARD_META: Record<
  PrimaryAccountRole,
  { label: string; href: string; icon: string; description: string }
> = {
  customer: {
    label: "Customer Dashboard",
    href: "/dashboard",
    icon: "👤",
    description: "Service bookings, requests & profile",
  },
  professional: {
    label: "Professional Portal",
    href: "/pro/dashboard",
    icon: "🛠️",
    description: "Assigned jobs, quotes & earnings",
  },
  business: {
    label: "Business/Employer Dashboard",
    href: "/business",
    icon: "🏢",
    description: "Business profile, listings, bookings & job recruitment",
  },
  employer: {
    label: "Business/Employer Dashboard",
    href: "/business",
    icon: "🏢",
    description: "Business profile, listings, bookings & job recruitment",
  },
  admin: {
    label: "Admin Operations",
    href: "/admin",
    icon: "🛡️",
    description: "Platform oversight & moderation",
  },
};

export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json(
      {
        authenticated: false,
        dashboardHref: "/dashboard",
        primaryRole: null,
        roles: [],
        hasProRole: false,
        hasBusinessRole: false,
        hasEmployerRole: false,
        availableDashboards: [],
        avatarUrl: null,
        fullName: null,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const [profile, unreadMessagesCount, unreadNotificationsCount] = await Promise.all([
    getAuthoritativeProfile(auth.user.id),
    getUnreadMessageCount(auth.user.id, auth.accessToken),
    getUnreadNotificationCount(auth.user.id, auth.accessToken),
  ]);
  const primaryRole: PrimaryAccountRole = profile?.primary_role || "customer";
  const dashboardHref = dashboardPathForRole(primaryRole);
  const meta = DASHBOARD_META[primaryRole];

  // Strict One Account = One Primary Role enforcement:
  // Every account receives ONLY its single authoritative primary role & dashboard.
  return NextResponse.json(
    {
      authenticated: true,
      email: auth.user.email,
      fullName: profile?.full_name || null,
      avatarUrl: profile?.avatar_url || null,
      primaryRole,
      roles: [primaryRole],
      hasProRole: primaryRole === "professional",
      hasBusinessRole: primaryRole === "business" || primaryRole === "employer",
      hasEmployerRole: primaryRole === "business" || primaryRole === "employer",
      unreadMessagesCount,
      unreadNotificationsCount,
      dashboardHref,
      availableDashboards: [
        {
          role: primaryRole,
          ...meta,
        },
      ],
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
