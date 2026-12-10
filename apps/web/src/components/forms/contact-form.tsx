"use client";

import React, { useState } from "react";
import {
  buildWhatsAppSupportUrl,
  SUPPORT_ACCOUNT_TYPES,
  SUPPORT_ISSUE_CATEGORIES,
  type SupportAccountType,
  type SupportIssueCategory,
} from "@/lib/support/support-config";
import { PILOT_CITIES } from "@/lib/validation/forms";
import { Button } from "@/components/ui/button";

interface ContactFormProps {
  defaultTopic?: string;
  defaultAccountType?: SupportAccountType;
  defaultBookingRef?: string;
  defaultTransactionRef?: string;
  defaultSubject?: string;
  defaultName?: string;
  defaultEmail?: string;
  defaultPhone?: string;
}

const VALID_CATEGORIES = new Set(SUPPORT_ISSUE_CATEGORIES.map((c) => c.value));

export function ContactForm({
  defaultTopic,
  defaultAccountType = "customer",
  defaultBookingRef = "",
  defaultTransactionRef = "",
  defaultSubject = "",
  defaultName = "",
  defaultEmail = "",
  defaultPhone = "",
}: ContactFormProps) {
  const initialCategory: SupportIssueCategory =
    defaultTopic && VALID_CATEGORIES.has(defaultTopic as SupportIssueCategory)
      ? (defaultTopic as SupportIssueCategory)
      : defaultBookingRef
        ? "booking_issue"
        : defaultTransactionRef
          ? "payment_issue"
          : "booking_issue";

  const [fullName, setFullName] = useState(defaultName);
  const [email, setEmail] = useState(defaultEmail);
  const [phone, setPhone] = useState(defaultPhone);
  const [accountType, setAccountType] = useState<SupportAccountType>(defaultAccountType);
  const [issueCategory, setIssueCategory] = useState<SupportIssueCategory>(initialCategory);
  const [city, setCity] = useState("");
  const [bookingReference, setBookingReference] = useState(defaultBookingRef);
  const [transactionReference, setTransactionReference] = useState(defaultTransactionRef);
  const [subject, setSubject] = useState(defaultSubject);
  const [description, setDescription] = useState("");
  const [attachment, setAttachment] = useState<File | null>(null);

  const [isPending, setIsPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{
    reference: string;
    message: string;
    whatsappUrl: string;
  } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsPending(true);
    setErrorMessage(null);
    setFieldErrors({});

    try {
      const fd = new FormData();
      fd.append("fullName", fullName.trim());
      fd.append("email", email.trim());
      if (phone.trim()) fd.append("phone", phone.trim());
      fd.append("accountType", accountType);
      fd.append("issueCategory", issueCategory);
      if (city.trim()) fd.append("city", city.trim());
      if (bookingReference.trim()) fd.append("bookingReference", bookingReference.trim());
      if (transactionReference.trim()) fd.append("transactionReference", transactionReference.trim());
      fd.append("subject", subject.trim());
      fd.append("description", description.trim());
      if (attachment) fd.append("attachment", attachment);

      const res = await fetch("/api/support/enquiries", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();

      if (!res.ok || !json.ok) {
        setErrorMessage(json.error || "Unable to submit your support request.");
        if (json.fieldErrors && typeof json.fieldErrors === "object") {
          setFieldErrors(json.fieldErrors);
        }
        return;
      }

      setSubmitted({
        reference: json.reference,
        message: json.message,
        whatsappUrl:
          json.whatsappUrl ||
          buildWhatsAppSupportUrl({
            accountType,
            topic: issueCategory,
            bookingReference: bookingReference || null,
            transactionReference: transactionReference || null,
            supportReference: json.reference,
          }),
      });
      setSubject("");
      setDescription("");
      setAttachment(null);
    } catch {
      setErrorMessage("Network error while submitting your request. Please try again or use WhatsApp Support.");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-300 flex items-start gap-3"
        >
          <span className="font-bold text-red-600 mt-0.5">!</span>
          <span>{errorMessage}</span>
        </div>
      )}

      {submitted && (
        <div
          role="status"
          className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-5 text-sm text-emerald-950 dark:text-emerald-100 space-y-3"
        >
          <div className="flex items-start gap-3">
            <span className="font-black text-emerald-600 text-base">✓</span>
            <div>
              <p className="font-extrabold">Support Request Submitted ({submitted.reference})</p>
              <p className="mt-1 text-xs sm:text-sm text-emerald-800 dark:text-emerald-200">
                {submitted.message}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <a
              href={submitted.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-white text-xs font-bold transition shadow-xs"
            >
              Need Immediate Help? Chat on WhatsApp ↗
            </a>
          </div>
        </div>
      )}

      {/* Name and Email */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="fullName"
            className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
          >
            Your Full Name *
          </label>
          <input
            id="fullName"
            name="fullName"
            type="text"
            autoComplete="name"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="e.g. Amaka Danladi"
            className={`w-full h-11 px-3.5 rounded-xl border text-sm text-[#1F2328] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] focus:outline-none focus:ring-2 focus:ring-[#E8590C] ${
              fieldErrors.fullName
                ? "border-red-500"
                : "border-[#E6E0D8] dark:border-[#2E343B]"
            }`}
          />
          {fieldErrors.fullName && (
            <p className="mt-1 text-xs text-red-600 font-semibold">{fieldErrors.fullName}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="email"
            className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
          >
            Registered Email Address *
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="e.g. amaka@example.com"
            className={`w-full h-11 px-3.5 rounded-xl border text-sm text-[#1F2328] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] focus:outline-none focus:ring-2 focus:ring-[#E8590C] ${
              fieldErrors.email
                ? "border-red-500"
                : "border-[#E6E0D8] dark:border-[#2E343B]"
            }`}
          />
          {fieldErrors.email && (
            <p className="mt-1 text-xs text-red-600 font-semibold">{fieldErrors.email}</p>
          )}
        </div>
      </div>

      {/* Account Type & Issue Category */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="accountType"
            className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
          >
            Account Type *
          </label>
          <select
            id="accountType"
            name="accountType"
            value={accountType}
            onChange={(e) => setAccountType(e.target.value as SupportAccountType)}
            className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm text-[#1F2328] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
          >
            {SUPPORT_ACCOUNT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="issueCategory"
            className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
          >
            Issue Category *
          </label>
          <select
            id="issueCategory"
            name="issueCategory"
            value={issueCategory}
            onChange={(e) => setIssueCategory(e.target.value as SupportIssueCategory)}
            className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm text-[#1F2328] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
          >
            {SUPPORT_ISSUE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Booking Reference & Transaction Reference */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="bookingReference"
            className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
          >
            Booking Reference (Optional)
          </label>
          <input
            id="bookingReference"
            name="bookingReference"
            type="text"
            value={bookingReference}
            onChange={(e) => setBookingReference(e.target.value)}
            placeholder="e.g. EL-BK-2026..."
            className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm font-mono text-[#1F2328] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
          />
        </div>

        <div>
          <label
            htmlFor="transactionReference"
            className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
          >
            Transaction Reference (Optional)
          </label>
          <input
            id="transactionReference"
            name="transactionReference"
            type="text"
            value={transactionReference}
            onChange={(e) => setTransactionReference(e.target.value)}
            placeholder="e.g. trx_easylife_... or EL-WDR-..."
            className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm font-mono text-[#1F2328] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
          />
        </div>
      </div>

      {/* Phone and City */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="phone"
            className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
          >
            Phone / WhatsApp Number (Optional)
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="e.g. 0802 000 0000"
            className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm text-[#1F2328] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
          />
        </div>

        <div>
          <label
            htmlFor="city"
            className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
          >
            City (Optional)
          </label>
          <select
            id="city"
            name="city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full h-11 px-3.5 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] text-sm text-[#1F2328] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
          >
            <option value="">Select city...</option>
            {PILOT_CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
            <option value="Other">Other Location in Nigeria</option>
          </select>
        </div>
      </div>

      {/* Subject */}
      <div>
        <label
          htmlFor="subject"
          className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
        >
          Subject *
        </label>
        <input
          id="subject"
          name="subject"
          type="text"
          required
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Brief summary of how we can help"
          className={`w-full h-11 px-3.5 rounded-xl border text-sm text-[#1F2328] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] focus:outline-none focus:ring-2 focus:ring-[#E8590C] ${
            fieldErrors.subject
              ? "border-red-500"
              : "border-[#E6E0D8] dark:border-[#2E343B]"
          }`}
        />
        {fieldErrors.subject && (
          <p className="mt-1 text-xs text-red-600 font-semibold">{fieldErrors.subject}</p>
        )}
      </div>

      {/* Description */}
      <div>
        <label
          htmlFor="description"
          className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
        >
          Description of the Issue *
        </label>
        <textarea
          id="description"
          name="description"
          rows={5}
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Please explain what happened, including relevant dates or details so Customer Support can assist quickly..."
          className={`w-full p-3.5 rounded-xl border text-sm text-[#1F2328] dark:text-[#FAF7F3] bg-white dark:bg-[#1F2328] focus:outline-none focus:ring-2 focus:ring-[#E8590C] ${
            fieldErrors.description
              ? "border-red-500"
              : "border-[#E6E0D8] dark:border-[#2E343B]"
          }`}
        />
        {fieldErrors.description && (
          <p className="mt-1 text-xs text-red-600 font-semibold">{fieldErrors.description}</p>
        )}
      </div>

      {/* Optional Supporting Attachment */}
      <div>
        <label
          htmlFor="attachment"
          className="block text-sm font-bold text-[#1F2328] dark:text-[#FAF7F3] mb-1.5"
        >
          Supporting Attachment (Optional — JPEG, PNG, WebP, or PDF up to 5 MB)
        </label>
        <input
          id="attachment"
          name="attachment"
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          onChange={(e) => setAttachment(e.target.files?.[0] || null)}
          className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200 hover:file:bg-slate-200"
        />
        {fieldErrors.attachment && (
          <p className="mt-1 text-xs text-red-600 font-semibold">{fieldErrors.attachment}</p>
        )}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
        <Button type="submit" disabled={isPending} className="min-h-[46px] px-6 font-bold">
          {isPending ? "Submitting Support Request..." : "Submit Support Request"}
        </Button>

        <a
          href={buildWhatsAppSupportUrl({
            accountType,
            topic: issueCategory,
            bookingReference: bookingReference || null,
            transactionReference: transactionReference || null,
          })}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center min-h-[46px] px-5 rounded-xl bg-[#25D366] hover:bg-[#1FB857] text-white text-sm font-bold transition shadow-xs"
        >
          Or Chat Immediately on WhatsApp ↗
        </a>
      </div>
    </form>
  );
}
