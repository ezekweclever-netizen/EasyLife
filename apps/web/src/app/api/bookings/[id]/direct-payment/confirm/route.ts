import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { supabaseAdminFetch } from "@/lib/supabase/admin";
import {
  confirmDirectBookingPayment,
  type DirectPaymentMethod,
} from "@/lib/finance";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { id: bookingId } = await context.params;

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  // Authoritatively determine whether caller is customer or assigned professional
  const bRes = await supabaseAdminFetch<
    Array<{ id: string; customer_id: string; professional_id: string | null }>
  >(
    `/rest/v1/bookings?select=id,customer_id,professional_id&id=eq.${encodeURIComponent(bookingId)}&deleted_at=is.null&limit=1`
  );
  const booking = bRes.ok ? bRes.data?.[0] : undefined;
  if (!booking) {
    return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  }

  let actorRole: "customer" | "professional" | null = null;
  if (booking.customer_id === auth.user.id) {
    actorRole = "customer";
  } else if (booking.professional_id) {
    const proRes = await supabaseAdminFetch<Array<{ id: string; user_id: string }>>(
      `/rest/v1/professional_profiles?select=id,user_id&id=eq.${encodeURIComponent(booking.professional_id)}&limit=1`
    );
    if (proRes.ok && proRes.data?.[0]?.user_id === auth.user.id) {
      actorRole = "professional";
    }
  }

  if (!actorRole) {
    return NextResponse.json(
      { error: "Only the booking customer or assigned professional may confirm direct payment." },
      { status: 403 }
    );
  }

  const amountVal =
    body.confirmedAmountNaira !== undefined && body.confirmedAmountNaira !== null && body.confirmedAmountNaira !== ""
      ? Number(body.confirmedAmountNaira)
      : undefined;

  const result = await confirmDirectBookingPayment({
    bookingId,
    actorUserId: auth.user.id,
    actorRole,
    directPaymentMethod: body.directPaymentMethod as DirectPaymentMethod | undefined,
    confirmedAmountNaira: Number.isFinite(amountVal) ? amountVal : undefined,
    notes: typeof body.notes === "string" ? body.notes : undefined,
  });

  return NextResponse.json(result, { status: result.status });
}
