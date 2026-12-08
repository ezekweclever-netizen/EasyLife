import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import { storageService } from "@/lib/storage/storage-service";
import type { MessageDeliveryStatus } from "@easylife/shared-types";

export interface MessageItem {
  id: string;
  conversation_id: string;
  sender_id: string;
  message_type: "text" | "system" | "attachment";
  body: string;
  attachment_storage_path: string | null;
  attachment_name: string | null;
  attachment_mime_type: string | null;
  attachment_size_bytes: number | null;
  attachment_signed_url?: string | null;
  delivery_status: MessageDeliveryStatus;
  delivered_at: string | null;
  read_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConversationParticipant {
  user_id: string;
  full_name: string | null;
  role: string;
  avatar_url: string | null;
  business_name?: string | null;
  is_verified?: boolean;
  is_available?: boolean;
  city?: string | null;
}

export interface ConversationSummary {
  id: string;
  booking_id: string | null;
  booking_reference: string | null;
  booking_status: string | null;
  category_name: string | null;
  subject: string | null;
  status: "open" | "archived" | "locked";
  last_message_at: string | null;
  unread_count: number;
  last_message: {
    body: string;
    created_at: string;
    sender_id: string;
    delivery_status: MessageDeliveryStatus;
  } | null;
  other_party: ConversationParticipant | null;
  participants: ConversationParticipant[];
}

export interface ConversationDetail extends ConversationSummary {
  messages: MessageItem[];
}

interface SafeParticipantProfile {
  full_name: string | null;
  display_name: string | null;
  avatar_url: string | null;
  city: string | null;
  business_name: string | null;
  is_verified: boolean;
  is_available: boolean;
}

/**
 * Safely hydrates display-only participant fields (name, avatar, business name,
 * availability, verification) ONLY for user_ids already authorized via the caller's
 * RLS-filtered conversation_members query. Never exposes email, phone, or addresses.
 */
async function hydrateSafeParticipantProfiles(
  userIds: string[]
): Promise<Map<string, SafeParticipantProfile>> {
  const result = new Map<string, SafeParticipantProfile>();
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return result;

  const idList = uniqueIds.map((id) => `"${id}"`).join(",");
  const [profilesRes, prosRes] = await Promise.all([
    supabaseAdminFetch<
      Array<{
        id: string;
        full_name: string | null;
        display_name: string | null;
        avatar_url: string | null;
        city: string | null;
      }>
    >(
      `/rest/v1/profiles?id=in.(${idList})&select=id,full_name,display_name,avatar_url,city`
    ),
    supabaseAdminFetch<
      Array<{
        user_id: string;
        business_name: string | null;
        verification_status: string | null;
        is_available: boolean | null;
        primary_city: string | null;
      }>
    >(
      `/rest/v1/professional_profiles?user_id=in.(${idList})&deleted_at=is.null&select=user_id,business_name,verification_status,is_available,primary_city`
    ),
  ]);

  const proByUserId = new Map<
    string,
    {
      business_name: string | null;
      verification_status: string | null;
      is_available: boolean | null;
      primary_city: string | null;
    }
  >();
  if (prosRes.ok && Array.isArray(prosRes.data)) {
    for (const p of prosRes.data) {
      if (p.user_id) proByUserId.set(p.user_id, p);
    }
  }

  if (profilesRes.ok && Array.isArray(profilesRes.data)) {
    for (const prof of profilesRes.data) {
      const pro = proByUserId.get(prof.id);
      result.set(prof.id, {
        full_name: prof.display_name || prof.full_name || null,
        display_name: prof.display_name || null,
        avatar_url: prof.avatar_url || null,
        city: pro?.primary_city || prof.city || null,
        business_name: pro?.business_name || null,
        is_verified:
          pro?.verification_status === "approved" ||
          pro?.verification_status === "verified",
        is_available: Boolean(pro?.is_available),
      });
    }
  }

  return result;
}

/**
 * Fetch all active conversations for the authenticated user (shared backend for Customer & Pro)
 */
export async function getUserConversations(
  userId: string,
  accessToken: string
): Promise<ConversationSummary[]> {
  const config = getSupabasePublicConfig();
  if (!config) return [];

  // 1. Get conversation memberships for user (RLS enforced)
  const memberRes = await supabaseFetch<
    Array<{
      conversation_id: string;
      unread_count: number;
      last_read_at: string | null;
      role_in_conversation: string;
      conversations: {
        id: string;
        booking_id: string | null;
        subject: string | null;
        status: "open" | "archived" | "locked";
        last_message_at: string | null;
        created_at: string;
        bookings: {
          id: string;
          reference_code: string;
          status: string;
          service_categories: {
            name: string;
          } | null;
        } | null;
      } | null;
    }>
  >(
    config,
    "/rest/v1/conversation_members?select=conversation_id,unread_count,last_read_at,role_in_conversation,conversations(id,booking_id,subject,status,last_message_at,created_at,bookings(id,reference_code,status,service_categories!bookings_category_id_fkey(name)))&user_id=eq." +
      encodeURIComponent(userId) +
      "&order=joined_at.desc",
    {
      method: "GET",
      accessToken,
    }
  );

  if (!memberRes.ok || !Array.isArray(memberRes.data) || memberRes.data.length === 0) {
    return [];
  }

  const convIds = memberRes.data.map((m) => m.conversation_id);
  const convIdList = convIds.map((id) => `"${id}"`).join(",");

  // 2. Fetch all members across caller's authorized conversations + latest messages
  const [allMembersRes, messagesRes] = await Promise.all([
    supabaseFetch<
      Array<{
        conversation_id: string;
        user_id: string;
        role_in_conversation: string;
      }>
    >(
      config,
      `/rest/v1/conversation_members?select=conversation_id,user_id,role_in_conversation&conversation_id=in.(${convIdList})`,
      {
        method: "GET",
        accessToken,
      }
    ),
    supabaseFetch<
      Array<{
        id: string;
        conversation_id: string;
        body: string;
        created_at: string;
        sender_id: string;
        delivery_status: MessageDeliveryStatus;
      }>
    >(
      config,
      `/rest/v1/messages?select=id,conversation_id,body,created_at,sender_id,delivery_status&conversation_id=in.(${convIdList})&deleted_at=is.null&order=created_at.desc&limit=100`,
      {
        method: "GET",
        accessToken,
      }
    ),
  ]);

  const participantIds =
    allMembersRes.ok && Array.isArray(allMembersRes.data)
      ? allMembersRes.data.map((m) => m.user_id)
      : [];
  const profileMap = await hydrateSafeParticipantProfiles(participantIds);

  const membersByConv = new Map<string, ConversationParticipant[]>();
  if (allMembersRes.ok && Array.isArray(allMembersRes.data)) {
    for (const row of allMembersRes.data) {
      const safe = profileMap.get(row.user_id);
      const participant: ConversationParticipant = {
        user_id: row.user_id,
        full_name: safe?.full_name || null,
        role: row.role_in_conversation,
        avatar_url: safe?.avatar_url || null,
        business_name: safe?.business_name || null,
        is_verified: Boolean(safe?.is_verified),
        is_available: Boolean(safe?.is_available),
        city: safe?.city || null,
      };
      const list = membersByConv.get(row.conversation_id) || [];
      list.push(participant);
      membersByConv.set(row.conversation_id, list);
    }
  }

  const latestMessageByConv = new Map<
    string,
    {
      body: string;
      created_at: string;
      sender_id: string;
      delivery_status: MessageDeliveryStatus;
    }
  >();
  if (messagesRes.ok && Array.isArray(messagesRes.data)) {
    for (const msg of messagesRes.data) {
      if (!latestMessageByConv.has(msg.conversation_id)) {
        latestMessageByConv.set(msg.conversation_id, msg);
      }
    }
  }

  const summaries: ConversationSummary[] = [];

  for (const row of memberRes.data) {
    const conv = row.conversations;
    if (!conv) continue;

    const participants = membersByConv.get(conv.id) || [];
    const otherParty = participants.find((p) => p.user_id !== userId) || null;
    const lastMsg = latestMessageByConv.get(conv.id) || null;

    summaries.push({
      id: conv.id,
      booking_id: conv.booking_id,
      booking_reference: conv.bookings?.reference_code || null,
      booking_status: conv.bookings?.status || null,
      category_name: conv.bookings?.service_categories?.name || null,
      subject: conv.subject,
      status: conv.status,
      last_message_at: lastMsg?.created_at || conv.last_message_at || conv.created_at,
      unread_count: row.unread_count || 0,
      last_message: lastMsg
        ? {
            body: lastMsg.body,
            created_at: lastMsg.created_at,
            sender_id: lastMsg.sender_id,
            delivery_status: lastMsg.delivery_status || "sent",
          }
        : null,
      other_party: otherParty,
      participants,
    });
  }

  return summaries.sort((a, b) => {
    const timeA = new Date(a.last_message_at || 0).getTime();
    const timeB = new Date(b.last_message_at || 0).getTime();
    return timeB - timeA;
  });
}

/**
 * Fetch detailed conversation thread with full message history and signed image previews
 */
export async function getConversationWithMessages(
  conversationId: string,
  userId: string,
  accessToken: string
): Promise<ConversationDetail | null> {
  const config = getSupabasePublicConfig();
  if (!config) return null;

  // 1. Fetch conversation and booking (RLS enforced via caller's accessToken)
  const [convRes, membersRes, messagesRes] = await Promise.all([
    supabaseFetch<
      Array<{
        id: string;
        booking_id: string | null;
        subject: string | null;
        status: "open" | "archived" | "locked";
        last_message_at: string | null;
        created_at: string;
        bookings: {
          id: string;
          reference_code: string;
          status: string;
          service_categories: {
            name: string;
          } | null;
        } | null;
      }>
    >(
      config,
      `/rest/v1/conversations?select=id,booking_id,subject,status,last_message_at,created_at,bookings(id,reference_code,status,service_categories!bookings_category_id_fkey(name))&id=eq.${encodeURIComponent(
        conversationId
      )}&limit=1`,
      {
        method: "GET",
        accessToken,
      }
    ),
    supabaseFetch<
      Array<{
        conversation_id: string;
        user_id: string;
        role_in_conversation: string;
        unread_count: number;
      }>
    >(
      config,
      `/rest/v1/conversation_members?select=conversation_id,user_id,role_in_conversation,unread_count&conversation_id=eq.${encodeURIComponent(
        conversationId
      )}`,
      {
        method: "GET",
        accessToken,
      }
    ),
    supabaseFetch<MessageItem[]>(
      config,
      `/rest/v1/messages?select=id,conversation_id,sender_id,message_type,body,attachment_storage_path,attachment_name,attachment_mime_type,attachment_size_bytes,delivery_status,delivered_at,read_at,created_at,updated_at&conversation_id=eq.${encodeURIComponent(
        conversationId
      )}&deleted_at=is.null&order=created_at.asc&limit=150`,
      {
        method: "GET",
        accessToken,
      }
    ),
  ]);

  if (!convRes.ok || !convRes.data || convRes.data.length === 0 || !convRes.data[0]) {
    return null;
  }

  const conv = convRes.data[0];
  const memberRows = membersRes.ok && Array.isArray(membersRes.data) ? membersRes.data : [];

  // Defense in depth: ensure caller is a member of this conversation
  const callerMember = memberRows.find((r) => r.user_id === userId);
  if (!callerMember) {
    return null;
  }

  const profileMap = await hydrateSafeParticipantProfiles(memberRows.map((m) => m.user_id));

  const participants: ConversationParticipant[] = memberRows.map((row) => {
    const safe = profileMap.get(row.user_id);
    return {
      user_id: row.user_id,
      full_name: safe?.full_name || null,
      role: row.role_in_conversation,
      avatar_url: safe?.avatar_url || null,
      business_name: safe?.business_name || null,
      is_verified: Boolean(safe?.is_verified),
      is_available: Boolean(safe?.is_available),
      city: safe?.city || null,
    };
  });

  const otherParty = participants.find((p) => p.user_id !== userId) || null;
  const rawMessages = messagesRes.ok && Array.isArray(messagesRes.data) ? messagesRes.data : [];

  // Generate 1-hour signed preview URLs for image attachments so photos render inline cleanly
  const messages: MessageItem[] = await Promise.all(
    rawMessages.map(async (m) => {
      if (
        m.attachment_storage_path &&
        m.attachment_mime_type &&
        m.attachment_mime_type.startsWith("image/") &&
        !m.attachment_storage_path.startsWith("http")
      ) {
        const cleanPath = m.attachment_storage_path.startsWith("/")
          ? m.attachment_storage_path.slice(1)
          : m.attachment_storage_path;
        try {
          const { signedUrl } = await storageService.createSignedUrl(
            "message-attachments",
            cleanPath,
            3600
          );
          if (signedUrl) {
            return { ...m, attachment_signed_url: signedUrl };
          }
        } catch {
          // Non-blocking: fallback to View/Download button
        }
      }
      return m;
    })
  );

  const lastMessage = messages.length > 0 ? messages[messages.length - 1] : null;

  return {
    id: conv.id,
    booking_id: conv.booking_id,
    booking_reference: conv.bookings?.reference_code || null,
    booking_status: conv.bookings?.status || null,
    category_name: conv.bookings?.service_categories?.name || null,
    subject: conv.subject,
    status: conv.status,
    last_message_at: lastMessage?.created_at || conv.last_message_at || conv.created_at,
    unread_count: callerMember.unread_count || 0,
    last_message: lastMessage
      ? {
          body: lastMessage.body,
          created_at: lastMessage.created_at,
          sender_id: lastMessage.sender_id,
          delivery_status: lastMessage.delivery_status,
        }
      : null,
    other_party: otherParty,
    participants,
    messages,
  };
}

/**
 * Server-side helper to get total unread message count across all conversations for a user.
 */
export async function getUnreadMessageCount(
  userId: string,
  accessToken: string
): Promise<number> {
  const config = getSupabasePublicConfig();
  if (!config) return 0;

  const res = await supabaseFetch<Array<{ unread_count: number | null }>>(
    config,
    `/rest/v1/conversation_members?select=unread_count&user_id=eq.${encodeURIComponent(
      userId
    )}&unread_count=gt.0`,
    {
      method: "GET",
      accessToken,
    }
  );

  if (!res.ok || !Array.isArray(res.data)) return 0;
  return res.data.reduce((sum, row) => {
    const val = typeof row.unread_count === "number" ? row.unread_count : Number(row.unread_count || 0);
    return sum + (Number.isFinite(val) && val > 0 ? val : 0);
  }, 0);
}

/**
 * Server-side helper to create or retrieve a booking conversation
 */
export async function createOrGetBookingConversation(
  bookingId: string,
  accessToken: string
): Promise<{ success: boolean; conversationId?: string; message?: string }> {
  const config = getSupabasePublicConfig();
  if (!config) return { success: false, message: "Configuration unavailable." };

  const res = await supabaseFetch<{
    success: boolean;
    conversation_id: string;
    booking_id: string;
    booking_reference: string;
  }>(
    config,
    "/rest/v1/rpc/create_or_get_booking_conversation",
    {
      method: "POST",
      accessToken,
      body: {
        p_booking_id: bookingId,
      },
    }
  );

  if (!res.ok) {
    return { success: false, message: res.message };
  }

  return { success: true, conversationId: res.data.conversation_id };
}

/**
 * Server-side helper to create or retrieve a direct inquiry conversation
 * between a customer and a verified/discoverable professional (using the exact
 * same `conversations` and `conversation_members` tables — no duplicate system).
 */
export async function createOrGetDirectProConversation(
  customerUserId: string,
  professionalId: string
): Promise<{ success: boolean; conversationId?: string; message?: string }> {
  // 1. Resolve professional profile & user_id
  const proRes = await supabaseAdminFetch<
    Array<{
      id: string;
      user_id: string;
      business_name: string;
      verification_status: string;
    }>
  >(
    `/rest/v1/professional_profiles?id=eq.${encodeURIComponent(
      professionalId
    )}&deleted_at=is.null&limit=1&select=id,user_id,business_name,verification_status`
  );

  if (!proRes.ok || !Array.isArray(proRes.data) || !proRes.data[0]) {
    return { success: false, message: "Professional profile not found." };
  }

  const pro = proRes.data[0];
  if (pro.user_id === customerUserId) {
    return { success: false, message: "You cannot start a conversation with your own account." };
  }

  // 2. Check if an open direct conversation (booking_id IS NULL) already exists between both users
  const [custMemRes, proMemRes] = await Promise.all([
    supabaseAdminFetch<Array<{ conversation_id: string }>>(
      `/rest/v1/conversation_members?user_id=eq.${encodeURIComponent(
        customerUserId
      )}&select=conversation_id`
    ),
    supabaseAdminFetch<Array<{ conversation_id: string }>>(
      `/rest/v1/conversation_members?user_id=eq.${encodeURIComponent(
        pro.user_id
      )}&select=conversation_id`
    ),
  ]);

  const custConvIds = new Set(
    custMemRes.ok && Array.isArray(custMemRes.data)
      ? custMemRes.data.map((r) => r.conversation_id)
      : []
  );
  const sharedConvIds = (
    proMemRes.ok && Array.isArray(proMemRes.data) ? proMemRes.data : []
  )
    .map((r) => r.conversation_id)
    .filter((id) => custConvIds.has(id));

  if (sharedConvIds.length > 0) {
    const existingRes = await supabaseAdminFetch<Array<{ id: string }>>(
      `/rest/v1/conversations?id=in.(${sharedConvIds
        .map((id) => `"${id}"`)
        .join(",")})&booking_id=is.null&status=eq.open&order=created_at.desc&limit=1&select=id`
    );
    if (existingRes.ok && Array.isArray(existingRes.data) && existingRes.data[0]?.id) {
      return { success: true, conversationId: existingRes.data[0].id };
    }
  }

  // 3. Create new open direct conversation in the shared `conversations` table
  const nowIso = new Date().toISOString();
  const createConvRes = await supabaseAdminFetch<Array<{ id: string }>>(
    "/rest/v1/conversations",
    {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        booking_id: null,
        subject: `Inquiry with ${pro.business_name}`,
        status: "open",
        last_message_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
        metadata: {
          source: "professional_profile",
          professional_id: pro.id,
        },
      },
    }
  );

  if (!createConvRes.ok || !Array.isArray(createConvRes.data) || !createConvRes.data[0]?.id) {
    return {
      success: false,
      message: createConvRes.ok ? "Failed to create conversation." : createConvRes.message,
    };
  }

  const conversationId = createConvRes.data[0].id;

  // 4. Add both customer and professional as conversation_members
  const addMembersRes = await supabaseAdminFetch("/rest/v1/conversation_members", {
    method: "POST",
    body: [
      {
        conversation_id: conversationId,
        user_id: customerUserId,
        role_in_conversation: "customer",
        joined_at: nowIso,
      },
      {
        conversation_id: conversationId,
        user_id: pro.user_id,
        role_in_conversation: "professional",
        joined_at: nowIso,
      },
    ],
  });

  if (!addMembersRes.ok) {
    return { success: false, message: "Failed to initialize conversation participants." };
  }

  return { success: true, conversationId };
}
