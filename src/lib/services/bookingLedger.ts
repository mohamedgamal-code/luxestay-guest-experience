import "server-only";

import { createAdminClient } from "@/utils/supabase/admin";
import { incrementPromoCodeUsage } from "@/lib/services/revenueService";
import { sendBookingConfirmationEmail } from "@/lib/services/emailService";

let lastHoldExpiryRunMs = 0;

/**
 * Expires stale pending_payment booking holds so abandoned checkouts release inventory immediately.
 * Read-heavy endpoints can pass `minIntervalMs` (e.g., 30_000) to avoid write-on-read amplification.
 */
export async function expireStaleBookingHolds(options?: {
  minIntervalMs?: number;
}): Promise<void> {
  const minInterval = options?.minIntervalMs ?? 0;
  const nowMs = Date.now();
  if (minInterval > 0 && nowMs - lastHoldExpiryRunMs < minInterval) {
    return;
  }
  lastHoldExpiryRunMs = nowMs;

  try {
    const admin = createAdminClient();
    const { error } = await admin.rpc("expire_stale_booking_holds");
    if (error) {
      // Fallback inline update if RPC isn't available yet
      await admin
        .from("bookings")
        .update({
          status: "expired",
          payment_status: "failed",
          updated_at: new Date().toISOString(),
        })
        .eq("status", "pending_payment")
        .lt("expires_at", new Date().toISOString());
    }
  } catch (err) {
    console.warn("expireStaleBookingHolds skipped:", err);
  }
}

/**
 * Recomputes booking rollup totals & monotonic payment_status from booking_payments and booking_refunds.
 * Enforces state-machine monotonicity so delayed webhooks never downgrade paid/refunded bookings.
 */
export async function recomputeBookingRollup(bookingId: string) {
  const admin = createAdminClient();

  const [{ data: booking }, { data: payments }, { data: refunds }] =
    await Promise.all([
      admin.from("bookings").select("*").eq("id", bookingId).single(),
      admin
        .from("booking_payments")
        .select("*")
        .eq("booking_id", bookingId),
      admin
        .from("booking_refunds")
        .select("*")
        .eq("booking_id", bookingId),
    ]);

  if (!booking) return null;

  const paymentRows = payments ?? [];
  const refundRows = refunds ?? [];

  const paidStatuses = new Set(["completed", "partially_refunded", "refunded"]);
  const totalPaidCents = paymentRows
    .filter((p) => paidStatuses.has(p.status))
    .reduce((sum, p) => sum + Number(p.amount_cents || 0), 0);

  const totalRefundedFromRefunds = refundRows
    .filter((r) => r.status === "completed")
    .reduce((sum, r) => sum + Number(r.amount_cents || 0), 0);

  const totalRefundedFromPayments = paymentRows.reduce(
    (sum, p) => sum + Number(p.refunded_cents || 0),
    0
  );

  const totalRefundedCents = Math.max(
    totalRefundedFromRefunds,
    totalRefundedFromPayments
  );

  const amountTotalCents =
    Number(booking.amount_total_cents || 0) ||
    Math.round(Number(booking.total_price || 0) * 100);

  let nextStatus: string = booking.status;
  let nextPaymentStatus: string = booking.payment_status;

  if (booking.payment_status === "disputed") {
    nextPaymentStatus = "disputed";
  } else if (totalPaidCents > 0 && totalRefundedCents >= totalPaidCents) {
    nextPaymentStatus = "refunded";
    if (booking.status !== "cancelled") {
      nextStatus = "cancelled";
    }
  } else if (totalRefundedCents > 0) {
    nextPaymentStatus = "partially_refunded";
  } else if (totalPaidCents >= amountTotalCents && amountTotalCents > 0) {
    nextPaymentStatus = "paid";
    if (booking.status === "pending_payment" || booking.status === "expired") {
      nextStatus = "confirmed";
    }
  } else if (totalPaidCents > 0) {
    nextPaymentStatus = "deposit_paid";
    if (booking.status === "pending_payment" || booking.status === "expired") {
      nextStatus = "confirmed";
    }
  } else {
    const allFailedOrCanceled =
      paymentRows.length > 0 &&
      paymentRows.every((p) => p.status === "failed" || p.status === "canceled");
    if (allFailedOrCanceled && booking.status === "pending_payment") {
      nextStatus = "failed";
      nextPaymentStatus = "failed";
    }
  }

  const updatePayload: Record<string, unknown> = {
    amount_paid_cents: totalPaidCents,
    amount_refunded_cents: totalRefundedCents,
    status: nextStatus,
    payment_status: nextPaymentStatus,
    updated_at: new Date().toISOString(),
  };

  if (nextStatus === "confirmed" || nextStatus === "failed") {
    updatePayload.expires_at = null;
  }

  const { data: updated } = await admin
    .from("bookings")
    .update(updatePayload)
    .eq("id", bookingId)
    .select("*")
    .single();

  if (booking.status !== "confirmed" && nextStatus === "confirmed") {
    // Atomically claim confirmation_email_sent_at so concurrent rollups
    // increment promo usage and dispatch confirmation email at most once.
    let claimedConfirmation = true;
    try {
      const { data: claimed, error: claimErr } = await admin
        .from("bookings")
        .update({ confirmation_email_sent_at: new Date().toISOString() })
        .eq("id", bookingId)
        .is("confirmation_email_sent_at", null)
        .select("id")
        .maybeSingle();
      if (!claimErr) {
        claimedConfirmation = Boolean(claimed);
      }
    } catch {
      // Pre-migration DB without confirmation_email_sent_at falls back to running once
    }

    if (claimedConfirmation) {
      if (booking.promo_code) {
        await incrementPromoCodeUsage(String(booking.promo_code));
      }
      await sendBookingConfirmationEmail(bookingId);
    }
  }

  return updated;
}
