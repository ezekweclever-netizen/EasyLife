"use server";

import { revalidatePath } from "next/cache";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { verifyAdminSession } from "@/lib/auth/admin-guard";
import { checkCatalogueServiceAvailability } from "@/lib/supabase/catalogue-availability";
import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";
import { getDiscoverableProfessionals, type PublicProfessionalItem } from "@/lib/supabase/customer";
import { searchAndMatchProfessionals } from "@/lib/supabase/matching";
import { notifyNewBookingCreated } from "@/lib/notifications/dispatch";

export interface BookingFormState {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors?: Record<string, string>;
  bookingId?: string;
  referenceCode?: string;
}

/**
 * Submit a new service request (Customer workflow step 6 & 7)
 * Enforces field validations, duplicate submission prevention, and records initial status.
 */
export async function createBookingAction(
  _prevState: BookingFormState,
  formData: FormData
): Promise<BookingFormState> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return {
      status: "error",
      message: "Please log in to your EasyLife customer account before submitting a service request.",
    };
  }

  // Enforce Admin-only role restriction: Admin accounts cannot place bookings as customers
  const adminCheck = await verifyAdminSession();
  if (adminCheck.ok) {
    return {
      status: "error",
      message:
        "Administrator accounts have the Admin role only and cannot submit customer service requests. Please use a separate Customer or Business account.",
    };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return {
      status: "error",
      message: "Supabase configuration is missing. Unable to submit booking request.",
    };
  }

  const HOME_MAINTENANCE_CATEGORY_ID = "10000000-0000-4000-8000-000000000021";
  const EVERYDAY_TASKS_SUBCATEGORY_ID = "10000000-0000-4000-8000-000000000017";
  const rawCategoryId = String(formData.get("categoryId") || "").trim();
  const customCategory = String(formData.get("customCategory") || "").trim();
  const isCustomCategory = rawCategoryId === "__other__";
  const categoryId = isCustomCategory ? HOME_MAINTENANCE_CATEGORY_ID : rawCategoryId;
  const serviceId = String(formData.get("serviceId") || "").trim();
  const rawSubcategoryId = String(formData.get("subcategoryId") || "").trim();
  const subcategoryId = isCustomCategory
    ? EVERYDAY_TASKS_SUBCATEGORY_ID
    : rawSubcategoryId;
  const rawTitle = String(formData.get("title") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const title =
    rawTitle.length >= 5
      ? rawTitle
      : description.slice(0, 60).trim() || customCategory || "Service Request";
  const city = String(formData.get("city") || "Port Harcourt").trim();
  const lgaOrDistrict = String(formData.get("lgaOrDistrict") || "").trim();
  const serviceAddress = String(formData.get("serviceAddress") || "").trim();
  const preferredDate = String(formData.get("preferredDate") || "").trim();
  const preferredTimeSlot = String(formData.get("preferredTimeSlot") || "").trim();
  const urgency = String(formData.get("urgency") || "normal").trim();
  const additionalInstructions = String(formData.get("additionalInstructions") || "").trim();
  const professionalId = String(formData.get("professionalId") || "").trim();
  const attachmentsJsonRaw = String(formData.get("attachmentsJson") || "[]").trim();
  const budgetEstimateNairaRaw = String(formData.get("budgetEstimateNaira") || "").trim();
  const contactPreference = String(formData.get("contactPreference") || "in_app").trim();
  const aiSuggestedCategoryId = String(formData.get("aiSuggestedCategoryId") || "").trim();
  const aiUrgency = String(formData.get("aiUrgency") || "").trim();
  const aiCategorizationMetaRaw = String(formData.get("aiCategorizationMeta") || "").trim();
  const isCustomTask = formData.get("isCustomTask") === "true" || isCustomCategory;
  const neighbourhood = String(formData.get("neighbourhood") || "").trim();
  const rawPaymentMode = String(formData.get("paymentMode") || "").trim();
  const rawDirectMethod = String(formData.get("directPaymentMethod") || "").trim();

  const budgetEstimateNaira = budgetEstimateNairaRaw
    ? parseFloat(budgetEstimateNairaRaw.replace(/[^0-9.]/g, ""))
    : 0;
  const budgetEstimateKobo = budgetEstimateNaira > 0 ? Math.round(budgetEstimateNaira * 100) : null;

  type UploadedAttachmentMeta = {
    storage_bucket?: string;
    storage_path?: string;
    file_name?: string;
    mime_type?: string;
    file_size_bytes?: number;
  };
  let parsedAttachments: UploadedAttachmentMeta[] = [];
  if (attachmentsJsonRaw) {
    try {
      const candidate = JSON.parse(attachmentsJsonRaw);
      if (Array.isArray(candidate)) {
        parsedAttachments = candidate.slice(0, 5);
      }
    } catch {
      parsedAttachments = [];
    }
  }

  // Field Validations
  const fieldErrors: Record<string, string> = {};

  if (!rawCategoryId) {
    fieldErrors.categoryId = "Please select a service category.";
  } else if (isCustomCategory && (customCategory.length < 2 || customCategory.length > 80)) {
    fieldErrors.categoryId = "Please enter your custom service category (2–80 characters).";
  }

  if (!title || title.length < 3) {
    fieldErrors.title = "Please provide a brief summary of what you need.";
  }

  if (!description || description.length < 10) {
    fieldErrors.description = "Please describe the service or work needed (at least 10 characters).";
  }

  if (!serviceAddress || serviceAddress.length < 4) {
    fieldErrors.serviceAddress = "Please enter the service location or street address.";
  }

  if (!city || city.length < 2 || city.length > 80) {
    fieldErrors.city = "Please select a city or enter your custom city (2–80 characters).";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      status: "error",
      message: "Please correct the highlighted fields.",
      fieldErrors,
    };
  }

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // Run independent pre-flight checks (duplicate detection & catalogue availability) in parallel
  const [dupCheckOutcome, serviceAvailability] = await Promise.all([
    supabaseFetch<
      Array<{
        is_duplicate: boolean;
        existing_booking_id: string;
        existing_reference_code: string;
      }>
    >(config, "/rest/v1/rpc/check_duplicate_booking", {
      method: "POST",
      accessToken: auth.accessToken,
      body: {
        p_customer_id: auth.user.id,
        p_category_id: categoryId,
        p_service_address: serviceAddress,
        p_title: title,
        p_window_seconds: 180,
      },
    }).catch((err) => {
      console.warn("Duplicate check query bypassed:", err);
      return null;
    }),
    serviceId && uuidRegex.test(serviceId)
      ? checkCatalogueServiceAvailability(serviceId)
      : Promise.resolve(null),
  ]);

  if (
    dupCheckOutcome?.ok &&
    Array.isArray(dupCheckOutcome.data) &&
    dupCheckOutcome.data[0]?.is_duplicate
  ) {
    const existing = dupCheckOutcome.data[0];
    return {
      status: "success",
      message: "An identical service request was already submitted recently.",
      bookingId: existing.existing_booking_id,
      referenceCode: existing.existing_reference_code,
    };
  }

  if (serviceAvailability) {
    if (serviceAvailability.status === "paused") {
      return {
        status: "error",
        message:
          serviceAvailability.reason ||
          "This service is temporarily paused and not accepting new bookings or quotation requests.",
      };
    }
    if (serviceAvailability.status !== "active") {
      return {
        status: "error",
        message:
          serviceAvailability.reason ||
          "This service is currently inactive and unavailable for booking.",
      };
    }
  }

  // Derive state based on Nigerian city (supports custom cities cleanly)
  let state = "Nigeria";
  if (city === "Port Harcourt") state = "Rivers State";
  else if (city === "Lagos") state = "Lagos State";
  else if (city === "Abuja") state = "Federal Capital Territory";

  // Combine instructions and preferences into description
  const noteParts: string[] = [];
  if (isCustomCategory && customCategory) {
    noteParts.push(`[Custom Service Category]: ${customCategory}`);
  }
  if (additionalInstructions) {
    noteParts.push(`[Additional Access & Site Instructions]: ${additionalInstructions}`);
  }
  if (contactPreference && contactPreference !== "in_app") {
    const prefLabel =
      contactPreference === "whatsapp"
        ? "WhatsApp"
        : contactPreference === "phone"
        ? "Direct Phone Call"
        : contactPreference;
    noteParts.push(`[Preferred Contact Method]: ${prefLabel}`);
  }
  if (budgetEstimateNaira > 0) {
    noteParts.push(`[Customer Target Budget]: ₦${budgetEstimateNaira.toLocaleString()}`);
  }

  const fullDescription =
    noteParts.length > 0 ? `${description}\n\n${noteParts.join("\n")}` : description;

  const payload: Record<string, unknown> = {
    customer_id: auth.user.id,
    category_id: categoryId,
    title,
    description: fullDescription,
    city,
    state,
    lga_or_district: lgaOrDistrict || null,
    neighbourhood: neighbourhood || lgaOrDistrict || null,
    service_address: serviceAddress,
    urgency: ["emergency", "high", "normal", "scheduled"].includes(urgency) ? urgency : "normal",
    status: "submitted",
    preferred_date: preferredDate || null,
    preferred_time_slot: preferredTimeSlot || null,
    currency_code: "NGN",
    payment_mode:
      rawPaymentMode === "online_paystack" || rawPaymentMode === "direct_payment"
        ? rawPaymentMode
        : "unselected",
    direct_payment_method:
      rawPaymentMode === "direct_payment" &&
      ["cash", "bank_transfer", "pos", "other"].includes(rawDirectMethod)
        ? rawDirectMethod
        : null,
  };

  if (budgetEstimateKobo && budgetEstimateKobo > 0) {
    payload.budget_estimate_kobo = budgetEstimateKobo;
  }

  if (isCustomTask) {
    payload.is_custom_task = true;
  }

  if (aiSuggestedCategoryId && uuidRegex.test(aiSuggestedCategoryId)) {
    payload.ai_suggested_category_id = aiSuggestedCategoryId;
  }

  if (aiUrgency) {
    payload.ai_urgency = aiUrgency;
  }

  if (aiCategorizationMetaRaw || (isCustomCategory && customCategory)) {
    let parsedMeta: Record<string, unknown> = {};
    if (aiCategorizationMetaRaw) {
      try {
        parsedMeta = JSON.parse(aiCategorizationMetaRaw);
      } catch {
        parsedMeta = { raw: aiCategorizationMetaRaw };
      }
    }
    if (isCustomCategory && customCategory) {
      parsedMeta.custom_category = customCategory;
    }
    payload.ai_categorization_meta = parsedMeta;
  }

  if (professionalId && uuidRegex.test(professionalId)) {
    payload.professional_id = professionalId;
  }

  if (serviceAvailability && serviceAvailability.id && serviceAvailability.categoryId === categoryId) {
    payload.service_id = serviceAvailability.id;
    if (serviceAvailability.subcategoryId) {
      payload.subcategory_id = serviceAvailability.subcategoryId;
    }
  } else if (subcategoryId && uuidRegex.test(subcategoryId)) {
    payload.subcategory_id = subcategoryId;
  }

  // Call Supabase PostgREST with user's access token to enforce RLS
  const res = await supabaseFetch<Array<{ id: string; reference_code: string }>>(
    config,
    "/rest/v1/bookings?select=id,reference_code",
    {
      method: "POST",
      accessToken: auth.accessToken,
      headers: {
        Prefer: "return=representation",
      },
      body: payload,
    }
  );

  if (!res.ok) {
    const rawMsg = res.message || "";
    const cleanedMsg = rawMsg
      .replace(/^SERVICE_PAUSED:\s*/i, "")
      .replace(/^SERVICE_INACTIVE:\s*/i, "")
      .replace(/^BOOKINGS_DISABLED:\s*/i, "")
      .replace(/^SERVICE_NOT_FOUND:\s*/i, "");
    return {
      status: "error",
      message:
        cleanedMsg ||
        "Failed to submit booking to database. Please check your network and try again.",
    };
  }

  if (!Array.isArray(res.data) || res.data.length === 0 || !res.data[0]) {
    return {
      status: "error",
      message: "No confirmation received from database. Please check your bookings history.",
    };
  }

  const created = res.data[0];

  // Register structured attachment rows in public.booking_attachments under the user's RLS session
  const validAttachments = parsedAttachments.filter(
    (item) =>
      typeof item.storage_path === "string" &&
      item.storage_path.startsWith(`${auth.user.id}/`) &&
      !item.storage_path.includes("..") &&
      typeof item.file_name === "string" &&
      item.file_name.trim().length > 0 &&
      typeof item.file_size_bytes === "number" &&
      item.file_size_bytes > 0 &&
      item.file_size_bytes <= 8 * 1024 * 1024
  );

  if (validAttachments.length > 0) {
    const attachmentRows = validAttachments.map((item) => ({
      booking_id: created.id,
      uploaded_by: auth.user.id,
      storage_bucket: "booking-attachments",
      storage_path: item.storage_path!,
      file_name: item.file_name!.trim(),
      mime_type:
        typeof item.mime_type === "string" && item.mime_type.trim()
          ? item.mime_type.trim()
          : "application/octet-stream",
      file_size_bytes: Math.round(item.file_size_bytes!),
      attachment_stage: "request",
    }));

    const attachRes = await supabaseFetch(config, "/rest/v1/booking_attachments", {
      method: "POST",
      accessToken: auth.accessToken,
      body: attachmentRows,
    });

    if (!attachRes.ok) {
      console.warn("booking_attachments registration failed:", attachRes.message);
    }
  }

  await notifyNewBookingCreated({
    bookingId: created.id,
    referenceCode: created.reference_code,
    title,
    city,
    customerId: auth.user.id,
    professionalId: professionalId && uuidRegex.test(professionalId) ? professionalId : null,
  });

  revalidatePath("/dashboard");
  revalidatePath("/bookings");
  revalidatePath("/pro/jobs");
  revalidatePath("/admin/categories");

  return {
    status: "success",
    message: "Service request submitted successfully!",
    bookingId: created.id,
    referenceCode: created.reference_code,
  };
}

/**
 * Customer Workflow Step 10: Review & Accept a Quotation
 * Atomically accepts quotation, declines other quotes, assigns professional,
 * creates appointment, and advances booking to 'confirmed' (or 'accepted').
 */
export async function acceptQuotationAction(
  bookingId: string,
  quotationId: string,
  scheduledStart?: string,
  scheduledEnd?: string
): Promise<{ ok: boolean; message: string; data?: Record<string, unknown> }> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "Authentication required to accept quotations." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Database configuration missing." };
  }

  const res = await supabaseFetch<any>(
    config,
    "/rest/v1/rpc/accept_booking_quotation",
    {
      method: "POST",
      accessToken: auth.accessToken,
      body: {
        p_booking_id: bookingId,
        p_quotation_id: quotationId,
        p_scheduled_start: scheduledStart || null,
        p_scheduled_end: scheduledEnd || null,
      },
    }
  );

  if (!res.ok) {
    return { ok: false, message: res.message || "Failed to accept quotation." };
  }

  const rpcResult = res.data;
  if (rpcResult && rpcResult.success === false) {
    return { ok: false, message: rpcResult.message || "Failed to accept quotation." };
  }

  revalidatePath("/dashboard");
  revalidatePath("/bookings");
  revalidatePath("/pro/jobs");
  revalidatePath("/admin/categories");
  revalidatePath(`/bookings/${bookingId}`);
  revalidatePath("/pro/jobs");
  revalidatePath("/pro/quotations");

  return {
    ok: true,
    message: "Quotation accepted and appointment confirmed!",
    data: rpcResult,
  };
}

/**
 * Customer Workflow Step 9: Decline a Quotation with optional reason.
 */
export async function declineQuotationAction(
  bookingId: string,
  quotationId: string,
  declineReason?: string
): Promise<{ ok: boolean; message: string; data?: Record<string, unknown> }> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "Authentication required to decline quotations." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Database configuration missing." };
  }

  const res = await supabaseFetch<any>(
    config,
    "/rest/v1/rpc/decline_booking_quotation",
    {
      method: "POST",
      accessToken: auth.accessToken,
      body: {
        p_quotation_id: quotationId,
        p_decline_reason: declineReason || "Declined by customer",
      },
    }
  );

  if (!res.ok) {
    return { ok: false, message: res.message || "Failed to decline quotation." };
  }

  const rpcResult = res.data;
  if (rpcResult && rpcResult.success === false) {
    return { ok: false, message: rpcResult.message || "Failed to decline quotation." };
  }

  revalidatePath("/dashboard");
  revalidatePath("/bookings");
  revalidatePath("/pro/jobs");
  revalidatePath("/admin/categories");
  revalidatePath(`/bookings/${bookingId}`);
  revalidatePath("/pro/quotations");

  return {
    ok: true,
    message: "Quotation has been declined.",
    data: rpcResult,
  };
}

/**
 * Customer Workflow Step 9: Request clarification on a quotation.
 */
export async function requestQuotationClarificationAction(
  bookingId: string,
  quotationId: string,
  notes: string
): Promise<{ ok: boolean; message: string; data?: Record<string, unknown> }> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "Authentication required." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Database configuration missing." };
  }

  if (!notes || notes.trim().length < 5) {
    return { ok: false, message: "Please provide a clear question or clarification note (at least 5 characters)." };
  }

  const res = await supabaseFetch<any>(
    config,
    "/rest/v1/rpc/request_quotation_clarification",
    {
      method: "POST",
      accessToken: auth.accessToken,
      body: {
        p_quotation_id: quotationId,
        p_notes: notes.trim(),
      },
    }
  );

  if (!res.ok) {
    return { ok: false, message: res.message || "Failed to submit clarification request." };
  }

  const rpcResult = res.data;
  if (rpcResult && rpcResult.success === false) {
    return { ok: false, message: rpcResult.message || "Failed to submit clarification request." };
  }

  revalidatePath(`/bookings/${bookingId}`);
  revalidatePath("/pro/quotations");

  return {
    ok: true,
    message: "Clarification request submitted to the professional.",
    data: rpcResult,
  };
}

/**
 * Customer / Professional Workflow Step 11 / 6: Confirm or Reschedule an Appointment
 * Validates quotation acceptance requirement and prevents conflicting appointments.
 */
export async function confirmAppointmentAction(
  bookingId: string,
  scheduledStart: string,
  scheduledEnd: string,
  notes?: string
): Promise<{ ok: boolean; message: string; data?: Record<string, unknown> }> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "Authentication required to confirm appointment." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Database configuration missing." };
  }

  const res = await supabaseFetch<any>(
    config,
    "/rest/v1/rpc/confirm_booking_appointment",
    {
      method: "POST",
      accessToken: auth.accessToken,
      body: {
        p_booking_id: bookingId,
        p_scheduled_start: scheduledStart,
        p_scheduled_end: scheduledEnd,
        p_notes: notes || null,
      },
    }
  );

  if (!res.ok) {
    return { ok: false, message: res.message || "Failed to confirm appointment." };
  }

  const rpcResult = res.data;
  if (rpcResult && rpcResult.success === false) {
    return { ok: false, message: rpcResult.message || "Failed to confirm appointment." };
  }

  revalidatePath(`/bookings/${bookingId}`);
  revalidatePath(`/pro/jobs/${bookingId}`);

  return {
    ok: true,
    message: "Appointment details confirmed successfully!",
    data: rpcResult,
  };
}

/**
 * Cancel a booking adhering to platform cancellation policies and recording historical reasons.
 */
export async function cancelBookingAction(
  bookingId: string,
  reason: string
): Promise<{ ok: boolean; message: string }> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "Authentication required to cancel a booking." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Configuration missing." };
  }

  const res = await supabaseFetch<any>(
    config,
    "/rest/v1/rpc/cancel_booking_with_policy",
    {
      method: "POST",
      accessToken: auth.accessToken,
      body: {
        p_booking_id: bookingId,
        p_reason: reason || "Cancelled by user",
      },
    }
  );

  if (!res.ok) {
    return { ok: false, message: res.message || "Failed to cancel booking." };
  }

  const rpcResult = res.data;
  if (rpcResult && rpcResult.success === false) {
    return { ok: false, message: rpcResult.message || "Cancellation not permitted by platform policy." };
  }

  revalidatePath("/dashboard");
  revalidatePath("/bookings");
  revalidatePath("/pro/jobs");
  revalidatePath("/admin/categories");
  revalidatePath(`/bookings/${bookingId}`);
  revalidatePath("/pro/jobs");

  return { ok: true, message: "Booking cancelled in accordance with platform policy." };
}

/**
 * Professional Workflow Step 7 & 8: Begin Job and Submit Completion Request
 * Secure server-side transition with database transaction and status history logging.
 */
export async function updateBookingJobExecutionAction(
  bookingId: string,
  action: "begin_job" | "submit_completion",
  completionNotes?: string
): Promise<{ ok: boolean; message: string; data?: Record<string, unknown> }> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return { ok: false, message: "Authentication required." };
  }

  const config = getSupabasePublicConfig();
  if (!config) {
    return { ok: false, message: "Configuration missing." };
  }

  const res = await supabaseFetch<any>(
    config,
    "/rest/v1/rpc/update_booking_job_execution",
    {
      method: "POST",
      accessToken: auth.accessToken,
      body: {
        p_booking_id: bookingId,
        p_action: action,
        p_completion_notes: completionNotes || null,
      },
    }
  );

  if (!res.ok) {
    return { ok: false, message: res.message || "Failed to update job execution status." };
  }

  const rpcResult = res.data;
  if (rpcResult && rpcResult.success === false) {
    return { ok: false, message: rpcResult.message || "Failed to update job status." };
  }

  revalidatePath("/pro/dashboard");
  revalidatePath("/pro/jobs");
  revalidatePath(`/pro/jobs/${bookingId}`);
  revalidatePath(`/bookings/${bookingId}`);

  return { ok: true, message: "Job execution status updated successfully.", data: rpcResult };
}

/**
 * Fetch verified professionals matching a location and/or category
 * for real-time recommendation during the Post a Need request flow.
 */
export async function getMatchingProfessionalsAction(params: {
  city?: string;
  categoryId?: string;
  subcategoryId?: string;
  limit?: number;
}): Promise<PublicProfessionalItem[]> {
  try {
    const targetCategoryId =
      params.subcategoryId && params.subcategoryId !== "__other__"
        ? params.subcategoryId
        : params.categoryId && params.categoryId !== "__other__"
          ? params.categoryId
          : undefined;

    if (targetCategoryId) {
      const matched = await searchAndMatchProfessionals({
        categoryId: targetCategoryId,
        city: params.city,
        verifiedOnly: true,
        limit: params.limit || 6,
      });
      return matched.map((m) => ({
        professional_id: m.professional_id,
        user_id: m.user_id,
        display_name: m.business_name,
        avatar_url: m.avatar_url,
        business_name: m.business_name,
        slug: m.slug,
        headline: m.headline,
        bio: m.bio,
        years_of_experience: m.years_of_experience,
        verification_status: m.verification_status,
        verified_at: null,
        base_callout_fee_kobo: m.base_callout_fee_kobo,
        currency_code: "NGN",
        average_rating: m.average_rating,
        review_count: m.review_count,
        completed_jobs_count: m.completed_jobs_count,
        response_rate_pct: 0,
        is_available: m.is_available,
        primary_city: m.primary_city,
        primary_state: m.primary_state,
        provider_type: m.provider_type,
      }));
    }

    return await getDiscoverableProfessionals({
      city: params.city,
      verifiedOnly: true,
      limit: params.limit || 6,
    });
  } catch (err) {
    console.error("Failed to fetch matching professionals:", err);
    return [];
  }
}


