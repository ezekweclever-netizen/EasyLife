import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import {
  getConversationWithMessages,
  getUnreadMessageCount,
  getUserConversations,
} from "@/lib/supabase/messages";

export const dynamic = "force-dynamic";

/**
 * Shared Real-Time Messaging Sync Endpoint (Customer + Professional).
 * Strictly enforces user authentication and PostgreSQL RLS via caller's accessToken.
 */
export async function GET(request: NextRequest) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const conversationId = request.nextUrl.searchParams.get("conversationId")?.trim() || null;

  const [conversations, activeConversation, unreadMessagesCount] = await Promise.all([
    getUserConversations(auth.user.id, auth.accessToken),
    conversationId
      ? getConversationWithMessages(conversationId, auth.user.id, auth.accessToken)
      : Promise.resolve(null),
    getUnreadMessageCount(auth.user.id, auth.accessToken),
  ]);

  return NextResponse.json(
    {
      conversations,
      activeConversation,
      unreadMessagesCount,
      syncedAt: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
