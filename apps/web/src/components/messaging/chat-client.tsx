"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  ConversationDetail,
  ConversationSummary,
  MessageItem,
} from "@/lib/supabase/messages";
import { markConversationReadAction, sendMessageAction } from "@/app/actions/messages";
import { getFileAccessUrlAction, uploadFileAction } from "@/app/actions/storage";

interface ChatClientProps {
  currentUserId: string;
  initialConversations: ConversationSummary[];
  activeConversation: ConversationDetail | null;
  basePath: "/messages" | "/pro/messages";
}

interface LocalPendingMessage extends MessageItem {
  _localStatus?: "sending" | "failed";
  _retryText?: string;
  _retryFile?: File | null;
}

const POLL_INTERVAL_MS = 3000;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];

function formatMessageTime(isoString: string): string {
  try {
    return new Date(isoString).toLocaleTimeString("en-NG", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Africa/Lagos",
    });
  } catch {
    return "";
  }
}

function formatDaySeparator(isoString: string, hasMounted: boolean): string {
  try {
    const d = new Date(isoString);
    if (hasMounted) {
      const now = new Date();
      const todayStr = now.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
      const msgStr = d.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
      if (msgStr === todayStr) return "Today";
      const yest = new Date(now.getTime() - 86400000).toLocaleDateString("en-CA", {
        timeZone: "Africa/Lagos",
      });
      if (msgStr === yest) return "Yesterday";
    }
    return d.toLocaleDateString("en-NG", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "Africa/Lagos",
    });
  } catch {
    return "";
  }
}

function formatListDate(isoString: string | null | undefined, hasMounted: boolean): string {
  if (!isoString) return "";
  try {
    const d = new Date(isoString);
    if (hasMounted) {
      const now = new Date();
      const todayStr = now.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
      const msgStr = d.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
      if (msgStr === todayStr) {
        return d.toLocaleTimeString("en-NG", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Africa/Lagos",
        });
      }
    }
    return d.toLocaleDateString("en-NG", {
      month: "short",
      day: "numeric",
      timeZone: "Africa/Lagos",
    });
  } catch {
    return "";
  }
}

function getPartyName(conv: ConversationSummary | ConversationDetail): string {
  return (
    conv.other_party?.business_name ||
    conv.other_party?.full_name ||
    conv.subject ||
    "EasyLife Conversation"
  );
}

function getPartyInitial(name: string): string {
  return (name.trim().charAt(0) || "E").toUpperCase();
}

function isImageMime(mime?: string | null): boolean {
  return Boolean(mime && mime.toLowerCase().startsWith("image/"));
}

function dispatchUnreadSync(unreadMessages: number) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("easylife:unread-sync", {
        detail: { unreadMessages },
      })
    );
  }
}

export function ChatClient({
  currentUserId,
  initialConversations,
  activeConversation,
  basePath,
}: ChatClientProps) {
  const router = useRouter();
  const [conversations, setConversations] = useState<ConversationSummary[]>(initialConversations);
  const [selectedConv, setSelectedConv] = useState<ConversationDetail | null>(activeConversation);
  const [pendingMessages, setPendingMessages] = useState<LocalPendingMessage[]>([]);
  const [messageText, setMessageText] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [hasMounted, setHasMounted] = useState(false);
  const [syncStatus, setSyncStatus] = useState<"live" | "reconnecting">("live");

  // Attachment composer state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedFilePreviewUrl, setSelectedFilePreviewUrl] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; name: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messageInputRef = useRef<HTMLInputElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const selectedConvIdRef = useRef<string | null>(activeConversation?.id || null);
  const lastReadAttemptRef = useRef<string | null>(null);
  const prevMsgCountRef = useRef<number>(activeConversation?.messages.length || 0);
  const authExpiredRef = useRef(false);

  useEffect(() => {
    selectedConvIdRef.current = selectedConv?.id || null;
  }, [selectedConv?.id]);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  // Clean up object URL for composer file preview
  useEffect(() => {
    if (!selectedFile || !isImageMime(selectedFile.type)) {
      setSelectedFilePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setSelectedFilePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior, block: "end" });
    });
  }, []);

  // Keep latest message visible when mobile keyboard opens (visualViewport resize)
  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    const handleViewportResize = () => {
      if (selectedConvIdRef.current) {
        scrollToBottom("auto");
      }
    };
    vv.addEventListener("resize", handleViewportResize);
    return () => vv.removeEventListener("resize", handleViewportResize);
  }, [scrollToBottom]);

  // Sync from server props when route changes externally
  useEffect(() => {
    setConversations(initialConversations);
  }, [initialConversations]);

  useEffect(() => {
    if (activeConversation) {
      setSelectedConv(activeConversation);
      selectedConvIdRef.current = activeConversation.id;
      prevMsgCountRef.current = activeConversation.messages.length;
      scrollToBottom("auto");
    }
  }, [activeConversation, scrollToBottom]);

  // Shared real-time sync fetcher (powers both Customer and Professional dashboards)
  const syncFromServer = useCallback(
    async (explicitConvId?: string | null, showLoader = false) => {
      if (authExpiredRef.current) return;
      const targetId =
        explicitConvId !== undefined ? explicitConvId : selectedConvIdRef.current;

      if (showLoader) setIsLoadingThread(true);

      try {
        const qs = targetId ? `?conversationId=${encodeURIComponent(targetId)}` : "";
        const res = await fetch(`/api/messages/sync${qs}`, {
          method: "GET",
          cache: "no-store",
        });

        if (res.status === 401) {
          authExpiredRef.current = true;
          return;
        }

        if (!res.ok) {
          setSyncStatus("reconnecting");
          return;
        }

        const data = (await res.json()) as {
          conversations?: ConversationSummary[];
          activeConversation?: ConversationDetail | null;
          unreadMessagesCount?: number;
        };

        setSyncStatus("live");

        if (Array.isArray(data.conversations)) {
          setConversations(data.conversations);
        }

        if (typeof data.unreadMessagesCount === "number") {
          dispatchUnreadSync(data.unreadMessagesCount);
        }

        // Only update active thread if it matches the currently open conversation ID
        if (targetId && targetId === selectedConvIdRef.current && data.activeConversation) {
          const incoming = data.activeConversation;
          setSelectedConv((prev) => {
            // Preserve local signed URLs if already cached to avoid image flicker
            if (!prev || prev.id !== incoming.id) return incoming;
            return incoming;
          });

          // Remove any pending optimistic messages whose real server counterpart arrived
          setPendingMessages((prev) =>
            prev.filter((pm) => {
              if (pm.conversation_id !== incoming.id) return true;
              if (pm._localStatus === "failed") return true;
              const matched = incoming.messages.some(
                (sm) =>
                  sm.sender_id === pm.sender_id &&
                  sm.body === pm.body &&
                  Math.abs(
                    new Date(sm.created_at).getTime() - new Date(pm.created_at).getTime()
                  ) < 60000
              );
              return !matched;
            })
          );

          // Automatically mark inbound unread messages as read while thread is open
          const hasUnreadInbound =
            incoming.unread_count > 0 ||
            incoming.messages.some(
              (m) => m.sender_id !== currentUserId && m.delivery_status !== "read"
            );
          const readKey = `${incoming.id}:${incoming.messages.length}:${incoming.unread_count}`;
          if (hasUnreadInbound && lastReadAttemptRef.current !== readKey) {
            lastReadAttemptRef.current = readKey;
            markConversationReadAction(incoming.id).then((markRes) => {
              if (markRes.success) {
                setConversations((prev) => {
                  const updated = prev.map((c) =>
                    c.id === incoming.id ? { ...c, unread_count: 0 } : c
                  );
                  const total = updated.reduce((acc, c) => acc + (c.unread_count || 0), 0);
                  dispatchUnreadSync(total);
                  return updated;
                });
              }
            });
          }
        }
      } catch {
        setSyncStatus("reconnecting");
      } finally {
        if (showLoader) setIsLoadingThread(false);
      }
    },
    [currentUserId]
  );

  // On desktop initial load (when no conversationId in URL), auto-open first thread;
  // on mobile (< 768px), keep the user cleanly on the Conversations List first!
  useEffect(() => {
    if (
      hasMounted &&
      !selectedConv &&
      conversations.length > 0 &&
      typeof window !== "undefined" &&
      window.innerWidth >= 768
    ) {
      const firstId = conversations[0]?.id;
      if (firstId) {
        selectedConvIdRef.current = firstId;
        router.replace(`${basePath}?conversationId=${encodeURIComponent(firstId)}`, {
          scroll: false,
        });
        syncFromServer(firstId, true);
      }
    }
  }, [hasMounted, selectedConv, conversations, basePath, router, syncFromServer]);

  // Mark active conversation read on initial open if it has unread messages
  useEffect(() => {
    if (!selectedConv) return;
    const hasUnread =
      selectedConv.unread_count > 0 ||
      selectedConv.messages.some(
        (m) => m.sender_id !== currentUserId && m.delivery_status !== "read"
      );
    if (hasUnread) {
      markConversationReadAction(selectedConv.id).then((res) => {
        if (res.success) {
          setConversations((prev) => {
            const updated = prev.map((c) =>
              c.id === selectedConv.id ? { ...c, unread_count: 0 } : c
            );
            dispatchUnreadSync(updated.reduce((acc, c) => acc + (c.unread_count || 0), 0));
            return updated;
          });
        }
      });
    }
  }, [selectedConv?.id, selectedConv?.unread_count, currentUserId]);

  // Real-time background sync interval (visible tabs only, plus instant sync on focus/online)
  useEffect(() => {
    const tick = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      syncFromServer(selectedConvIdRef.current, false);
    };

    const timer = window.setInterval(tick, POLL_INTERVAL_MS);
    const onFocus = () => tick();
    const onOnline = () => tick();
    const onVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [syncFromServer]);

  // Merge server messages + local optimistic/failed messages without duplicates
  const displayedMessages = useMemo<LocalPendingMessage[]>(() => {
    if (!selectedConv) return [];
    const serverMsgs: LocalPendingMessage[] = selectedConv.messages;
    const seenIds = new Set(serverMsgs.map((m) => m.id));
    const localForConv = pendingMessages.filter(
      (pm) => pm.conversation_id === selectedConv.id && !seenIds.has(pm.id)
    );
    return [...serverMsgs, ...localForConv];
  }, [selectedConv, pendingMessages]);

  // Auto-scroll when new messages arrive
  useEffect(() => {
    if (displayedMessages.length > prevMsgCountRef.current) {
      scrollToBottom("smooth");
    }
    prevMsgCountRef.current = displayedMessages.length;
  }, [displayedMessages.length, scrollToBottom]);

  // Filter conversation list
  const filteredConversations = useMemo(() => {
    if (!searchQuery.trim()) return conversations;
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      const otherName = c.other_party?.full_name?.toLowerCase() || "";
      const bizName = c.other_party?.business_name?.toLowerCase() || "";
      const ref = c.booking_reference?.toLowerCase() || "";
      const subj = c.subject?.toLowerCase() || "";
      const cat = c.category_name?.toLowerCase() || "";
      const last = c.last_message?.body?.toLowerCase() || "";
      return (
        otherName.includes(q) ||
        bizName.includes(q) ||
        ref.includes(q) ||
        subj.includes(q) ||
        cat.includes(q) ||
        last.includes(q)
      );
    });
  }, [conversations, searchQuery]);

  const totalUnread = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unread_count || 0), 0),
    [conversations]
  );

  const handleSelectConversation = async (convId: string) => {
    setErrorMsg(null);
    selectedConvIdRef.current = convId;
    router.replace(`${basePath}?conversationId=${encodeURIComponent(convId)}`, {
      scroll: false,
    });
    // Optimistically zero unread badge in list
    setConversations((prev) => {
      const next = prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c));
      dispatchUnreadSync(next.reduce((sum, c) => sum + (c.unread_count || 0), 0));
      return next;
    });
    await syncFromServer(convId, true);
    scrollToBottom("auto");
  };

  const handleBackToList = () => {
    setErrorMsg(null);
    selectedConvIdRef.current = null;
    setSelectedConv(null);
    router.replace(basePath, { scroll: false });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_ATTACHMENT_BYTES) {
      setErrorMsg("Attachment exceeds the 8 MB maximum file size.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      setErrorMsg("Supported formats: JPG, PNG, WebP photos or PDF documents.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setErrorMsg(null);
    setSelectedFile(file);
  };

  const transmitMessage = async (
    convId: string,
    textToSend: string,
    fileToSend: File | null,
    existingTempId?: string
  ) => {
    const tempId = existingTempId || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const localBlobUrl =
      fileToSend && isImageMime(fileToSend.type) ? URL.createObjectURL(fileToSend) : null;

    const optimistic: LocalPendingMessage = {
      id: tempId,
      conversation_id: convId,
      sender_id: currentUserId,
      message_type: fileToSend ? "attachment" : "text",
      body: textToSend || (fileToSend ? `Attachment: ${fileToSend.name}` : ""),
      attachment_storage_path: localBlobUrl,
      attachment_signed_url: localBlobUrl,
      attachment_name: fileToSend?.name || null,
      attachment_mime_type: fileToSend?.type || null,
      attachment_size_bytes: fileToSend?.size || null,
      delivery_status: "sending",
      delivered_at: null,
      read_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      _localStatus: "sending",
      _retryText: textToSend,
      _retryFile: fileToSend,
    };

    setPendingMessages((prev) =>
      existingTempId
        ? prev.map((m) => (m.id === tempId ? optimistic : m))
        : [...prev, optimistic]
    );
    setIsSending(true);
    setErrorMsg(null);
    scrollToBottom("smooth");

    try {
      const formData = new FormData();
      formData.append("conversationId", convId);
      formData.append("body", textToSend);

      if (fileToSend) {
        const uploadData = new FormData();
        uploadData.append("file", fileToSend);
        uploadData.append("bucketId", "message-attachments");
        const uploaded = await uploadFileAction(uploadData);
        if (!uploaded.success || !uploaded.path) {
          throw new Error(uploaded.error || "Failed to upload attachment.");
        }
        formData.append("messageType", "attachment");
        formData.append("attachmentName", fileToSend.name);
        formData.append("attachmentMimeType", fileToSend.type);
        formData.append("attachmentSizeBytes", String(fileToSend.size));
        formData.append("attachmentPath", uploaded.path);
      }

      const res = await sendMessageAction({ status: "idle", message: "" }, formData);
      if (res.status === "error") {
        throw new Error(res.message || "Message could not be delivered.");
      }

      // Immediately sync with server so real persisted message ID replaces temp bubble cleanly
      await syncFromServer(convId, false);
      setPendingMessages((prev) => prev.filter((m) => m.id !== tempId));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to send message. Please retry.";
      setErrorMsg(msg);
      setPendingMessages((prev) =>
        prev.map((m) =>
          m.id === tempId
            ? { ...m, _localStatus: "failed" as const }
            : m
        )
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConv || selectedConv.status === "locked") return;
    if (!messageText.trim() && !selectedFile) return;

    const textToSend = messageText.trim();
    const fileToSend = selectedFile;

    setMessageText("");
    setSelectedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";

    await transmitMessage(selectedConv.id, textToSend, fileToSend);
    messageInputRef.current?.focus();
  };

  const handleOpenOrDownloadAttachment = async (
    storagePath: string,
    fileName?: string | null,
    download = false
  ) => {
    setErrorMsg(null);
    let url = storagePath;
    if (
      !storagePath.startsWith("blob:") &&
      !storagePath.startsWith("http://") &&
      !storagePath.startsWith("https://")
    ) {
      const res = await getFileAccessUrlAction("message-attachments", storagePath);
      if (!res.success || !res.url) {
        setErrorMsg(res.error || "Unable to open attachment right now.");
        return;
      }
      url = res.url;
    }

    if (download) {
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName || "attachment";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    window.open(url, "_blank", "noopener,noreferrer");
  };

  const activePartyName = selectedConv ? getPartyName(selectedConv) : "";
  const activePartyAvatar = selectedConv?.other_party?.avatar_url || null;
  const activeIsAvailable = Boolean(selectedConv?.other_party?.is_available);

  return (
    <>
      <div className="bg-white dark:bg-[#1F2328] rounded-2xl sm:rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] shadow-xs overflow-hidden flex flex-col md:flex-row h-[calc(100dvh-11.5rem)] sm:h-[calc(100dvh-12.5rem)] md:h-[min(78dvh,760px)] min-h-[440px]">
        {/* LEFT PANE: CONVERSATION LIST (Full-width on mobile when no thread is open) */}
        <aside
          aria-label="Conversation List"
          className={`w-full md:w-80 lg:w-96 border-r border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#181B1F] flex-col min-h-0 ${
            selectedConv ? "hidden md:flex" : "flex flex-1 md:flex-none"
          }`}
        >
          {/* List Header & Search */}
          <div className="p-3.5 sm:p-4 border-b border-[#E6E0D8] dark:border-[#2E343B] space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-[#4A525C] dark:text-[#C3C8CF]">
                  Chats ({filteredConversations.length})
                </span>
                {totalUnread > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#E8590C] text-white text-[10px] font-bold">
                    {totalUnread} unread
                  </span>
                )}
              </div>
              <span
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#4A525C] dark:text-[#C3C8CF]"
                title={syncStatus === "live" ? "Live sync active" : "Reconnecting..."}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    syncStatus === "live" ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
                  }`}
                />
                {syncStatus === "live" ? "Live" : "Syncing"}
              </span>
            </div>

            <div className="relative">
              <input
                type="search"
                placeholder="Search conversations..."
                aria-label="Search conversations"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-3.5 py-2.5 pl-9 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-base sm:text-xs text-[#1F2328] dark:text-[#FAF7F3] placeholder:text-[#4A525C]/70 dark:placeholder:text-[#C3C8CF]/60 focus:outline-none focus:ring-2 focus:ring-[#E8590C] min-h-[42px]"
              />
              <svg
                className="w-4 h-4 text-[#4A525C] dark:text-[#C3C8CF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </div>
          </div>

          {/* Scrollable Conversations */}
          <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-[#E6E0D8]/70 dark:divide-[#2E343B]">
            {filteredConversations.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] mx-auto flex items-center justify-center text-xl">
                  💬
                </div>
                <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                  {searchQuery ? "No matching conversations" : "No conversations yet"}
                </p>
                <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] max-w-xs mx-auto">
                  {basePath === "/messages"
                    ? "Open any professional profile or booking and tap Message Professional to start chatting."
                    : "Customer inquiries and booking messages will appear here automatically."}
                </p>
                {basePath === "/messages" && !searchQuery && (
                  <div className="pt-1">
                    <Link
                      href="/services"
                      className="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold transition-colors min-h-[40px]"
                    >
                      Explore Professionals
                    </Link>
                  </div>
                )}
              </div>
            ) : (
              filteredConversations.map((c) => {
                const isSelected = selectedConv?.id === c.id;
                const partyName = getPartyName(c);
                const avatarUrl = c.other_party?.avatar_url || null;
                const isAvailable = Boolean(c.other_party?.is_available);

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectConversation(c.id)}
                    className={`w-full text-left p-3.5 sm:p-4 transition-colors flex items-start gap-3 cursor-pointer min-h-[76px] ${
                      isSelected
                        ? "bg-[#FCEBDD]/70 dark:bg-[#E8590C]/15 border-l-4 border-l-[#E8590C]"
                        : "hover:bg-white/80 dark:hover:bg-[#1F2328]/80"
                    }`}
                  >
                    {/* Avatar + Availability Dot */}
                    <div className="relative shrink-0">
                      <div className="w-11 h-11 rounded-full bg-[#1F2328] text-white font-bold text-sm flex items-center justify-center overflow-hidden border border-[#E6E0D8] dark:border-[#2E343B]">
                        {avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={avatarUrl}
                            alt={partyName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          getPartyInitial(partyName)
                        )}
                      </div>
                      {isAvailable && (
                        <span
                          title="Available"
                          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-[#FAF7F3] dark:ring-[#181B1F]"
                        />
                      )}
                    </div>

                    {/* Thread Meta */}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-[#1F2328] dark:text-[#FAF7F3] truncate flex items-center gap-1">
                          <span className="truncate">{partyName}</span>
                          {c.other_party?.is_verified && (
                            <span
                              className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-black shrink-0"
                              title="Verified Professional"
                            >
                              ✓
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF] shrink-0">
                          {formatListDate(c.last_message_at, hasMounted)}
                        </span>
                      </div>

                      {c.booking_reference && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-[#E6E0D8]/80 dark:bg-[#2E343B] text-[#1F2328] dark:text-[#FAF7F3] font-mono font-bold text-[10px]">
                            #{c.booking_reference}
                          </span>
                          {c.category_name && (
                            <span className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF] truncate">
                              {c.category_name}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-xs line-clamp-1 flex-1 ${
                            c.unread_count > 0
                              ? "font-semibold text-[#1F2328] dark:text-[#FAF7F3]"
                              : "text-[#4A525C] dark:text-[#C3C8CF]"
                          }`}
                        >
                          {c.last_message ? (
                            <>
                              {c.last_message.sender_id === currentUserId && (
                                <span className="opacity-75 mr-1">You:</span>
                              )}
                              {c.last_message.body}
                            </>
                          ) : (
                            <span className="italic opacity-75">Tap to start chatting</span>
                          )}
                        </p>

                        {c.unread_count > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#E8590C] text-white font-extrabold text-[10px] flex items-center justify-center shrink-0">
                            {c.unread_count > 99 ? "99+" : c.unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT PANE: ACTIVE CHAT THREAD */}
        <section
          aria-label="Active Conversation"
          className={`flex-1 flex-col min-w-0 min-h-0 bg-white dark:bg-[#1F2328] ${
            selectedConv ? "flex" : "hidden md:flex"
          }`}
        >
          {selectedConv ? (
            <>
              {/* Pinned Chat Header */}
              <div className="px-3 py-3 sm:px-4 sm:py-3.5 border-b border-[#E6E0D8] dark:border-[#2E343B] flex items-center justify-between gap-2 bg-white dark:bg-[#1F2328] shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  {/* Mobile Back Button */}
                  <button
                    type="button"
                    onClick={handleBackToList}
                    aria-label="Back to conversations"
                    className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-[#1F2328] dark:text-[#FAF7F3] hover:bg-[#FAF7F3] dark:hover:bg-[#15181C] shrink-0 cursor-pointer"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M15 19l-7-7 7-7"
                      />
                    </svg>
                  </button>

                  {/* Other Party Avatar */}
                  <div className="relative shrink-0">
                    <div className="w-10 h-10 rounded-full bg-[#1F2328] text-white font-bold text-sm flex items-center justify-center overflow-hidden border border-[#E6E0D8] dark:border-[#2E343B]">
                      {activePartyAvatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={activePartyAvatar}
                          alt={activePartyName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        getPartyInitial(activePartyName)
                      )}
                    </div>
                    {activeIsAvailable && (
                      <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#1F2328]" />
                    )}
                  </div>

                  {/* Name, Status & Booking Ref */}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-sm sm:text-base font-bold text-[#1F2328] dark:text-[#FAF7F3] truncate">
                        {activePartyName}
                      </h2>
                      {selectedConv.other_party?.is_verified && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 shrink-0">
                          Verified
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] sm:text-xs text-[#4A525C] dark:text-[#C3C8CF] truncate">
                      {selectedConv.booking_reference
                        ? `Booking #${selectedConv.booking_reference}${
                            selectedConv.category_name ? ` · ${selectedConv.category_name}` : ""
                          }`
                        : activeIsAvailable
                        ? "Available for inquiries"
                        : selectedConv.other_party?.city
                        ? `${selectedConv.other_party.city} · Direct inquiry`
                        : "Direct conversation"}
                    </p>
                  </div>
                </div>

                {/* Booking Link Pill (when linked to a booking) */}
                {selectedConv.booking_id && (
                  <Link
                    href={
                      basePath === "/pro/messages"
                        ? `/pro/jobs/${selectedConv.booking_id}`
                        : `/bookings/${selectedConv.booking_id}`
                    }
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-xs font-bold text-[#E8590C] hover:border-[#E8590C] transition-colors shrink-0 min-h-[38px]"
                  >
                    <span className="hidden sm:inline">View Booking</span>
                    <span className="sm:hidden">Booking</span>
                    <span aria-hidden="true">&rarr;</span>
                  </Link>
                )}
              </div>

              {/* Scrollable Messages History */}
              <div
                ref={messagesContainerRef}
                className="flex-1 overflow-y-auto overscroll-contain px-3.5 py-4 sm:px-6 sm:py-5 space-y-3 bg-[#FAF7F3]/70 dark:bg-[#15181C]/70"
              >
                {isLoadingThread && (
                  <div className="text-center py-6 text-xs text-[#4A525C] dark:text-[#C3C8CF]">
                    Loading conversation...
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300 font-medium flex items-center justify-between gap-2"
                  >
                    <span>{errorMsg}</span>
                    <button
                      type="button"
                      onClick={() => setErrorMsg(null)}
                      className="font-bold text-red-700 dark:text-red-300 px-1 cursor-pointer"
                      aria-label="Dismiss error"
                    >
                      ✕
                    </button>
                  </div>
                )}

                {!isLoadingThread && displayedMessages.length === 0 ? (
                  <div className="text-center py-12 space-y-2">
                    <div className="w-12 h-12 rounded-2xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] mx-auto flex items-center justify-center text-xl">
                      👋
                    </div>
                    <p className="text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                      Start the conversation with {activePartyName}
                    </p>
                    <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] max-w-xs mx-auto">
                      Send a message or attach a photo to clarify work scope, pricing, or arrival timing.
                    </p>
                  </div>
                ) : (
                  displayedMessages.map((m, idx) => {
                    const isMine = m.sender_id === currentUserId;
                    const prev = idx > 0 ? displayedMessages[idx - 1] : null;
                    const dayLabel = formatDaySeparator(m.created_at, hasMounted);
                    const prevDayLabel = prev ? formatDaySeparator(prev.created_at, hasMounted) : "";
                    const showDaySeparator = dayLabel && dayLabel !== prevDayLabel;
                    const isImg = isImageMime(m.attachment_mime_type);
                    const previewUrl = m.attachment_signed_url || (m.attachment_storage_path?.startsWith("blob:") ? m.attachment_storage_path : null);
                    const isFailed = m._localStatus === "failed";

                    return (
                      <React.Fragment key={m.id}>
                        {showDaySeparator && (
                          <div className="flex justify-center py-1">
                            <span className="px-3 py-0.5 rounded-full text-[11px] font-semibold bg-[#E6E0D8]/80 dark:bg-[#2E343B] text-[#4A525C] dark:text-[#C3C8CF]">
                              {dayLabel}
                            </span>
                          </div>
                        )}

                        <div
                          className={`flex flex-col ${isMine ? "items-end" : "items-start"} space-y-1`}
                        >
                          <div
                            className={`max-w-[86%] sm:max-w-[74%] px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-2xl text-sm space-y-2 shadow-xs break-words [overflow-wrap:anywhere] min-w-0 ${
                              isMine
                                ? isFailed
                                  ? "bg-red-600 text-white rounded-br-sm"
                                  : "bg-[#E8590C] text-white rounded-br-sm"
                                : "bg-white dark:bg-[#1F2328] text-[#1F2328] dark:text-[#FAF7F3] border border-[#E6E0D8] dark:border-[#2E343B] rounded-bl-sm"
                            }`}
                          >
                            {/* Inline Image Attachment Preview */}
                            {m.attachment_storage_path && isImg && (
                              <div className="space-y-1.5">
                                {previewUrl ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxImage({
                                        url: previewUrl,
                                        name: m.attachment_name || "Shared photo",
                                      })
                                    }
                                    className="block rounded-xl overflow-hidden border border-black/10 dark:border-white/10 max-w-full cursor-pointer"
                                  >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={previewUrl}
                                      alt={m.attachment_name || "Shared image"}
                                      className="max-h-56 w-auto max-w-full object-cover rounded-xl"
                                    />
                                  </button>
                                ) : null}
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="truncate opacity-90">
                                    🖼️ {m.attachment_name || "Photo"}
                                  </span>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenOrDownloadAttachment(
                                          m.attachment_storage_path!,
                                          m.attachment_name,
                                          false
                                        )
                                      }
                                      className="font-bold underline cursor-pointer"
                                    >
                                      View
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleOpenOrDownloadAttachment(
                                          m.attachment_storage_path!,
                                          m.attachment_name,
                                          true
                                        )
                                      }
                                      className="font-bold underline cursor-pointer"
                                    >
                                      Download
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Non-Image Document Attachment */}
                            {m.attachment_storage_path && !isImg && (
                              <div
                                className={`p-2.5 rounded-xl border text-xs flex items-center gap-2.5 ${
                                  isMine
                                    ? "bg-black/15 border-white/25 text-white"
                                    : "bg-[#FAF7F3] dark:bg-[#15181C] border-[#E6E0D8] dark:border-[#2E343B] text-[#1F2328] dark:text-[#FAF7F3]"
                                }`}
                              >
                                <span className="text-base shrink-0">📎</span>
                                <div className="min-w-0 flex-1">
                                  <p className="font-bold truncate text-xs">
                                    {m.attachment_name || "Document"}
                                  </p>
                                  {m.attachment_size_bytes && (
                                    <p className="text-[10px] opacity-80">
                                      {(m.attachment_size_bytes / 1024).toFixed(1)} KB
                                    </p>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleOpenOrDownloadAttachment(
                                      m.attachment_storage_path!,
                                      m.attachment_name,
                                      true
                                    )
                                  }
                                  className="text-xs font-bold underline cursor-pointer shrink-0"
                                >
                                  Download
                                </button>
                              </div>
                            )}

                            {/* Message Body */}
                            {m.body && (
                              <p className="whitespace-pre-wrap break-words leading-relaxed">
                                {m.body}
                              </p>
                            )}
                          </div>

                          {/* Timestamp, Delivery/Read Status & Failed Retry */}
                          <div className="flex items-center gap-1.5 px-1 text-[11px] text-[#4A525C] dark:text-[#C3C8CF]">
                            <span>{formatMessageTime(m.created_at)}</span>
                            {isMine && !isFailed && (
                              <span
                                title={`Status: ${m.delivery_status}`}
                                className="inline-flex items-center"
                              >
                                {m.delivery_status === "sending" && "Sending…"}
                                {m.delivery_status === "sent" && "✓"}
                                {m.delivery_status === "delivered" && "✓✓"}
                                {m.delivery_status === "read" && (
                                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                                    ✓✓ Read
                                  </span>
                                )}
                              </span>
                            )}
                            {isFailed && (
                              <button
                                type="button"
                                onClick={() =>
                                  transmitMessage(
                                    m.conversation_id,
                                    m._retryText ?? m.body,
                                    m._retryFile ?? null,
                                    m.id
                                  )
                                }
                                className="text-red-600 dark:text-red-400 font-bold underline cursor-pointer"
                              >
                                Failed · Tap to retry
                              </button>
                            )}
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Pinned Bottom Message Composer */}
              {selectedConv.status === "locked" ? (
                <div className="p-3.5 border-t border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#181B1F] text-center text-xs font-semibold text-[#4A525C] dark:text-[#C3C8CF] shrink-0">
                  This conversation is closed for new messages.
                </div>
              ) : (
                <form
                  onSubmit={handleSendMessage}
                  className="p-2.5 sm:p-3.5 border-t border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] space-y-2 shrink-0"
                >
                  {/* Selected Attachment Preview Bar */}
                  {selectedFile && (
                    <div className="flex items-center justify-between gap-2 bg-[#FCEBDD]/70 dark:bg-[#E8590C]/20 border border-[#E8590C]/30 rounded-xl px-3 py-2 text-xs text-[#1F2328] dark:text-[#FAF7F3]">
                      <div className="flex items-center gap-2 min-w-0">
                        {selectedFilePreviewUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={selectedFilePreviewUrl}
                            alt={selectedFile.name}
                            className="w-9 h-9 rounded-lg object-cover shrink-0 border border-black/10"
                          />
                        ) : (
                          <span className="text-base shrink-0">📎</span>
                        )}
                        <div className="min-w-0">
                          <p className="font-bold truncate">{selectedFile.name}</p>
                          <p className="text-[10px] opacity-80">
                            {(selectedFile.size / 1024).toFixed(1)} KB
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                        aria-label="Remove attachment"
                        className="w-7 h-7 rounded-lg bg-white/80 dark:bg-[#15181C] text-red-600 font-bold flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  )}

                  {/* Input Row (16px text on mobile prevents iOS auto-zoom) */}
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleFileChange}
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      aria-label="Attach photo or document"
                    />

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      title="Attach photo or PDF (max 8 MB)"
                      aria-label="Attach photo or document"
                      className="w-11 h-11 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-[#4A525C] dark:text-[#C3C8CF] hover:border-[#E8590C] hover:text-[#E8590C] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13"
                        />
                      </svg>
                    </button>

                    <input
                      ref={messageInputRef}
                      type="text"
                      placeholder="Write a message..."
                      aria-label="Write a message"
                      value={messageText}
                      onChange={(e) => setMessageText(e.target.value)}
                      onFocus={() => scrollToBottom("auto")}
                      className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3] dark:bg-[#15181C] text-base sm:text-sm text-[#1F2328] dark:text-[#FAF7F3] placeholder:text-[#4A525C]/70 dark:placeholder:text-[#C3C8CF]/60 focus:outline-none focus:ring-2 focus:ring-[#E8590C] min-h-[44px]"
                    />

                    <button
                      type="submit"
                      disabled={isSending || (!messageText.trim() && !selectedFile)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 h-11 rounded-xl font-bold text-sm bg-[#E8590C] text-white hover:bg-[#C84A06] transition-colors disabled:opacity-50 shrink-0 shadow-xs cursor-pointer"
                    >
                      <span>{isSending ? "..." : "Send"}</span>
                      <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                        />
                      </svg>
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-16 h-16 rounded-2xl bg-[#FCEBDD] dark:bg-[#E8590C]/20 text-[#E8590C] flex items-center justify-center text-2xl">
                💬
              </div>
              <h3 className="text-base font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                Select a Conversation
              </h3>
              <p className="text-xs sm:text-sm text-[#4A525C] dark:text-[#C3C8CF] max-w-sm">
                Pick a conversation from the left to read messages, share photos, and coordinate bookings in real time.
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Image Lightbox Preview Modal */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.name}
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/85 p-4 flex flex-col items-center justify-center gap-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl w-full flex flex-col items-center gap-3"
          >
            <div className="w-full flex items-center justify-between text-white text-xs sm:text-sm">
              <span className="font-semibold truncate">{lightboxImage.name}</span>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={lightboxImage.url}
                  download={lightboxImage.name}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-[#E8590C] hover:bg-[#C84A06] text-white font-bold text-xs"
                >
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-bold text-xs cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={lightboxImage.url}
              alt={lightboxImage.name}
              className="max-h-[80dvh] w-auto max-w-full rounded-2xl object-contain"
            />
          </div>
        </div>
      )}
    </>
  );
}
