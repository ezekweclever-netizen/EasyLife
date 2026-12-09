import React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getCustomerProfile } from "@/lib/supabase/customer";
import {
  getConversationWithMessages,
  getUnreadMessageCount,
  getUserConversations,
} from "@/lib/supabase/messages";
import { getUnreadNotificationCount } from "@/lib/supabase/notifications";
import { CustomerHeader } from "@/components/customer/customer-header";
import { BusinessNav } from "@/components/business/business-nav";
import { ChatClient } from "@/components/messaging/chat-client";

export const metadata: Metadata = {
  title: "Messages — EasyLife",
  description: "Chat securely in real time with verified professionals and EasyLife support.",
};

interface CustomerMessagesPageProps {
  searchParams: Promise<{
    conversationId?: string;
  }>;
}

export default async function CustomerMessagesPage({ searchParams }: CustomerMessagesPageProps) {
  const { conversationId } = await searchParams;
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/messages");
  }

  const [profile, conversations, unreadNotifs, unreadMsgs] = await Promise.all([
    getCustomerProfile(auth.user.id, auth.accessToken),
    getUserConversations(auth.user.id, auth.accessToken),
    getUnreadNotificationCount(auth.user.id, auth.accessToken),
    getUnreadMessageCount(auth.user.id, auth.accessToken),
  ]);

  if (profile?.primary_role === "professional") {
    redirect(
      conversationId
        ? `/pro/messages?conversationId=${encodeURIComponent(conversationId)}`
        : "/pro/messages"
    );
  }

  const activeConversation = conversationId
    ? await getConversationWithMessages(conversationId, auth.user.id, auth.accessToken)
    : null;

  const isBusinessUser =
    profile?.primary_role === "business" || profile?.primary_role === "employer";

  return (
    <div className="min-h-screen bg-[#FAF7F3] dark:bg-[#15181C] pb-20 md:pb-10 text-[#1F2328] dark:text-[#FAF7F3]">
      {isBusinessUser ? (
        <BusinessNav
          businessName={profile?.full_name || "Business Account"}
          businessCity={profile?.city || "Port Harcourt"}
          userEmail={auth.user.email}
          avatarUrl={profile?.avatar_url ?? null}
          unreadMessagesCount={unreadMsgs}
          unreadNotificationsCount={unreadNotifs}
        />
      ) : (
        <CustomerHeader
          user={{
            id: auth.user.id,
            email: auth.user.email,
            fullName: profile?.full_name ?? undefined,
            avatarUrl: profile?.avatar_url ?? null,
            primaryRole: profile?.primary_role ?? "customer",
          }}
          unreadNotificationsCount={unreadNotifs}
          unreadMessagesCount={unreadMsgs}
          selectedCity={profile?.city || "Port Harcourt"}
        />
      )}

      <main className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-6 space-y-3 sm:space-y-4">
        <div className="flex items-center justify-between gap-2 px-1">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3] tracking-tight">
              Messages
            </h1>
            <p className="hidden sm:block text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
              Real-time conversations with your professionals and EasyLife support
            </p>
          </div>
        </div>

        <ChatClient
          currentUserId={auth.user.id}
          initialConversations={conversations}
          activeConversation={activeConversation}
          basePath="/messages"
        />
      </main>
    </div>
  );
}
