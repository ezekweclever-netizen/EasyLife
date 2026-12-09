import React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";
import {
  getCustomerBookingsPaginated,
  getCustomerPayments,
  getCustomerProfile,
} from "@/lib/supabase/customer";
import { getUnreadMessageCount } from "@/lib/supabase/messages";
import { getUnreadNotificationCount } from "@/lib/supabase/notifications";
import { CustomerHeader } from "@/components/customer/customer-header";
import { CustomerProfileHub } from "@/components/customer/customer-profile-hub";
import {
  type CustomerNotificationPrefs,
  type CustomerSavedAddress,
} from "@/app/actions/profile";

const DEFAULT_NOTIFICATION_PREFS: CustomerNotificationPrefs = {
  bookingUpdates: true,
  newMessages: true,
  paymentReceipts: true,
  serviceTips: false,
  emailAlerts: true,
};

export const metadata: Metadata = {
  title: "Profile & Settings — EasyLife",
  description:
    "Manage your personal details, profile photo, saved addresses, payment history, notification preferences, and password.",
};

async function getCustomerUserMetadata(accessToken: string): Promise<{
  savedAddresses: CustomerSavedAddress[];
  notificationPrefs: CustomerNotificationPrefs;
}> {
  const config = getSupabasePublicConfig();
  if (!config) {
    return { savedAddresses: [], notificationPrefs: DEFAULT_NOTIFICATION_PREFS };
  }

  const res = await supabaseFetch<{
    user_metadata?: {
      saved_addresses?: CustomerSavedAddress[];
      notification_preferences?: Partial<CustomerNotificationPrefs>;
    };
  }>(config, "/auth/v1/user", { accessToken });

  const meta = res.ok ? res.data?.user_metadata : undefined;
  const savedAddresses = Array.isArray(meta?.saved_addresses) ? meta.saved_addresses : [];
  const rawPrefs = meta?.notification_preferences || {};

  return {
    savedAddresses,
    notificationPrefs: {
      bookingUpdates: rawPrefs.bookingUpdates ?? DEFAULT_NOTIFICATION_PREFS.bookingUpdates,
      newMessages: rawPrefs.newMessages ?? DEFAULT_NOTIFICATION_PREFS.newMessages,
      paymentReceipts: true,
      serviceTips: rawPrefs.serviceTips ?? DEFAULT_NOTIFICATION_PREFS.serviceTips,
      emailAlerts: rawPrefs.emailAlerts ?? DEFAULT_NOTIFICATION_PREFS.emailAlerts,
    },
  };
}

interface CustomerProfilePageProps {
  searchParams: Promise<{
    tab?: string;
  }>;
}

const VALID_PROFILE_TABS = new Set(["personal", "addresses", "payments", "notifications", "security"]);

export default async function CustomerProfilePage({ searchParams }: CustomerProfilePageProps) {
  const { tab } = await searchParams;
  const initialSection = (tab && VALID_PROFILE_TABS.has(tab) ? tab : "personal") as
    | "personal"
    | "addresses"
    | "payments"
    | "notifications"
    | "security";

  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/profile");
  }

  const [
    profile,
    userMeta,
    payments,
    allBookingsRes,
    completedBookingsRes,
    unreadNotifCount,
    unreadMsgCount,
  ] = await Promise.all([
    getCustomerProfile(auth.user.id, auth.accessToken),
    getCustomerUserMetadata(auth.accessToken),
    getCustomerPayments(auth.user.id, auth.accessToken, 25),
    getCustomerBookingsPaginated(auth.user.id, auth.accessToken, { statusFilter: "all", limit: 1 }),
    getCustomerBookingsPaginated(auth.user.id, auth.accessToken, { statusFilter: "completed", limit: 1 }),
    getUnreadNotificationCount(auth.user.id, auth.accessToken),
    getUnreadMessageCount(auth.user.id, auth.accessToken),
  ]);

  if (profile?.primary_role === "professional") {
    redirect("/pro/profile");
  }

  // Seed initial addresses from profile.address_line if user hasn't saved custom list yet
  const initialAddresses: CustomerSavedAddress[] =
    userMeta.savedAddresses.length > 0
      ? userMeta.savedAddresses
      : profile?.address_line
      ? [
          {
            id: "addr-primary",
            label: "Home",
            addressLine: profile.address_line,
            city: profile.city || "Port Harcourt",
            isDefault: true,
          },
        ]
      : [];

  return (
    <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#15181C] pb-24 md:pb-12 text-[#1F2328] dark:text-[#FAF7F3]">
      <CustomerHeader
        user={{
          id: auth.user.id,
          email: auth.user.email,
          fullName: profile?.full_name ?? undefined,
          avatarUrl: profile?.avatar_url ?? null,
          primaryRole: profile?.primary_role ?? "customer",
        }}
        unreadNotificationsCount={unreadNotifCount}
        unreadMessagesCount={unreadMsgCount}
        selectedCity={profile?.city || "Port Harcourt"}
      />

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-5 sm:py-8">
        <CustomerProfileHub
          email={auth.user.email || ""}
          avatarUrl={profile?.avatar_url ?? null}
          fullName={profile?.full_name || ""}
          displayName={profile?.display_name || ""}
          phone={profile?.phone || ""}
          city={profile?.city || "Port Harcourt"}
          addressLine={profile?.address_line || ""}
          initialAddresses={initialAddresses}
          initialNotificationPrefs={userMeta.notificationPrefs}
          payments={payments}
          totalBookingsCount={allBookingsRes.totalCount}
          completedBookingsCount={completedBookingsRes.totalCount}
          initialSection={initialSection}
        />
      </main>
    </div>
  );
}
