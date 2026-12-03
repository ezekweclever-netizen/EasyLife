"use client";

import React, { useState } from "react";
import Link from "next/link";
import { submitJobApplicationAction } from "@/app/actions/jobs";
import { uploadSingleAttachment } from "@/lib/media/compress-image";
import type { JobVacancyRow } from "@easylife/shared-types";

interface ApplyJobModalProps {
  vacancy: JobVacancyRow;
  currentUser?: {
    id: string;
    email?: string;
    fullName?: string;
  } | null;
  isOpen: boolean;
  onClose: () => void;
}

export function ApplyJobModal({
  vacancy,
  currentUser,
  isOpen,
  onClose,
}: ApplyJobModalProps) {
  const [applicantName, setApplicantName] = useState(
    currentUser?.fullName || ""
  );
  const [applicantEmail, setApplicantEmail] = useState(
    currentUser?.email || ""
  );
  const [applicantPhone, setApplicantPhone] = useState("");
  const [coverLetter, setCoverLetter] = useState("");
  const [resumeUrl, setResumeUrl] = useState("");
  const [portfolioLinks, setPortfolioLinks] = useState("");
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [cvUploadProgress, setCvUploadProgress] = useState<number>(0);
  const [uploadedCvMeta, setUploadedCvMeta] = useState<{
    storage_bucket: string;
    storage_path: string;
    file_name: string;
    mime_type: string;
    file_size_bytes: number;
  } | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionStage, setSubmissionStage] = useState("");
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [successReference, setSuccessReference] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCvSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setSubmissionError(null);
    const allowedMimes = new Set([
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ]);
    const ext = file.name.toLowerCase().split(".").pop() || "";
    const validExt = ["pdf", "doc", "docx"].includes(ext);
    const maxBytes = 5 * 1024 * 1024;

    if (!validExt || (file.type && !allowedMimes.has(file.type.toLowerCase()))) {
      setSubmissionError("Please upload your CV as a PDF, DOC, or DOCX document.");
      return;
    }
    if (file.size <= 0 || file.size > maxBytes) {
      setSubmissionError("CV document must be between 1 KB and 5 MB.");
      return;
    }

    setCvFile(file);
    setUploadedCvMeta(null);
    setCvUploadProgress(0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setSubmissionError(null);
    setFieldErrors({});

    try {
      let cvMeta = uploadedCvMeta;
      if (cvFile && !cvMeta) {
        if (!currentUser) {
          setSubmissionError("Please sign in before uploading your CV and submitting your application.");
          return;
        }
        setSubmissionStage("Uploading CV document...");
        const ext = cvFile.name.toLowerCase().split(".").pop() || "";
        const inferredMime =
          cvFile.type ||
          (ext === "pdf"
            ? "application/pdf"
            : ext === "doc"
            ? "application/msword"
            : "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
        const normalizedFile =
          cvFile.type === inferredMime
            ? cvFile
            : new File([cvFile], cvFile.name, { type: inferredMime });

        cvMeta = await uploadSingleAttachment({
          bucketId: "applicant-cvs",
          file: normalizedFile,
          onProgress: (pct) => setCvUploadProgress(pct),
        });
        setUploadedCvMeta(cvMeta);
      }

      setSubmissionStage("Submitting application...");
      const formData = new FormData();
      formData.append("vacancyId", vacancy.id);
      formData.append("applicantName", applicantName.trim());
      formData.append("applicantEmail", applicantEmail.trim());
      formData.append("applicantPhone", applicantPhone.trim());
      formData.append("coverLetter", coverLetter.trim());
      if (resumeUrl.trim()) formData.append("resumeUrl", resumeUrl.trim());
      if (portfolioLinks.trim())
        formData.append("portfolioLinks", portfolioLinks.trim());
      if (cvMeta) {
        formData.append("cvStorageBucket", cvMeta.storage_bucket);
        formData.append("cvStoragePath", cvMeta.storage_path);
        formData.append("cvFileName", cvMeta.file_name);
        formData.append("cvMimeType", cvMeta.mime_type);
        formData.append("cvFileSizeBytes", String(cvMeta.file_size_bytes));
      }

      const result = await submitJobApplicationAction(
        { status: "idle", message: "" },
        formData
      );

      if (result.status === "success" && result.referenceCode) {
        setSuccessReference(result.referenceCode);
      } else {
        setSubmissionError(result.message || "Failed to submit application.");
        if (result.fieldErrors) setFieldErrors(result.fieldErrors);
      }
    } catch (err) {
      setSubmissionError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setIsSubmitting(false);
      setSubmissionStage("");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs overflow-y-auto"
    >
      <div className="relative w-full max-w-lg bg-white dark:bg-[#1F2328] rounded-3xl border border-[#E6E0D8] dark:border-[#2E343B] shadow-2xl overflow-hidden my-8">
        {/* Modal Header */}
        <div className="p-6 border-b border-[#E6E0D8] dark:border-[#2E343B] flex items-start justify-between gap-4">
          <div>
            <span className="text-[10px] font-bold text-[#E8590C] uppercase tracking-wider">
              Apply for Position
            </span>
            <h2
              id="modal-title"
              className="text-lg font-bold text-[#1F2328] dark:text-[#FAF7F3] mt-0.5 line-clamp-1"
            >
              {vacancy.title}
            </h2>
            <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] mt-0.5">
              {vacancy.city}, {vacancy.state} • EasyLife Zero Application Fee Guarantee
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-lg p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6">
          {successReference ? (
            /* Success State */
            <div className="text-center space-y-5 py-4">
              <div className="w-16 h-16 rounded-full bg-[#FCEBDD] text-[#E8590C] mx-auto flex items-center justify-center text-3xl border border-[#E8590C]/30">
                ✓
              </div>
              <div className="space-y-1">
                <h3 className="text-xl font-bold text-[#1F2328] dark:text-[#FAF7F3]">
                  Application Submitted!
                </h3>
                <p className="text-xs text-[#4A525C] dark:text-[#C3C8CF] max-w-sm mx-auto">
                  Your details and trade pitch have been delivered directly to the hiring employer.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-[#FAF7F3] dark:bg-[#1F2328] border border-[#E6E0D8] dark:border-[#2E343B] text-left space-y-1">
                <span className="text-[10px] font-bold text-[#4A525C] dark:text-[#C3C8CF] uppercase tracking-wider">
                  Tracking Reference Code
                </span>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-base font-black text-[#E8590C]">
                    {successReference}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(successReference)}
                    className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-[#E6E0D8] dark:border-[#2E343B] hover:bg-white dark:hover:bg-slate-800 text-[#1F2328] dark:text-[#FAF7F3]"
                  >
                    Copy
                  </button>
                </div>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                <Link
                  href="/jobs/applications"
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl font-bold text-xs bg-[#E8590C] text-white hover:bg-[#C84A06] transition"
                >
                  Track My Applications &rarr;
                </Link>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl font-semibold text-xs border border-[#E6E0D8] dark:border-[#2E343B] text-[#4A525C] dark:text-[#C3C8CF] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
                >
                  Close Window
                </button>
              </div>
            </div>
          ) : (
            /* Form State */
            <form onSubmit={handleSubmit} className="space-y-4 text-xs sm:text-sm">
              {!currentUser && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                  <span>
                    You are not logged in. For your application to be tracked in your candidate dashboard, please{" "}
                    <Link
                      href={`/login?next=${encodeURIComponent(
                        `/jobs/${vacancy.slug || vacancy.id}`
                      )}`}
                      className="font-bold underline text-[#E8590C] hover:text-[#C84A06]"
                    >
                      log in or create an account
                    </Link>
                    .
                  </span>
                </div>
              )}

              {submissionError && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-xs">
                  {submissionError}
                </div>
              )}

              {/* Full Name */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Full Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={applicantName}
                  onChange={(e) => setApplicantName(e.target.value)}
                  placeholder="e.g. Chukwuma Emmanuel"
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs sm:text-sm text-[#1F2328] dark:text-[#FAF7F3] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                />
                {fieldErrors.applicantName && (
                  <p className="text-[11px] text-red-600">{fieldErrors.applicantName}</p>
                )}
              </div>

              {/* Email & Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Email Address <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={applicantEmail}
                    onChange={(e) => setApplicantEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs sm:text-sm text-[#1F2328] dark:text-[#FAF7F3] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                  />
                  {fieldErrors.applicantEmail && (
                    <p className="text-[11px] text-red-600">
                      {fieldErrors.applicantEmail}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Nigerian Phone <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={applicantPhone}
                    onChange={(e) => setApplicantPhone(e.target.value)}
                    placeholder="08031234567"
                    className="w-full px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs sm:text-sm text-[#1F2328] dark:text-[#FAF7F3] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                  />
                  {fieldErrors.applicantPhone && (
                    <p className="text-[11px] text-red-600">
                      {fieldErrors.applicantPhone}
                    </p>
                  )}
                </div>
              </div>

              {/* Cover Letter / Pitch */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Why are you a good fit? <span className="text-red-500">*</span>
                  </label>
                  <span className="text-[10px] text-slate-400">Min 20 characters</span>
                </div>
                <textarea
                  rows={3}
                  required
                  value={coverLetter}
                  onChange={(e) => setCoverLetter(e.target.value)}
                  placeholder="Outline your hands-on trade experience, certifications, and why you are interested in this position..."
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs sm:text-sm text-[#1F2328] dark:text-[#FAF7F3] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                />
                {fieldErrors.coverLetter && (
                  <p className="text-[11px] text-red-600">{fieldErrors.coverLetter}</p>
                )}
              </div>

              {/* CV Document Upload */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Upload CV / Resume Document (PDF, DOC, DOCX — Max 5 MB)
                </label>
                <div className="p-3.5 rounded-xl border border-dashed border-[#E6E0D8] dark:border-[#2E343B] bg-[#FAF7F3]/70 dark:bg-[#15181C]/60 space-y-2">
                  {cvFile ? (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span>📄</span>
                        <span className="font-semibold text-[#1F2328] dark:text-[#FAF7F3] truncate">
                          {cvFile.name}
                        </span>
                        <span className="text-slate-400 shrink-0">
                          ({cvFile.size < 1024 * 1024
                            ? `${Math.max(1, Math.round(cvFile.size / 1024))} KB`
                            : `${(cvFile.size / 1024 / 1024).toFixed(2)} MB`})
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          setCvFile(null);
                          setUploadedCvMeta(null);
                          setCvUploadProgress(0);
                        }}
                        className="text-red-600 hover:underline font-semibold shrink-0 disabled:opacity-50"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-[11px] text-[#4A525C] dark:text-[#C3C8CF]">
                        Stored privately — only the hiring employer and you can view it.
                      </span>
                      <label className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg bg-[#E8590C] text-white text-xs font-bold hover:bg-[#C84A06] cursor-pointer shrink-0">
                        <span>Choose CV File</span>
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                          onChange={handleCvSelect}
                          className="hidden"
                        />
                      </label>
                    </div>
                  )}
                  {isSubmitting && cvFile && cvUploadProgress > 0 && cvUploadProgress < 100 && (
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-[#E8590C] transition-all duration-150"
                        style={{ width: `${cvUploadProgress}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Optional Portfolio / LinkedIn Link */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  LinkedIn / Portfolio Link (Optional)
                </label>
                <input
                  type="url"
                  value={resumeUrl}
                  onChange={(e) => setResumeUrl(e.target.value)}
                  placeholder="https://linkedin.com/in/... or portfolio URL"
                  className="w-full px-3.5 py-2 rounded-xl border border-[#E6E0D8] dark:border-[#2E343B] bg-white dark:bg-[#1F2328] text-xs sm:text-sm text-[#1F2328] dark:text-[#FAF7F3] focus:outline-none focus:ring-2 focus:ring-[#E8590C]"
                />
              </div>

              {/* Safety Notice */}
              <div className="p-3 rounded-xl bg-[#FCEBDD]/60 dark:bg-[#1F2328] border border-[#E8590C]/30 text-[11px] text-[#1F2328] dark:text-[#FAF7F3]">
                🔒 <strong>No Application Fee:</strong> EasyLife strictly prohibits employers from demanding form fees, registration charges, or payments. Applying is 100% free.
              </div>

              {/* Modal Actions */}
              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border border-[#E6E0D8] dark:border-[#2E343B] text-[#4A525C] dark:text-[#C3C8CF] hover:bg-[#FAF7F3] dark:hover:bg-[#1F2328]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-6 py-2.5 rounded-xl text-xs font-bold bg-[#E8590C] text-white hover:bg-[#C84A06] transition-all shadow-sm flex items-center gap-2 disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>{submissionStage || "Submitting Application..."}</span>
                    </>
                  ) : (
                    <span>Submit Application &rarr;</span>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
