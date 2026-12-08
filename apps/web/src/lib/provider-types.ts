import type { ProviderType } from "@easylife/shared-types";

export interface ProviderTypeOption {
  id: ProviderType;
  label: string;
  badge: string;
  description: string;
}

export const PROVIDER_TYPE_OPTIONS: ProviderTypeOption[] = [
  {
    id: "trade_technician",
    label: "Trade Technician",
    badge: "Home & Auto Trades",
    description:
      "Plumber, electrician, solar/inverter installer, AC or generator technician, auto mechanic.",
  },
  {
    id: "freelancer",
    label: "Digital / Creative Freelancer",
    badge: "Digital & Creative",
    description:
      "Web or mobile developer, graphic designer, social media manager, writer, photographer, tutor.",
  },
  {
    id: "technical_specialist",
    label: "Technical & Engineering Specialist",
    badge: "IT & Industrial",
    description:
      "Networking, CCTV, cybersecurity, structural/mechanical/industrial engineering, NDT, oil & gas.",
  },
  {
    id: "consultant",
    label: "Business & Advisory Consultant",
    badge: "Advisory & Training",
    description:
      "Accountant, tax/CAC advisor, HR, business consultant, career coach, agro consultant.",
  },
  {
    id: "service_business",
    label: "Registered Service Business",
    badge: "Company / SME",
    description:
      "Facility management, cleaning firm, catering company, construction contractor, logistics firm.",
  },
  {
    id: "agency",
    label: "Digital / Creative / Staffing Agency",
    badge: "Agency / Studio",
    description:
      "Marketing agency, software studio, event management company, recruitment or staffing agency.",
  },
  {
    id: "general_artisan",
    label: "Artisan & Personal Services",
    badge: "Craft & Personal",
    description:
      "Tailor, fashion designer, hairdresser, barber, makeup artist, carpenter, painter, welder.",
  },
  {
    id: "dispatch_rider",
    label: "Delivery & Dispatch Operator",
    badge: "Logistics & Moving",
    description:
      "Local dispatch rider, courier runner, interstate parcel transport, moving & haulage operator.",
  },
  {
    id: "property_agent",
    label: "Property & Tenancy Consultant",
    badge: "Advisory Only",
    description:
      "Facility coordination and tenancy advisory only (strictly no property listings or ads).",
  },
];

export const PROVIDER_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  PROVIDER_TYPE_OPTIONS.map((opt) => [opt.id, opt.label])
);

export function getProviderTypeLabel(value?: string | null): string {
  if (!value) return "Service Professional";
  return (
    PROVIDER_TYPE_LABELS[value] ||
    value
      .replace(/_/g, " ")
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
  );
}
