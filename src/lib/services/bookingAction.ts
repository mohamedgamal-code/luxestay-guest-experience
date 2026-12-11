/** @format */
"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  bigIntToNumber,
  formatSquareError,
  getActiveSquareContext,
} from "@/lib/square";
import { verifyGuestBookingToken } from "@/lib/guestToken";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { calculateRefundEligibility } from "@/lib/services/pricing";
import { recomputeBookingRollup } from "@/lib/services/bookingLedger";
import { sendBookingCancellationEmail } from "@/lib/services/emailService";
import { issueSquareRefundsForAmount } from "@/lib/services/squareRefundService";
import { resolveCancelFailureRecovery } from "@/lib/services/paymentUtils";

/**
 * Cancels an existing reservation with ownership verification (session owner, admin,
 * or verified guest HMAC token), atomic DB status lock, 24-hour policy check,
 * and automated Square refunds.
 */
export async function cancelBooking(bookingId: string, guestToken?: string) {
  let lockedBookingId: string | null = null;
  let refundedCents = 0;

  try {
    let user: { id: string } | null = null;
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      if (data?.user) {
        user = { id: data.user.id };
      }
    } catch {
      user = null;
    }

    if (!user && !guestToken) {
      return {
        success: false,
        error: "Please sign in or verify your confirmation code to cancel.",
      };
    }

    const admin = createAdminClient();
    const [profileRes, bookingRes, settings] = await Promise.all([
      user
        ? admin.from("profiles").select("role").eq("id", user.id).maybeSingle()
        : Promise.resolve({ data: null }),
      admin.from("bookings").select("*").eq("id", bookingId).maybeSingle(),
      getPublicHotelSettings(),
    ]);

    const existingBooking = bookingRes.data;
    if (!existingBooking) {
      return { success: false, error: "Reservation not found." };
    }

    const isAdmin = profileRes.data?.role === "admin";
    const isSessionOwner = Boolean(
      user && existingBooking.user_id && existingBooking.user_id === user.id
    );
    const isValidGuest = verifyGuestBookingToken({
      token: guestToken,
      bookingId: String(existingBooking.id),
      guestEmail: existingBooking.guest_email
        ? String(existingBooking.guest_email)
        : null,
    });

    if (!isSessionOwner && !isAdmin && !isValidGuest) {
      return {
        success: false,
        error: "You are not authorized to cancel this reservation.",
      };
    }

    if (existingBooking.status !== "confirmed") {
      return {
        success: false,
        error: "This reservation cannot be cancelled in its current state.",
      };
    }

    // Atomic state lock: only one concurrent request can transition confirmed -> cancelling
    const { data: lockedBooking } = await admin
      .from("bookings")
      .update({
        status: "cancelling",
        updated_at: new Date().toISOString(),
      })
      .eq("id", bookingId)
      .eq("status", "confirmed")
      .select("*")
      .maybeSingle();

    if (!lockedBooking) {
      return {
        success: false,
        error: "This reservation is already being cancelled.",
      };
    }

    lockedBookingId = lockedBooking.id;

    const isNonRefundableRate =
      String(lockedBooking.rate_plan || "flexible") === "non_refundable";

    const rawEligibility = calculateRefundEligibility(
      {
        check_in: String(lockedBooking.check_in),
        nightly_rate_cents: Number(lockedBooking.nightly_rate_cents || 0),
        deposit_required_cents: Number(lockedBooking.deposit_required_cents || 0),
        amount_paid_cents: Number(lockedBooking.amount_paid_cents || 0),
        amount_refunded_cents: Number(lockedBooking.amount_refunded_cents || 0),
      },
      settings
    );

    const eligibility = isNonRefundableRate
      ? {
          ...rawEligibility,
          isFreeWindow: false,
          refundableCents: 0,
          retainedDepositCents: Math.max(
            0,
            Number(lockedBooking.amount_paid_cents || 0) -
              Number(lockedBooking.amount_refunded_cents || 0)
          ),
        }
      : rawEligibility;

    if (eligibility.refundableCents > 0) {
      let remainingRefundTarget = eligibility.refundableCents;

      // 1. Restore voucher-paid portions back to gift_vouchers (never cash)
      const { restoreVoucherPaymentsForBooking } = await import(
        "@/lib/services/voucherService"
      );
      const restoredCents = await restoreVoucherPaymentsForBooking({
        bookingId: lockedBooking.id,
        targetCents: remainingRefundTarget,
        note: "Restored on booking cancellation",
      });
      if (restoredCents > 0) {
        refundedCents += restoredCents;
        remainingRefundTarget = Math.max(
          0,
          remainingRefundTarget - restoredCents
        );
      }

      // 2. Refund remaining card-paid portion via Square
      if (remainingRefundTarget > 0) {
        const refundResult = await issueSquareRefundsForAmount({
          bookingId: lockedBooking.id,
          targetRefundCents: remainingRefundTarget,
          reason: eligibility.isFreeWindow
            ? `Guest cancelled within free ${settings.free_cancellation_hours}h window`
            : `Guest cancelled within ${settings.free_cancellation_hours}h (1-night deposit retained)`,
          initiatedBy: user?.id ?? null,
          isAdminOverride: false,
          idempotencyScope: "cancel",
        });
        refundedCents += refundResult.totalRefundedThisCall;
      }
    }

    await admin
      .from("bookings")
      .update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        cancellation_reason: isNonRefundableRate
          ? "Guest cancellation (Advance Purchase non-refundable rate)"
          : eligibility.isFreeWindow
            ? "Guest cancellation (free window)"
            : "Guest cancellation (1-night deposit retained)",
        expires_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", lockedBooking.id);

    await recomputeBookingRollup(lockedBooking.id);
    await sendBookingCancellationEmail(lockedBooking.id, {
      refundedCents,
      retainedDepositCents: eligibility.retainedDepositCents,
    });

    if (lockedBooking.room_id && lockedBooking.check_in && lockedBooking.check_out) {
      try {
        const { notifyNextWaitlistGuestForFreedDates } = await import(
          "@/lib/services/waitlistService"
        );
        await notifyNextWaitlistGuestForFreedDates({
          roomId: String(lockedBooking.room_id),
          freedCheckIn: String(lockedBooking.check_in).slice(0, 10),
          freedCheckOut: String(lockedBooking.check_out).slice(0, 10),
        });
      } catch (wlErr) {
        console.warn("Waitlist cancellation trigger skipped:", wlErr);
      }
    }

    revalidatePath("/profile");
    revalidatePath("/admin/dashboard");
    revalidatePath("/admin/bookings");
    revalidatePath("/admin/housekeeping");
    revalidatePath("/admin/inquiries");

    return {
      success: true,
      refundedCents,
      retainedDepositCents: eligibility.retainedDepositCents,
      currency: lockedBooking.currency || settings.currency || "CAD",
    };
  } catch (err) {
    // Roll back lock to confirmed if Square failed before refunding anything
    if (
      lockedBookingId &&
      resolveCancelFailureRecovery(refundedCents) === "rollback-to-confirmed"
    ) {
      const admin = createAdminClient();
      await admin
        .from("bookings")
        .update({
          status: "confirmed",
          updated_at: new Date().toISOString(),
        })
        .eq("id", lockedBookingId)
        .eq("status", "cancelling");
    }

    const formatted = formatSquareError(err);
    console.error("Cancel booking error:", err);
    return { success: false, error: formatted.message };
  }
}

/**
 * Admin-only override refund (supports full refund even inside the 24h penalty window or partial goodwill refunds).
 */
export async function adminRefundBooking(params: {
  bookingId: string;
  amountCents: number;
  reason: string;
}) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { success: false, error: "Authentication required." };
    }

    const admin = createAdminClient();
    const { data: profile } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.role !== "admin") {
      return { success: false, error: "Administrator privileges required." };
    }

    const [{ data: booking }, { data: activeRefunds }] = await Promise.all([
      admin
        .from("bookings")
        .select("*")
        .eq("id", params.bookingId)
        .maybeSingle(),
      admin
        .from("booking_refunds")
        .select("amount_cents")
        .eq("booking_id", params.bookingId)
        .in("status", ["pending", "completed"]),
    ]);

    if (!booking) {
      return { success: false, error: "Reservation not found." };
    }

    const reservedRefundTotal = Math.max(
      Number(booking.amount_refunded_cents || 0),
      (activeRefunds ?? []).reduce(
        (sum, r) => sum + Number(r.amount_cents || 0),
        0
      )
    );

    const maxRefundable = Math.max(
      0,
      Number(booking.amount_paid_cents || 0) - reservedRefundTotal
    );

    const safeAmountCents = Math.min(
      Math.max(0, Math.round(params.amountCents)),
      maxRefundable
    );

    if (safeAmountCents <= 0) {
      return {
        success: false,
        error: "No refundable balance remains on this reservation.",
      };
    }

    const { totalRefundedThisCall } = await issueSquareRefundsForAmount({
      bookingId: booking.id,
      targetRefundCents: safeAmountCents,
      reason: params.reason.trim() || "Admin override refund",
      initiatedBy: user.id,
      isAdminOverride: true,
      idempotencyScope: `admin-${Date.now()}`,
    });

    await recomputeBookingRollup(booking.id);

    revalidatePath("/profile");
    revalidatePath("/admin/dashboard");
    revalidatePath("/admin/bookings");

    return {
      success: true,
      refundedCents: totalRefundedThisCall,
    };
  } catch (err) {
    const formatted = formatSquareError(err);
    console.error("Admin refund error:", err);
    return { success: false, error: formatted.message };
  }
}

/**
 * Fallback reconciliation for /checkout/confirmation if a guest returns from Square Hosted Checkout
 * before the asynchronous webhook arrives. Supports both signed-in sessions and signed guest tokens.
 */
export async function syncBookingPaymentStatus(
  bookingId: string,
  guestToken?: string
) {
  try {
    let user: { id: string } | null = null;
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      if (data?.user) {
        user = { id: data.user.id };
      }
    } catch {
      user = null;
    }

    if (!user && !guestToken) {
      return { success: false, error: "Authentication or confirmation link required." };
    }

    const admin = createAdminClient();
    const [profileRes, bookingRes] = await Promise.all([
      user
        ? admin.from("profiles").select("role").eq("id", user.id).maybeSingle()
        : Promise.resolve({ data: null }),
      admin
        .from("bookings")
        .select("*, rooms(name, category, image_url)")
        .eq("id", bookingId)
        .maybeSingle(),
    ]);

    const booking = bookingRes.data;
    if (!booking) {
      return { success: false, error: "Reservation not found." };
    }

    const isAdmin = profileRes.data?.role === "admin";
    const isSessionOwner = Boolean(
      user && booking.user_id && booking.user_id === user.id
    );
    const isValidGuest = verifyGuestBookingToken({
      token: guestToken,
      bookingId: String(booking.id),
      guestEmail: booking.guest_email ? String(booking.guest_email) : null,
    });

    if (!isSessionOwner && !isAdmin && !isValidGuest) {
      return { success: false, error: "Unauthorized." };
    }

    const { data: pendingPayments } = await admin
      .from("booking_payments")
      .select("*")
      .eq("booking_id", booking.id)
      .eq("status", "pending")
      .not("square_order_id", "is", null);

    if (pendingPayments && pendingPayments.length > 0) {
      try {
        const { client: squareClient } = await getActiveSquareContext();
        for (const pending of pendingPayments) {
          if (!pending.square_order_id) continue;
          const orderRes = await squareClient.orders.get({
            orderId: pending.square_order_id,
          });
          const tenders = orderRes.order?.tenders ?? [];
          const completedTender = tenders.find((t) => Boolean(t.paymentId));
          if (completedTender?.paymentId) {
            const payRes = await squareClient.payments.get({
              paymentId: completedTender.paymentId,
            });
            const sqPay = payRes.payment;
            if (sqPay?.status === "COMPLETED") {
              await admin
                .from("booking_payments")
                .update({
                  status: "completed",
                  amount_cents:
                    bigIntToNumber(sqPay.amountMoney?.amount) ||
                    Number(pending.amount_cents),
                  square_payment_id: sqPay.id,
                  receipt_url: sqPay.receiptUrl ?? null,
                  card_brand: sqPay.cardDetails?.card?.cardBrand ?? null,
                  card_last_4: sqPay.cardDetails?.card?.last4 ?? null,
                  paid_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                })
                .eq("id", pending.id);
            }
          }
        }
        await recomputeBookingRollup(booking.id);
      } catch (syncErr) {
        console.warn("Square fallback sync skipped:", syncErr);
      }
    }

    const [{ data: freshBooking }, { data: payments }] = await Promise.all([
      admin
        .from("bookings")
        .select("*, rooms(name, category, image_url)")
        .eq("id", booking.id)
        .single(),
      admin
        .from("booking_payments")
        .select("*")
        .eq("booking_id", booking.id)
        .order("created_at", { ascending: false }),
    ]);

    const sanitizedBooking = freshBooking
      ? {
          ...freshBooking,
          internal_notes: isAdmin ? freshBooking.internal_notes : undefined,
        }
      : null;

    return {
      success: true,
      booking: sanitizedBooking,
      payments: payments ?? [],
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Sync failed.",
    };
  }
}

export async function deleteBooking(bookingId: string) {
  return cancelBooking(bookingId);
}