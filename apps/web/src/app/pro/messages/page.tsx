import React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getProfessionalProfile } from "@/lib/supabase/pro";
import {
  createOrGetBookingConversation,
  getConversationWithMessages,
  getUserConversations,
} from "@/lib/supabase/messages";
import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";
import { ChatClient } from "@/components/messaging/chat-client";

export const metadata: Metadata = {
  title: "Messages — EasyLife Pro",
  description: "Chat with customers in real time, share job photos, and coordinate site visits.",
};

interface ProMessagesPageProps {
  searchParams: Promise<{
    conversationId?: string;
    bookingRef?: string;
  }>;
}

export default async function ProMessagesPage({ searchParams }: ProMessagesPageProps) {
  const { conversationId, bookingRef } = await searchParams;
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login?next=/pro/messages");
  }

  const profile = await getProfessionalProfile(auth.user.id, auth.accessToken);
  if (!profile) {
    redirect("/pro/register");
  }

  let conversations = await getUserConversations(auth.user.id, auth.accessToken);
  let targetConvId = conversationId || null;

  if (!targetConvId && bookingRef) {
    const match = conversations.find((c) => c.booking_reference === bookingRef);
    if (match) {
      targetConvId = match.id;
    } else {
      const config = getSupabasePublicConfig();
      if (config) {
        const bookingRes = await supabaseFetch<Array<{ id: string }>>(
          config,
          `/rest/v1/bookings?select=id&reference_code=eq.${encodeURIComponent(
            bookingRef
          )}&limit=1`,
          {
            method: "GET",
            accessToken: auth.accessToken,
          }
        );

        if (bookingRes.ok && bookingRes.data && bookingRes.data.length > 0 && bookingRes.data[0]) {
          const created = await createOrGetBookingConversation(
            bookingRes.data[0].id,
            auth.accessToken
          );
          if (created.success && created.conversationId) {
            targetConvId = created.conversationId;
            conversations = await getUserConversations(auth.user.id, auth.accessToken);
          }
        }
      }
    }
  }

  const activeConversation = targetConvId
    ? await getConversationWithMessages(targetConvId, auth.user.id, auth.accessToken)
    : null;

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="px-1">
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#1F2328] dark:text-[#FAF7F3] tracking-tight">
          Messages
        </h1>
        <p className="hidden sm:block text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
          Real-time conversations with customers — request fault photos, clarify scope, and coordinate arrivals.
        </p>
      </div>

      <ChatClient
        currentUserId={auth.user.id}
        initialConversations={conversations}
        activeConversation={activeConversation}
        basePath="/pro/messages"
      />
    </div>
  );
}
