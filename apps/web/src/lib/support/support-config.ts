/**
 * EasyLife Centralized Customer Support Configuration
 *
 * Reuses EasyLife's official configured WhatsApp number (`2347049948582`, also
 * stored in `platform_settings['system.support_phone']`), overridable via
 * `NEXT_PUBLIC_SUPPORT_WHATSAPP`. Never invents a phone number.
 */

export const OFFICIAL_SUPPORT_WHATSAPP_NUMBER = (
  process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || "2347049948582"
).replace(/\D/g, "");

export const OFFICIAL_SUPPORT_DISPLAY_PHONE = "07049948582";
export const OFFICIAL_SUPPORT_EMAIL = "support@easylife.com";

export type SupportAccountType =
  | "customer"
  | "professional"
  | "business_employer"
  | "visitor";

export const SUPPORT_ACCOUNT_TYPES: ReadonlyArray<{
  value: SupportAccountType;
  label: string;
}> = [
  { value: "customer", label: "Customer" },
  { value: "professional", label: "Service Professional" },
  { value: "business_employer", label: "Business / Employer" },
  { value: "visitor", label: "General Visitor" },
];

export type SupportIssueCategory =
  | "booking_issue"
  | "payment_issue"
  | "professional_service_issue"
  | "customer_account_issue"
  | "business_account_issue"
  | "bank_withdrawal_issue"
  | "technical_issue"
  | "verification_issue"
  | "other_enquiry";

export const SUPPORT_ISSUE_CATEGORIES: ReadonlyArray<{
  value: SupportIssueCategory;
  label: string;
}> = [
  { value: "booking_issue", label: "Booking Issue" },
  { value: "payment_issue", label: "Payment Issue" },
  { value: "professional_service_issue", label: "Professional Service Issue" },
  { value: "customer_account_issue", label: "Customer Account Issue" },
  { value: "business_account_issue", label: "Business Account Issue" },
  { value: "bank_withdrawal_issue", label: "Bank Account or Withdrawal Issue" },
  { value: "technical_issue", label: "Technical Issue" },
  { value: "verification_issue", label: "Verification Issue" },
  { value: "other_enquiry", label: "Other Enquiry" },
];

export function getSupportIssueCategoryLabel(category: string | null | undefined): string {
  const found = SUPPORT_ISSUE_CATEGORIES.find((c) => c.value === category);
  if (found) return found.label;
  return category ? category.replace(/_/g, " ") : "General Enquiry";
}

export function buildWhatsAppSupportUrl(params?: {
  bookingReference?: string | null;
  transactionReference?: string | null;
  supportReference?: string | null;
  accountType?: string | null;
  topic?: string | null;
  customMessage?: string | null;
}): string {
  const lines: string[] = [];

  if (params?.customMessage) {
    lines.push(params.customMessage);
  } else {
    lines.push("Hello EasyLife Customer Support, I need assistance.");
  }

  if (params?.accountType) {
    lines.push(`Account Type: ${params.accountType.replace(/_/g, " ")}`);
  }
  if (params?.topic) {
    lines.push(`Topic: ${getSupportIssueCategoryLabel(params.topic)}`);
  }
  if (params?.bookingReference) {
    lines.push(`Booking Reference: ${params.bookingReference}`);
  }
  if (params?.transactionReference) {
    lines.push(`Transaction Reference: ${params.transactionReference}`);
  }
  if (params?.supportReference) {
    lines.push(`Support Reference: ${params.supportReference}`);
  }

  const text = lines.join("\n");
  return `https://wa.me/${OFFICIAL_SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

export function buildContactSupportPath(params?: {
  category?: SupportIssueCategory | string | null;
  accountType?: SupportAccountType | string | null;
  bookingReference?: string | null;
  transactionReference?: string | null;
  subject?: string | null;
}): string {
  const qs = new URLSearchParams();
  if (params?.category) qs.set("category", params.category);
  if (params?.accountType) qs.set("accountType", params.accountType);
  if (params?.bookingReference) qs.set("bookingRef", params.bookingReference);
  if (params?.transactionReference) qs.set("txRef", params.transactionReference);
  if (params?.subject) qs.set("subject", params.subject);
  const query = qs.toString();
  return query ? `/contact?${query}` : "/contact";
}
