"use client";

import React, { useMemo, useState } from "react";
import type { SupportEnquiryRecord } from "@/lib/support/support-service";
import {
  getSupportIssueCategoryLabel,
  SUPPORT_ISSUE_CATEGORIES,
} from "@/lib/support/support-config";

interface AdminSupportManagerProps {
  initialEnquiries: SupportEnquiryRecord[];
  canEdit: boolean;
}

function normalizeStatus(status: string): "received" | "in_progress" | "resolved" {
  if (status === "in_progress") return "in_progress";
  if (status === "resolved" || status === "closed") return "resolved";
  return "received";
}

export function AdminSupportManager({
  initialEnquiries,
  canEdit,
}: AdminSupportManagerProps) {
  const [enquiries, setEnquiries] = useState<SupportEnquiryRecord[]>(initialEnquiries);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialEnquiries[0]?.id || null);
  const [notesDraft, setNotesDraft] = useState<string>(
    initialEnquiries[0]?.internal_notes || initialEnquiries[0]?.resolution_notes || ""
  );
  const [statusDraft, setStatusDraft] = useState<"received" | "in_progress" | "resolved">(
    initialEnquiries[0] ? normalizeStatus(initialEnquiries[0].status) : "received"
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enquiries.filter((e) => {
      const norm = normalizeStatus(e.status);
      if (statusFilter !== "all" && norm !== statusFilter) return false;
      if (categoryFilter !== "all" && (e.issue_category || e.category) !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        e.ticket_ref.toLowerCase().includes(q) ||
        e.subject.toLowerCase().includes(q) ||
        (e.sender_name || "").toLowerCase().includes(q) ||
        (e.sender_email || "").toLowerCase().includes(q) ||
        (e.booking_reference || "").toLowerCase().includes(q) ||
        (e.transaction_reference || "").toLowerCase().includes(q)
      );
    });
  }, [enquiries, statusFilter, categoryFilter, search]);

  const selected = enquiries.find((e) => e.id === selectedId) || filtered[0] || null;

  function selectItem(item: SupportEnquiryRecord) {
    setSelectedId(item.id);
    setStatusDraft(normalizeStatus(item.status));
    setNotesDraft(item.internal_notes || item.resolution_notes || "");
    setFeedback(null);
  }

  async function handleSaveUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/support", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enquiryId: selected.id,
          status: statusDraft,
          internalNotes: notesDraft,
          resolutionNotes: statusDraft === "resolved" ? notesDraft : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, text: json.error || "Failed to update support enquiry." });
        return;
      }
      setEnquiries((prev) =>
        prev.map((item) =>
          item.id === selected.id
            ? {
                ...item,
                status: statusDraft,
                internal_notes: notesDraft,
                resolution_notes: statusDraft === "resolved" ? notesDraft : item.resolution_notes,
              }
            : item
        )
      );
      setFeedback({ ok: true, text: `Support enquiry ${selected.ticket_ref} marked as ${statusDraft.replace("_", " ")}.` });
    } finally {
      setSaving(false);
    }
  }

  const counts = useMemo(() => {
    let received = 0;
    let inProgress = 0;
    let resolved = 0;
    for (const e of enquiries) {
      const s = normalizeStatus(e.status);
      if (s === "received") received++;
      else if (s === "in_progress") inProgress++;
      else resolved++;
    }
    return { total: enquiries.length, received, inProgress, resolved };
  }, [enquiries]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#E8590C]/15 text-[#E8590C]">
            Direct Customer Care
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
            Customer Support Enquiries
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Review website contact-form enquiries, check booking or transaction references, record internal support notes, and assist users directly.
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <span className="text-xs text-slate-500 block">Total Enquiries</span>
          <span className="text-2xl font-black text-slate-900 dark:text-white">{counts.total}</span>
        </div>
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <span className="text-xs text-amber-700 dark:text-amber-300 block">Received (New)</span>
          <span className="text-2xl font-black text-amber-600">{counts.received}</span>
        </div>
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <span className="text-xs text-blue-700 dark:text-blue-300 block">In Progress</span>
          <span className="text-2xl font-black text-blue-600">{counts.inProgress}</span>
        </div>
        <div className="bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-4">
          <span className="text-xs text-emerald-700 dark:text-emerald-300 block">Resolved</span>
          <span className="text-2xl font-black text-emerald-600">{counts.resolved}</span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search reference, email, booking ref, or subject..."
          className="flex-1 min-w-[220px] h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#252A30] text-xs"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#252A30] text-xs font-semibold"
        >
          <option value="all">All Statuses</option>
          <option value="received">Received</option>
          <option value="in_progress">In Progress</option>
          <option value="resolved">Resolved</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#252A30] text-xs font-semibold"
        >
          <option value="all">All Categories</option>
          {SUPPORT_ISSUE_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {/* Master-Detail List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 dark:border-[#343B44] text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Enquiries ({filtered.length})
          </div>
          {filtered.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              No customer support enquiries match your current filter.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
              {filtered.map((item) => {
                const norm = normalizeStatus(item.status);
                const isSelected = selected?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectItem(item)}
                    className={`w-full text-left p-3.5 transition cursor-pointer ${
                      isSelected
                        ? "bg-[#FFF5EE] dark:bg-[#E8590C]/15"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        {item.ticket_ref}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          norm === "resolved"
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : norm === "in_progress"
                              ? "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                              : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                        }`}
                      >
                        {norm.replace("_", " ")}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white mt-1 truncate">
                      {item.subject}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {item.sender_name || "Customer"} • {getSupportIssueCategoryLabel(item.issue_category || item.category)}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-[#252A30] border border-slate-200 dark:border-[#343B44] rounded-2xl p-5 space-y-5">
          {!selected ? (
            <p className="text-xs text-slate-500 text-center py-12">
              Select a support enquiry to view details and record internal support notes.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-[#343B44] pb-4">
                <div>
                  <span className="font-mono text-xs font-bold text-[#E8590C]">
                    {selected.ticket_ref}
                  </span>
                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {selected.subject}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Submitted {new Date(selected.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {selected.sender_email && (
                    <a
                      href={`mailto:${selected.sender_email}?subject=${encodeURIComponent(`Re: [${selected.ticket_ref}] ${selected.subject}`)}`}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold hover:border-[#E8590C]"
                    >
                      Email User
                    </a>
                  )}
                  {selected.sender_phone && (
                    <a
                      href={`https://wa.me/${selected.sender_phone.replace(/\D/g, "").replace(/^0/, "234")}?text=${encodeURIComponent(`Hello ${selected.sender_name || ""}, following up on your EasyLife Support request ${selected.ticket_ref}.`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-[#25D366] text-white text-xs font-bold"
                    >
                      WhatsApp User ↗
                    </a>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-900/50 rounded-xl p-3.5 border border-slate-200 dark:border-slate-800">
                <div>
                  <span className="text-slate-400 block">Sender</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {selected.sender_name || "—"} ({selected.account_type?.replace(/_/g, " ") || "customer"})
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Email / Phone</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {selected.sender_email || "—"} {selected.sender_phone ? `• ${selected.sender_phone}` : ""}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Issue Category</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {getSupportIssueCategoryLabel(selected.issue_category || selected.category)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Booking / Transaction Ref</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {selected.booking_reference || "—"} / {selected.transaction_reference || "—"}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                  Submitted Description
                </span>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                  {selected.user_message}
                </div>
              </div>

              {selected.attachment_signed_url && (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs">
                  <span className="font-semibold truncate">
                    Attachment: {selected.attachment_name || "Supporting file"}
                  </span>
                  <a
                    href={selected.attachment_signed_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1 rounded-lg bg-slate-900 text-white font-bold shrink-0"
                  >
                    View File ↗
                  </a>
                </div>
              )}

              {feedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold border ${
                    feedback.ok
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : "bg-red-50 border-red-200 text-red-800"
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <form onSubmit={handleSaveUpdate} className="space-y-3 border-t border-slate-200 dark:border-[#343B44] pt-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                      Enquiry Status
                    </label>
                    <select
                      disabled={!canEdit}
                      value={statusDraft}
                      onChange={(e) => setStatusDraft(e.target.value as any)}
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-xs font-bold"
                    >
                      <option value="received">Received</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    Internal Support Notes
                  </label>
                  <textarea
                    rows={3}
                    disabled={!canEdit}
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    placeholder="Record outreach notes, WhatsApp follow-up, or resolution summary..."
                    className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#14171A] text-xs"
                  />
                </div>

                {canEdit && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2.5 rounded-xl bg-[#E8590C] hover:bg-[#C84A06] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {saving ? "Saving..." : "Update Support Enquiry"}
                  </button>
                )}
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
