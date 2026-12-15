import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { submitQualifiedBusinessLead } from "@/lib/finance";

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const auth = await getAuthenticatedUser();
  const businessId = String(body.businessId || "").trim();
  if (!businessId) {
    return NextResponse.json({ error: "Business ID is required." }, { status: 400 });
  }

  const result = await submitQualifiedBusinessLead({
    businessId,
    customerUserId: auth?.user?.id || null,
    customerName: String(body.customerName || ""),
    customerEmail: typeof body.customerEmail === "string" ? body.customerEmail : auth?.user?.email || null,
    customerPhone: typeof body.customerPhone === "string" ? body.customerPhone : null,
    city: typeof body.city === "string" ? body.city : null,
    serviceNeeded: String(body.serviceNeeded || ""),
    message: String(body.message || ""),
    budgetNaira: body.budgetNaira !== undefined && body.budgetNaira !== "" ? Number(body.budgetNaira) : null,
    sourceType: "business_hub_enquiry",
  });

  return NextResponse.json(result, { status: result.status });
}
