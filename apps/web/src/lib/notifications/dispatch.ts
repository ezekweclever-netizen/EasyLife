import { supabaseAdminFetch } from "@/lib/supabase/admin";

interface CreateNotificationInput {
  userId: string;
  notificationType: string;
  title: string;
  body: string;
  actionUrl?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  channels?: string[];
  metadata?: Record<string, unknown>;
}

/**
 * Dispatches an in-app + email notification through the existing PostgreSQL
 * `public.create_notification` RPC (shared across Customer & Professional dashboards).
 * Never throws so primary booking/payment operations remain resilient.
 */
export async function dispatchPlatformNotification(
  input: CreateNotificationInput
): Promise<boolean> {
  try {
    const res = await supabaseAdminFetch("/rest/v1/rpc/create_notification", {
      method: "POST",
      body: {
        p_user_id: input.userId,
        p_notification_type: input.notificationType,
        p_title: input.title,
        p_body: input.body,
        p_action_url: input.actionUrl ?? null,
        p_entity_type: input.entityType ?? null,
        p_entity_id: input.entityId ?? null,
        p_channels: input.channels ?? ["in_app", "email"],
        p_metadata: input.metadata ?? {},
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Synchronised Customer + Professional notifications when a new booking is submitted.
 */
export async function notifyNewBookingCreated(params: {
  bookingId: string;
  referenceCode: string;
  title: string;
  city: string;
  customerId: string;
  professionalId?: string | null;
}): Promise<void> {
  try {
    const jobs: Array<Promise<boolean>> = [
      dispatchPlatformNotification({
        userId: params.customerId,
        notificationType: "booking_submitted",
        title: `Booking Request Sent — #${params.referenceCode}`,
        body: `Your request "${params.title}" in ${params.city} has been received.`,
        actionUrl: `/bookings/${params.bookingId}`,
        entityType: "booking",
        entityId: params.bookingId,
        metadata: {
          booking_id: params.bookingId,
          reference_code: params.referenceCode,
        },
      }),
    ];

    if (params.professionalId) {
      const proRes = await supabaseAdminFetch<Array<{ user_id: string }>>(
        `/rest/v1/professional_profiles?id=eq.${encodeURIComponent(
          params.professionalId
        )}&limit=1&select=user_id`
      );
      const proUserId = proRes.ok ? proRes.data?.[0]?.user_id : null;
      if (proUserId && proUserId !== params.customerId) {
        jobs.push(
          dispatchPlatformNotification({
            userId: proUserId,
            notificationType: "new_booking",
            title: `New Booking Request — #${params.referenceCode}`,
            body: `A customer requested "${params.title}" in ${params.city}. Review and send a quote.`,
            actionUrl: `/pro/jobs/${params.bookingId}`,
            entityType: "booking",
            entityId: params.bookingId,
            metadata: {
              booking_id: params.bookingId,
              reference_code: params.referenceCode,
            },
          })
        );
      }
    }

    await Promise.all(jobs);
  } catch {
    // Non-blocking notification dispatch
  }
}

/**
 * Synchronised Customer + Professional notifications when an online booking payment succeeds.
 */
export async function notifyBookingPaymentConfirmed(params: {
  reference: string;
  bookingId?: string | null;
  amountKobo: number;
  payerUserId?: string | null;
}): Promise<void> {
  try {
    const amountNaira = Math.round((params.amountKobo || 0) / 100);
    const formattedAmount = `₦${amountNaira.toLocaleString()}`;

    let bookingRef = params.reference;
    let customerId = params.payerUserId || null;
    let proUserId: string | null = null;

    if (params.bookingId) {
      const bookRes = await supabaseAdminFetch<
        Array<{
          reference_code: string;
          customer_id: string;
          professional_id: string | null;
        }>
      >(
        `/rest/v1/bookings?id=eq.${encodeURIComponent(
          params.bookingId
        )}&limit=1&select=reference_code,customer_id,professional_id`
      );
      const b = bookRes.ok ? bookRes.data?.[0] : null;
      if (b) {
        bookingRef = b.reference_code || bookingRef;
        customerId = b.customer_id || customerId;
        if (b.professional_id) {
          const proRes = await supabaseAdminFetch<Array<{ user_id: string }>>(
            `/rest/v1/professional_profiles?id=eq.${encodeURIComponent(
              b.professional_id
            )}&limit=1&select=user_id`
          );
          proUserId = proRes.ok ? proRes.data?.[0]?.user_id || null : null;
        }
      }
    }

    const jobs: Array<Promise<boolean>> = [];

    if (customerId) {
      jobs.push(
        dispatchPlatformNotification({
          userId: customerId,
          notificationType: "payment_confirmed",
          title: `Payment Confirmed — ${formattedAmount}`,
          body: `Your online payment for booking #${bookingRef} (${formattedAmount}) has been confirmed.`,
          actionUrl: params.bookingId ? `/bookings/${params.bookingId}` : "/profile",
          entityType: "payment",
          entityId: params.bookingId ?? null,
          metadata: {
            reference: params.reference,
            amount_kobo: params.amountKobo,
            booking_reference: bookingRef,
          },
        })
      );
    }

    if (proUserId && proUserId !== customerId) {
      jobs.push(
        dispatchPlatformNotification({
          userId: proUserId,
          notificationType: "payment_confirmed",
          title: `Online Payment Confirmed for #${bookingRef}`,
          body: `Customer completed online payment of ${formattedAmount} for booking #${bookingRef}. You are clear to proceed.`,
          actionUrl: params.bookingId ? `/pro/jobs/${params.bookingId}` : "/pro/earnings",
          entityType: "payment",
          entityId: params.bookingId ?? null,
          metadata: {
            reference: params.reference,
            amount_kobo: params.amountKobo,
            booking_reference: bookingRef,
          },
        })
      );
    }

    await Promise.all(jobs);
  } catch {
    // Non-blocking notification dispatch
  }
}
