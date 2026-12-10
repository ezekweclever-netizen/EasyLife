import { getSupabasePublicConfig, supabaseFetch } from "@/lib/supabase/rest";
import { storageService } from "@/lib/storage/storage-service";
import { ServiceCategoryItem } from "@/lib/supabase/customer";
import type {
  CatalogueServiceItem,
  ProfessionalServiceEligibilityResult,
  StorageBucketId,
} from "@easylife/shared-types";

export type ProfessionalVerificationStatus =
  | "unsubmitted"
  | "pending"
  | "approved"
  | "rejected"
  | "suspended";

export type DocumentType =
  | "national_id_nin"
  | "voters_card"
  | "drivers_license"
  | "international_passport"
  | "trade_certificate"
  | "cac_certificate"
  | "utility_bill"
  | "other";

export interface ProfessionalProfile {
  id: string;
  user_id: string;
  business_name: string;
  slug: string;
  headline: string | null;
  bio: string | null;
  years_of_experience: number;
  verification_status: ProfessionalVerificationStatus;
  submitted_for_verification_at: string | null;
  verified_at: string | null;
  verified_by: string | null;
  rejection_reason: string | null;
  base_callout_fee_kobo: number;
  currency_code: string;
  average_rating: number;
  review_count: number;
  completed_jobs_count: number;
  response_rate_pct: number;
  is_available: boolean;
  primary_city: string;
  primary_state: string;
  provider_type?: string;
  agent_services?: string[] | null;
  agent_disclaimer_accepted?: boolean;
  dispatch_details?: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  // Associated data
  full_name?: string;
  email?: string;
  phone?: string | null;
  avatar_url?: string | null;
  cover_image_url?: string | null;
  portfolio_photos?: string[] | null;
  services?: ProfessionalServiceItem[];
  service_areas?: ProfessionalAreaItem[];
  availability?: ProfessionalAvailabilityItem[];
  documents?: ProfessionalDocumentItem[];
  serviceEligibilities?: Record<string, ProfessionalServiceEligibilityResult>;
}

export interface ProfessionalServiceItem {
  id: string;
  professional_id: string;
  category_id: string;
  service_id?: string | null;
  service_title?: string | null;
  min_price_kobo: number;
  max_price_kobo: number | null;
  currency_code: string;
  description: string | null;
  qualification_notes?: string | null;
  certification_reference?: string | null;
  years_experience_in_service?: number | null;
  qualifications?: Record<string, unknown> | null;
  is_primary_skill: boolean;
  is_active: boolean;
  deleted_at?: string | null;
  category?: ServiceCategoryItem;
  service?: CatalogueServiceItem | null;
}

export interface ProfessionalAreaItem {
  id: string;
  professional_id: string;
  city: string;
  state: string;
  lga_or_district: string;
  neighbourhood?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  service_radius_km: number;
  is_primary: boolean;
  is_active: boolean;
}

export interface ProfessionalAvailabilityItem {
  id: string;
  professional_id: string;
  day_of_week: number | null; // 0=Sunday .. 6=Saturday
  specific_date: string | null;
  start_time: string;
  end_time: string;
  is_available: boolean;
  notes: string | null;
}

export interface ProfessionalDocumentItem {
  id: string;
  professional_id: string;
  document_type: DocumentType;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  document_number_masked: string | null;
  verification_status: "pending" | "approved" | "verified" | "rejected";
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  expires_at: string | null;
  created_at: string;
}

export interface ProQuotationItem {
  id: string;
  quotation_id: string;
  item_type: "labor" | "parts" | "callout" | "transport" | "other";
  description: string;
  quantity: number;
  unit_price_kobo: number;
  line_total_kobo: number;
  currency_code: string;
  sort_order: number;
}

export interface ProQuotation {
  id: string;
  reference_code: string;
  booking_id: string;
  professional_id: string;
  status: "draft" | "pending" | "accepted" | "declined" | "withdrawn" | "expired";
  version: number;
  work_description: string | null;
  labour_charges_kobo: number;
  materials_costs_kobo: number;
  additional_expenses_kobo: number;
  subtotal_kobo: number;
  tax_kobo: number;
  total_amount_kobo: number;
  currency_code: string;
  estimated_duration_minutes: number;
  proposed_start_at: string | null;
  valid_until: string | null;
  notes: string | null;
  decline_reason: string | null;
  clarification_requested_at: string | null;
  clarification_notes: string | null;
  clarification_responded_at: string | null;
  clarification_response: string | null;
  withdrawal_reason: string | null;
  accepted_at: string | null;
  declined_at: string | null;
  withdrawn_at: string | null;
  created_at: string;
  items?: ProQuotationItem[];
  booking?: {
    id: string;
    reference_code: string;
    title: string;
    city: string;
    lga_or_district: string | null;
    status: string;
  };
}

export interface BookingAttachmentView {
  id: string;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  attachment_stage: string | null;
  signed_url: string | null;
  created_at?: string;
}

export interface ProJobRequestItem {
  id: string;
  reference_code: string;
  customer_id: string;
  professional_id: string | null;
  category_id: string;
  service_id?: string | null;
  title: string;
  description: string;
  urgency: string;
  status: string;
  city: string;
  state: string;
  lga_or_district: string | null;
  service_address: string; // May be masked for open requests
  preferred_date: string | null;
  preferred_time_slot: string | null;
  scheduled_start_at: string | null;
  scheduled_end_at: string | null;
  actual_start_at: string | null;
  actual_end_at: string | null;
  accepted_quotation_id: string | null;
  agreed_amount_kobo: number | null;
  currency_code: string;
  payment_status?: string | null;
  payment_mode?: "unselected" | "online_paystack" | "direct_payment" | null;
  direct_payment_method?: "cash" | "bank_transfer" | "pos" | "other" | null;
  direct_payment_amount_kobo?: number | null;
  direct_payment_notes?: string | null;
  customer_payment_confirmed_at?: string | null;
  pro_payment_confirmed_at?: string | null;
  commission_collection_status?: string | null;
  platform_commission_kobo?: number | null;
  online_split_applied?: boolean | null;
  pro_completion_notes: string | null;
  created_at: string;
  category?: {
    name: string;
    slug: string;
    icon_name: string | null;
  } | null;
  service?: {
    id: string;
    name: string;
    image_url: string | null;
  } | null;
  attachments?: BookingAttachmentView[];
  customer_display_name?: string;
  customer_phone_masked?: string;
  is_assigned_to_pro?: boolean;
}

export interface ProWithdrawalItem {
  id: string;
  reference_code: string;
  amount_kobo: number;
  currency_code: string;
  bank_name: string;
  account_name: string;
  account_number_masked: string;
  status: "pending" | "approved" | "processing" | "completed" | "failed" | "reversed" | "rejected" | "cancelled";
  notes: string | null;
  processed_at: string | null;
  created_at: string;
}

export interface ProEarningsSummary {
  wallet_balance_kobo: number;
  pending_earnings_kobo: number;
  total_earned_kobo: number;
  total_platform_fees_kobo: number;
  withdrawn_kobo: number;
  pending_withdrawals_kobo: number;
  outstanding_commission_kobo?: number;
  total_commission_deducted_kobo?: number;
  total_top_ups_kobo?: number;
  total_direct_gmv_kobo?: number;
  total_online_earned_kobo?: number;
  total_split_settled_kobo?: number;
  completed_jobs_count: number;
  pending_quotations_count: number;
  transactions: Array<{
    id: string;
    date: string;
    booking_reference: string;
    title: string;
    customer_location: string;
    gross_kobo: number;
    platform_fee_kobo: number;
    net_kobo: number;
    payment_mode?: string;
    direct_payment_method?: string | null;
    commission_collection_status?: string | null;
    status: "paid_to_wallet" | "pending_settlement" | "pending_customer_signoff" | "direct_payment" | "paystack_split";
  }>;
  withdrawals: ProWithdrawalItem[];
  ledger_entries: Array<{
    id: string;
    entry_code: string;
    transaction_reference: string;
    booking_id: string | null;
    account_bucket: string;
    entry_type: string;
    direction: "debit" | "credit";
    amount_kobo: number;
    status: string;
    description: string;
    created_at: string;
  }>;
}

/**
 * Fetch professional profile for the authenticated user ID.
 */
export async function getProfessionalProfile(
  userId: string,
  accessToken: string
): Promise<ProfessionalProfile | null> {
  const config = getSupabasePublicConfig();
  if (!config) return null;

  // 1. Fetch pro profile
  const proRes = await supabaseFetch<ProfessionalProfile[]>(
    config,
    `/rest/v1/professional_profiles?user_id=eq.${userId}&deleted_at=is.null&limit=1&select=*`,
    { accessToken }
  );

  if (!proRes.ok || !Array.isArray(proRes.data) || proRes.data.length === 0 || !proRes.data[0]) {
    return null;
  }

  const profile = proRes.data[0];

  // 2. Fetch user profile information (name, avatar, phone, email)
  const userRes = await supabaseFetch<any[]>(
    config,
    `/rest/v1/profiles?id=eq.${userId}&limit=1&select=full_name,email,phone,avatar_url`,
    { accessToken }
  );
  if (userRes.ok && Array.isArray(userRes.data) && userRes.data[0]) {
    profile.full_name = userRes.data[0].full_name;
    profile.email = userRes.data[0].email;
    profile.phone = userRes.data[0].phone;
    profile.avatar_url = userRes.data[0].avatar_url;
  }

  // 3. Fetch active non-archived services with category and catalogue service joined
  const servicesRes = await supabaseFetch<any[]>(
    config,
    `/rest/v1/professional_services?professional_id=eq.${profile.id}&deleted_at=is.null&order=is_primary_skill.desc,created_at.asc&select=*,service_categories(*),services(*,service_requirements(*))`,
    { accessToken }
  );
  if (servicesRes.ok && Array.isArray(servicesRes.data)) {
    profile.services = servicesRes.data.map((s) => ({
      ...s,
      category: s.service_categories,
      service: s.services
        ? {
            ...s.services,
            requirements: Array.isArray(s.services.service_requirements)
              ? s.services.service_requirements
              : [],
          }
        : null,
    }));
  }

  // 4. Fetch service areas
  const areasRes = await supabaseFetch<ProfessionalAreaItem[]>(
    config,
    `/rest/v1/professional_service_areas?professional_id=eq.${profile.id}&order=is_primary.desc,city.asc&select=*`,
    { accessToken }
  );
  if (areasRes.ok && Array.isArray(areasRes.data)) {
    profile.service_areas = areasRes.data;
  }

  // 5. Fetch availability
  const availRes = await supabaseFetch<ProfessionalAvailabilityItem[]>(
    config,
    `/rest/v1/professional_availability?professional_id=eq.${profile.id}&order=day_of_week.asc,start_time.asc&select=*`,
    { accessToken }
  );
  if (availRes.ok && Array.isArray(availRes.data)) {
    profile.availability = availRes.data;
  }

  // 6. Fetch verification documents
  const docsRes = await supabaseFetch<ProfessionalDocumentItem[]>(
    config,
    `/rest/v1/professional_documents?professional_id=eq.${profile.id}&deleted_at=is.null&order=created_at.desc&select=*`,
    { accessToken }
  );
  if (docsRes.ok && Array.isArray(docsRes.data)) {
    profile.documents = docsRes.data;
  }

  return profile;
}

/**
 * Evaluate live backend eligibility for a set of catalogue service IDs on a professional profile.
 */
export async function getProfessionalServiceEligibilities(
  profileId: string,
  serviceIds: string[],
  accessToken: string
): Promise<Record<string, ProfessionalServiceEligibilityResult>> {
  const config = getSupabasePublicConfig();
  if (!config) return {};

  const uniqueServiceIds = Array.from(new Set(serviceIds.filter(Boolean)));
  if (uniqueServiceIds.length === 0) return {};

  const entries = await Promise.all(
    uniqueServiceIds.map(async (serviceId) => {
      const res = await supabaseFetch<ProfessionalServiceEligibilityResult>(
        config,
        "/rest/v1/rpc/check_professional_service_eligibility",
        {
          method: "POST",
          accessToken,
          body: {
            p_professional_id: profileId,
            p_service_id: serviceId,
          },
        }
      );

      if (res.ok && res.data) {
        return [serviceId, res.data] as const;
      }
      return null;
    })
  );

  const map: Record<string, ProfessionalServiceEligibilityResult> = {};
  for (const entry of entries) {
    if (entry) {
      map[entry[0]] = entry[1];
    }
  }
  return map;
}

export interface ProviderDocumentChecklistItem {
  key: string;
  documentType: DocumentType | "government_id";
  label: string;
  reason: string;
  requiredByServices: string[];
  status: "approved" | "pending" | "rejected" | "missing";
}

const GOV_ID_TYPES: DocumentType[] = [
  "national_id_nin",
  "voters_card",
  "drivers_license",
  "international_passport",
];

const DOC_LABELS: Record<DocumentType, string> = {
  national_id_nin: "National Identification Number (NIN)",
  voters_card: "INEC Voter's Card",
  drivers_license: "FRSC Driver's Licence",
  international_passport: "Nigerian International Passport",
  trade_certificate: "Trade Test / NABTEB / Guild Certificate",
  cac_certificate: "CAC Business Registration (RC / BN Certificate)",
  utility_bill: "Proof of Address / Utility Bill",
  other: "Supporting Trade / Compliance Document",
};

function resolveChecklistStatus(
  docs: ProfessionalDocumentItem[],
  matchingTypes: DocumentType[]
): "approved" | "pending" | "rejected" | "missing" {
  const matches = docs.filter((d) => matchingTypes.includes(d.document_type));
  if (matches.length === 0) return "missing";
  if (matches.some((d) => d.verification_status === "approved" || d.verification_status === "verified")) {
    return "approved";
  }
  if (matches.some((d) => d.verification_status === "pending")) {
    return "pending";
  }
  return "rejected";
}

/**
 * Derive a dynamic KYC & credential checklist from the provider's active catalogue services.
 */
export function buildProviderRequiredDocumentChecklist(
  profile: Pick<ProfessionalProfile, "services" | "documents">
): ProviderDocumentChecklistItem[] {
  const docs = profile.documents || [];
  const activeServices = (profile.services || []).filter((s) => s.is_active);

  const checklist: ProviderDocumentChecklistItem[] = [
    {
      key: "government_id",
      documentType: "government_id",
      label: "Government-Issued Photo ID (NIN, Voter's Card, Driver's Licence, or Passport)",
      reason: "Mandatory identity check required for all verified EasyLife providers.",
      requiredByServices: [],
      status: resolveChecklistStatus(docs, GOV_ID_TYPES),
    },
  ];

  const extraDocMap = new Map<DocumentType, Set<string>>();

  for (const ps of activeServices) {
    const srv = ps.service;
    if (!srv) continue;
    const srvLabel = srv.name || ps.service_title || "Selected service";

    if (srv.requires_business_registration) {
      if (!extraDocMap.has("cac_certificate")) extraDocMap.set("cac_certificate", new Set());
      extraDocMap.get("cac_certificate")!.add(srvLabel);
    }

    for (const rawType of srv.required_document_types || []) {
      const docType = rawType as DocumentType;
      if (GOV_ID_TYPES.includes(docType) || docType === "trade_certificate") continue;
      if (!extraDocMap.has(docType)) extraDocMap.set(docType, new Set());
      extraDocMap.get(docType)!.add(srvLabel);
    }
  }

  for (const [docType, srvSet] of extraDocMap.entries()) {
    const requiredByServices = Array.from(srvSet);
    checklist.push({
      key: docType,
      documentType: docType,
      label: DOC_LABELS[docType] || docType,
      reason:
        requiredByServices.length > 0
          ? `Required by ${requiredByServices.join(", ")}`
          : "Required for your selected trade offerings.",
      requiredByServices,
      status: resolveChecklistStatus(docs, [docType]),
    });
  }

  return checklist;
}

/**
 * Fetch documents for a professional.
 */
export async function getProfessionalDocuments(
  proId: string,
  accessToken: string
): Promise<ProfessionalDocumentItem[]> {
  const config = getSupabasePublicConfig();
  if (!config) return [];

  const res = await supabaseFetch<ProfessionalDocumentItem[]>(
    config,
    `/rest/v1/professional_documents?professional_id=eq.${proId}&order=created_at.desc&select=*`,
    { accessToken }
  );

  return res.ok && Array.isArray(res.data) ? res.data : [];
}

async function signBookingAttachments(
  rawAttachments: unknown
): Promise<BookingAttachmentView[]> {
  if (!Array.isArray(rawAttachments) || rawAttachments.length === 0) {
    return [];
  }

  return Promise.all(
    rawAttachments.map(async (raw: any): Promise<BookingAttachmentView> => {
      const bucket = (raw.storage_bucket || "booking-attachments") as StorageBucketId;
      const storagePath = String(raw.storage_path || "");
      let signedUrl: string | null = null;

      if (storagePath) {
        if (storageService.isPublic(bucket)) {
          signedUrl = storageService.getPublicUrl(bucket, storagePath);
        } else {
          const signed = await storageService.createSignedUrl(bucket, storagePath, 3600);
          signedUrl = signed.signedUrl || null;
        }
      }

      return {
        id: String(raw.id),
        storage_bucket: bucket,
        storage_path: storagePath,
        file_name: String(raw.file_name || "attachment"),
        mime_type: String(raw.mime_type || "application/octet-stream"),
        file_size_bytes: Number(raw.file_size_bytes || 0),
        attachment_stage: raw.attachment_stage ? String(raw.attachment_stage) : null,
        signed_url: signedUrl,
        created_at: raw.created_at ? String(raw.created_at) : undefined,
      };
    })
  );
}

/**
 * Fetch eligible open service requests for professionals to browse and quote on.
 *
 * PRIVACY PROTECTION RULE:
 * For unassigned open requests, customer private information (exact street number,
 * exact building, customer phone, customer full name) is NEVER exposed.
 */
export async function getEligibleJobRequests(
  params: {
    city?: string;
    categoryId?: string;
    proId?: string;
    statusFilter?: "open" | "active" | "completed" | "all";
  },
  accessToken: string
): Promise<ProJobRequestItem[]> {
  const config = getSupabasePublicConfig();
  if (!config) return [];

  const queryParts = [
    "select=*,service_categories!bookings_category_id_fkey(name,slug,icon_name),services(id,name,image_url),booking_attachments(id,storage_bucket,storage_path,file_name,mime_type,file_size_bytes,attachment_stage,created_at)",
    "order=created_at.desc",
  ];

  if (params.statusFilter === "open" || !params.statusFilter) {
    queryParts.push("status=in.(submitted,open,pending_pro_response,quoted)");
  } else if (params.statusFilter === "active") {
    queryParts.push("status=in.(accepted,confirmed,scheduled,in_progress,pro_marked_complete)");
  } else if (params.statusFilter === "completed") {
    queryParts.push("status=eq.completed");
  }

  if (params.city && params.city !== "All Cities") {
    queryParts.push(`city=ilike.*${encodeURIComponent(params.city)}*`);
  }

  if (params.categoryId && params.categoryId !== "all") {
    queryParts.push(`category_id=eq.${params.categoryId}`);
  }

  const path = `/rest/v1/bookings?${queryParts.join("&")}&limit=30`;
  const res = await supabaseFetch<any[]>(config, path, { accessToken });

  if (!res.ok || !Array.isArray(res.data)) return [];

  return Promise.all(
    res.data.map(async (row) => {
      const isAssigned = Boolean(params.proId && row.professional_id === params.proId);
      const isAcceptedOrBeyond = [
        "accepted",
        "confirmed",
        "scheduled",
        "in_progress",
        "pro_marked_complete",
        "completed",
      ].includes(row.status);

      // If job is assigned to this pro and accepted, reveal full address; otherwise MASK for privacy
      let serviceAddress = row.service_address;
      let customerDisplayName = "Customer";
      let customerPhoneMasked = "Protected until quote accepted";

      if (!isAssigned || !isAcceptedOrBeyond) {
        const district = row.lga_or_district ? `${row.lga_or_district}, ` : "";
        serviceAddress = `[Street address protected until quotation accepted] • ${district}${row.city}`;
        customerDisplayName = `Verified Customer in ${district}${row.city}`;
        customerPhoneMasked = "•••• ••• ••••";
      }

      const attachments = await signBookingAttachments(row.booking_attachments);

      return {
        ...row,
        service_address: serviceAddress,
        customer_display_name: customerDisplayName,
        customer_phone_masked: customerPhoneMasked,
        is_assigned_to_pro: isAssigned,
        attachments,
        service: row.services
          ? {
              id: row.services.id,
              name: row.services.name,
              image_url: row.services.image_url || null,
            }
          : null,
        category: row.service_categories
          ? {
              name: row.service_categories.name,
              slug: row.service_categories.slug,
              icon_name: row.service_categories.icon_name,
            }
          : null,
      };
    })
  );
}

/**
 * Fetch a single booking request by ID for a professional, enforcing privacy masking.
 */
export async function getProJobById(
  bookingId: string,
  proId: string | undefined,
  accessToken: string
): Promise<ProJobRequestItem | null> {
  const config = getSupabasePublicConfig();
  if (!config) return null;

  const path = `/rest/v1/bookings?id=eq.${bookingId}&select=*,service_categories!bookings_category_id_fkey(name,slug,icon_name),services(id,name,image_url),booking_attachments(id,storage_bucket,storage_path,file_name,mime_type,file_size_bytes,attachment_stage,created_at)&limit=1`;
  const res = await supabaseFetch<any[]>(config, path, { accessToken });

  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0 || !res.data[0]) {
    return null;
  }

  const row = res.data[0];
  const isAssigned = Boolean(proId && row.professional_id === proId);
  const isAcceptedOrBeyond = [
    "accepted",
    "confirmed",
    "scheduled",
    "in_progress",
    "pro_marked_complete",
    "completed",
  ].includes(row.status);

  let serviceAddress = row.service_address;
  let customerDisplayName = "Customer";
  let customerPhoneMasked = "Protected until quote accepted";

  if (!isAssigned || !isAcceptedOrBeyond) {
    const district = row.lga_or_district ? `${row.lga_or_district}, ` : "";
    serviceAddress = `[Street address protected until quotation accepted] • ${district}${row.city}`;
    customerDisplayName = `Verified Customer in ${district}${row.city}`;
    customerPhoneMasked = "•••• ••• ••••";
  }

  const attachments = await signBookingAttachments(row.booking_attachments);

  return {
    ...row,
    service_address: serviceAddress,
    customer_display_name: customerDisplayName,
    customer_phone_masked: customerPhoneMasked,
    is_assigned_to_pro: isAssigned,
    attachments,
    service: row.services
      ? {
          id: row.services.id,
          name: row.services.name,
          image_url: row.services.image_url || null,
        }
      : null,
    category: row.service_categories
      ? {
          name: row.service_categories.name,
          slug: row.service_categories.slug,
          icon_name: row.service_categories.icon_name,
        }
      : null,
  };
}

/**
 * Fetch quotations created by a professional.
 */
export async function getProQuotations(
  proId: string,
  accessToken: string
): Promise<ProQuotation[]> {
  const config = getSupabasePublicConfig();
  if (!config) return [];

  const path = `/rest/v1/quotations?professional_id=eq.${proId}&select=*,quotation_items(*),bookings(id,reference_code,title,city,lga_or_district,status)&order=created_at.desc`;
  const res = await supabaseFetch<any[]>(config, path, { accessToken });

  if (!res.ok || !Array.isArray(res.data)) return [];

  return res.data.map((q) => ({
    ...q,
    items: Array.isArray(q.quotation_items) ? q.quotation_items : [],
    booking: q.bookings || null,
  }));
}

/**
 * Fetch professional earnings summary and ledger.
 */
export async function getProEarningsSummary(
  proId: string,
  accessToken: string
): Promise<ProEarningsSummary> {
  const config = getSupabasePublicConfig();
  if (!config) {
    return {
      wallet_balance_kobo: 0,
      pending_earnings_kobo: 0,
      total_earned_kobo: 0,
      total_platform_fees_kobo: 0,
      withdrawn_kobo: 0,
      pending_withdrawals_kobo: 0,
      completed_jobs_count: 0,
      pending_quotations_count: 0,
      transactions: [],
      withdrawals: [],
      ledger_entries: [],
    };
  }

  // Fetch authoritative wallet record, paid bookings, withdrawal history, and wallet-scoped ledger entries concurrently
  const [walletRes, res, withdrawalsRes, ledgerRes] = await Promise.all([
    supabaseFetch<Array<{
      id: string;
      pending_balance_kobo: number;
      available_balance_kobo: number;
      reserved_withdrawal_kobo: number;
      total_earned_kobo: number;
      total_commission_kobo: number;
      total_withdrawn_kobo: number;
      outstanding_commission_kobo?: number;
      total_commission_deducted_kobo?: number;
      total_top_ups_kobo?: number;
      total_direct_gmv_kobo?: number;
      total_online_earned_kobo?: number;
      total_split_settled_kobo?: number;
    }>>(
      config,
      `/rest/v1/professional_wallets?professional_id=eq.${proId}&select=id,pending_balance_kobo,available_balance_kobo,reserved_withdrawal_kobo,total_earned_kobo,total_commission_kobo,total_withdrawn_kobo,outstanding_commission_kobo,total_commission_deducted_kobo,total_top_ups_kobo,total_direct_gmv_kobo,total_online_earned_kobo,total_split_settled_kobo&limit=1`,
      { accessToken }
    ),
    supabaseFetch<any[]>(
      config,
      `/rest/v1/bookings?professional_id=eq.${proId}&select=id,reference_code,title,city,lga_or_district,status,payment_status,payment_mode,direct_payment_method,direct_payment_amount_kobo,commission_collection_status,online_split_applied,earnings_status,agreed_amount_kobo,platform_commission_kobo,professional_net_earnings_kobo,created_at&order=created_at.desc`,
      { accessToken }
    ),
    supabaseFetch<ProWithdrawalItem[]>(
      config,
      `/rest/v1/professional_withdrawals?professional_id=eq.${proId}&select=*&order=created_at.desc&limit=50`,
      { accessToken }
    ),
    supabaseFetch<ProEarningsSummary["ledger_entries"]>(
      config,
      `/rest/v1/financial_ledger_entries?professional_id=eq.${proId}&wallet_id=not.is.null&select=id,entry_code,transaction_reference,booking_id,account_bucket,entry_type,direction,amount_kobo,status,description,created_at&order=created_at.desc&limit=100`,
      { accessToken }
    ),
  ]);

  const wallet = walletRes.ok && Array.isArray(walletRes.data) ? walletRes.data[0] : null;
  const bookings = res.ok && Array.isArray(res.data) ? res.data : [];
  const withdrawals = withdrawalsRes.ok && Array.isArray(withdrawalsRes.data) ? withdrawalsRes.data : [];
  const ledgerEntries =
    ledgerRes.ok && Array.isArray(ledgerRes.data)
      ? ledgerRes.data.map((row) => ({ ...row, amount_kobo: Number(row.amount_kobo || 0) }))
      : [];

  let completedJobsCount = 0;
  const transactions: ProEarningsSummary["transactions"] = [];

  for (const b of bookings) {
    if (b.status === "completed") {
      completedJobsCount++;
    }

    // Only reflect bookings with verified payment / frozen ledger commission snapshots
    const isFinanciallyTracked =
      b.payment_status === "paid" ||
      b.earnings_status === "pending" ||
      b.earnings_status === "available";
    if (!isFinanciallyTracked) continue;

    const gross = Number(b.direct_payment_amount_kobo || b.agreed_amount_kobo || 0);
    const fee = Number(b.platform_commission_kobo ?? 0);
    const net = Number(b.professional_net_earnings_kobo ?? Math.max(0, gross - fee));
    if (!gross) continue;

    const txBase = {
      id: b.id,
      date: b.created_at,
      booking_reference: b.reference_code,
      title: b.title,
      customer_location: `${b.lga_or_district ? b.lga_or_district + ", " : ""}${b.city}`,
      gross_kobo: gross,
      platform_fee_kobo: fee,
      net_kobo: net,
      payment_mode: b.payment_mode || "online_paystack",
      direct_payment_method: b.direct_payment_method || null,
      commission_collection_status: b.commission_collection_status || "none",
    };

    if (b.payment_mode === "direct_payment") {
      transactions.push({ ...txBase, status: "direct_payment" });
    } else if (b.online_split_applied) {
      transactions.push({ ...txBase, status: "paystack_split" });
    } else if (b.earnings_status === "available") {
      transactions.push({ ...txBase, status: "paid_to_wallet" });
    } else if (b.status === "pro_marked_complete") {
      transactions.push({ ...txBase, status: "pending_customer_signoff" });
    } else {
      transactions.push({ ...txBase, status: "pending_settlement" });
    }
  }

  // Authoritative balances directly from the ledger-reconciled professional_wallets table
  const walletBalanceKobo = Number(wallet?.available_balance_kobo ?? 0);
  const pendingEarningsKobo = Number(wallet?.pending_balance_kobo ?? 0);
  const totalEarnedKobo = Number(wallet?.total_earned_kobo ?? 0);
  const totalPlatformFeesKobo = Number(wallet?.total_commission_kobo ?? 0);
  const withdrawnKobo = Number(wallet?.total_withdrawn_kobo ?? 0);
  const pendingWithdrawalsKobo = Number(wallet?.reserved_withdrawal_kobo ?? 0);

  return {
    wallet_balance_kobo: walletBalanceKobo,
    pending_earnings_kobo: pendingEarningsKobo,
    total_earned_kobo: totalEarnedKobo,
    total_platform_fees_kobo: totalPlatformFeesKobo,
    withdrawn_kobo: withdrawnKobo,
    pending_withdrawals_kobo: pendingWithdrawalsKobo,
    outstanding_commission_kobo: Number(wallet?.outstanding_commission_kobo ?? 0),
    total_commission_deducted_kobo: Number(wallet?.total_commission_deducted_kobo ?? 0),
    total_top_ups_kobo: Number(wallet?.total_top_ups_kobo ?? 0),
    total_direct_gmv_kobo: Number(wallet?.total_direct_gmv_kobo ?? 0),
    total_online_earned_kobo: Number(wallet?.total_online_earned_kobo ?? 0),
    total_split_settled_kobo: Number(wallet?.total_split_settled_kobo ?? 0),
    completed_jobs_count: completedJobsCount,
    pending_quotations_count: 0,
    transactions,
    withdrawals,
    ledger_entries: ledgerEntries,
  };
}

/**
 * Profile completion calculation helper.
 */
export function calculateProfileCompletion(profile: ProfessionalProfile | null): {
  percentage: number;
  steps: Array<{ name: string; completed: boolean; hint: string }>;
} {
  if (!profile) {
    return {
      percentage: 0,
      steps: [
        { name: "Basic Details", completed: false, hint: "Add business name and bio" },
        { name: "Service Categories", completed: false, hint: "Select your trades" },
        { name: "Operating Areas", completed: false, hint: "Specify cities and districts" },
        { name: "Working Hours", completed: false, hint: "Set availability schedule" },
        { name: "Identity & Trade Documents", completed: false, hint: "Upload NIN and certificates" },
      ],
    };
  }

  const hasBasic = Boolean(profile.business_name && profile.bio && profile.years_of_experience >= 0);
  const hasServices = Boolean(profile.services && profile.services.some((s) => s.is_active));
  const hasAreas = Boolean(profile.service_areas && profile.service_areas.some((a) => a.is_active));
  const hasAvailability = Boolean(profile.availability && profile.availability.some((a) => a.is_available));
  const hasDocs = Boolean(profile.documents && profile.documents.some((d) => d.verification_status !== "rejected"));

  const steps = [
    { name: "Basic Business Info", completed: hasBasic, hint: "Business name, bio & experience" },
    { name: "Trade Specialties", completed: hasServices, hint: "Add at least 1 service category" },
    { name: "Service Areas", completed: hasAreas, hint: "Add at least 1 service location" },
    { name: "Working Hours", completed: hasAvailability, hint: "Configure weekly hours" },
    { name: "Verification Documents", completed: hasDocs, hint: "Upload government ID or trade certification" },
  ];

  const completedCount = steps.filter((s) => s.completed).length;
  const percentage = Math.round((completedCount / steps.length) * 100);

  return { percentage, steps };
}
