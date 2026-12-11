import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { verifyGuestBookingToken } from "@/lib/guestToken";
import { checkRateLimit } from "@/lib/security";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { parseAndValidateStayDates } from "@/lib/services/pricing";
import { checkSuiteAvailability } from "@/lib/services/availabilityService";
import { validateSuiteStayEligibility } from "@/lib/services/roomUtils";
import {
  loadActiveRevenueConfig,
  lookupPromoCode,
} from "@/lib/services/revenueService";
import { calculateDynamicStayPricing } from "@/lib/services/revenueUtils";
import { recomputeBookingRollup } from "@/lib/services/bookingLedger";
import { sendBookingConfirmationEmail } from "@/lib/services/emailService";
import { issueSquareRefundsForAmount } from "@/lib/services/squareRefundService";
import { restoreVoucherPaymentsForBooking } from "@/lib/services/voucherService";
import type { SelectedAddonSnapshot } from "@/lib/types/revenue";

export const runtime = "nodejs";

const RescheduleSchema = z.object({
  bookingId: z.string().min(1),
  guestToken: z.string().optional(),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  previewOnly: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = RescheduleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Please select valid check-in and check-out dates.",
        },
        { status: 400 }
      );
    }

    const { bookingId, guestToken, checkIn, checkOut, previewOnly } =
      parsed.data;

    const clientIp =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      "unknown";
    const rl = checkRateLimit({
      key: `reschedule:${clientIp}:${bookingId}`,
      maxRequests: previewOnly ? 30 : 8,
      windowMs: 5 * 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Too many reschedule requests. Please wait ${rl.retryAfterSeconds}s and try again.`,
        },
        { status: 429 }
      );
    }

    const admin = createAdminClient();
    const { data: booking } = await admin
      .from("bookings")
      .select("*")
      .eq("id", bookingId)
      .maybeSingle();

    if (!booking) {
      return NextResponse.json(
        { error: "Reservation not found." },
        { status: 404 }
      );
    }

    // Authorize: Admin, Session Owner, or Valid Guest HMAC Token
    let isAuthorized = verifyGuestBookingToken({
      token: guestToken,
      bookingId: String(booking.id),
      guestEmail: booking.guest_email ? String(booking.guest_email) : null,
    });
    let actingUserId: string | null = null;
    let isAdminUser = false;

    if (!isAuthorized) {
      try {
        const supabase = await createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          actingUserId = user.id;
          if (booking.user_id && String(booking.user_id) === user.id) {
            isAuthorized = true;
          } else {
            const { data: profile } = await supabase
              .from("profiles")
              .select("role")
              .eq("id", user.id)
              .maybeSingle();
            if (profile?.role === "admin") {
              isAuthorized = true;
              isAdminUser = true;
            }
          }
        }
      } catch {
        isAuthorized = false;
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        { error: "You are not authorized to modify this reservation." },
        { status: 403 }
      );
    }

    if (String(booking.status) !== "confirmed") {
      return NextResponse.json(
        {
          error:
            "Only confirmed upcoming reservations can be rescheduled online.",
        },
        { status: 400 }
      );
    }

    if (String(booking.rate_plan || "flexible") === "non_refundable") {
      return NextResponse.json(
        {
          error:
            "Advance Purchase non-refundable stays must be modified directly through our concierge desk.",
        },
        { status: 400 }
      );
    }

    const [{ data: room }, settings, revenueConfig] = await Promise.all([
      admin.from("rooms").select("*").eq("id", booking.room_id).single(),
      getPublicHotelSettings(),
      loadActiveRevenueConfig(),
    ]);

    if (!room) {
      return NextResponse.json({ error: "Suite not found." }, { status: 404 });
    }

    const maxSuiteNights = Math.max(1, Number(room.max_nights ?? 60) || 60);
    const dateCheck = parseAndValidateStayDates(
      checkIn,
      checkOut,
      maxSuiteNights
    );
    if (!dateCheck.ok) {
      return NextResponse.json({ error: dateCheck.error }, { status: 400 });
    }

    const stayCheck = validateSuiteStayEligibility({
      status: room.status ? String(room.status) : "active",
      minNights: Number(room.min_nights ?? 1),
      maxNights: maxSuiteNights,
      nights: dateCheck.nights,
    });
    if (!stayCheck.ok) {
      return NextResponse.json({ error: stayCheck.error }, { status: 400 });
    }

    const availability = await checkSuiteAvailability({
      roomId: String(room.id),
      checkIn,
      checkOut,
      excludeBookingId: String(booking.id),
    });
    if (!availability.available) {
      return NextResponse.json(
        {
          error:
            availability.conflictMessage ||
            "This suite is unavailable for those new dates.",
        },
        { status: 409 }
      );
    }

    const existingPromoCode = booking.promo_code
      ? String(booking.promo_code)
      : undefined;
    const promoRecord = existingPromoCode
      ? await lookupPromoCode(existingPromoCode)
      : null;

    const existingAddons = Array.isArray(booking.selected_addons)
      ? (booking.selected_addons as SelectedAddonSnapshot[]).map((a) => a.id)
      : [];

    const { pricing, dynamic } = calculateDynamicStayPricing({
      baseNightlyDollars: Number(room.price_per_night),
      roomId: String(room.id),
      checkIn,
      nights: dateCheck.nights,
      paymentPlan:
        booking.payment_plan === "full" ? "full" : "deposit",
      ratePlan: booking.rate_plan ? String(booking.rate_plan) : "flexible",
      settings,
      rateRules: revenueConfig.rateRules,
      inputPromoCode: existingPromoCode,
      promoRecord,
      selectedAddonIds: existingAddons,
      addonCatalog: revenueConfig.stayAddons,
    });

    const previousTotalCents =
      Number(booking.amount_total_cents || 0) ||
      Math.round(Number(booking.total_price || 0) * 100);
    const netPaidCents = Math.max(
      0,
      Number(booking.amount_paid_cents || 0) -
        Number(booking.amount_refunded_cents || 0)
    );
    const priceDeltaCents = pricing.totalCents - previousTotalCents;
    const newRemainingBalanceCents = Math.max(
      0,
      pricing.totalCents - netPaidCents
    );
    const creditDueCents = Math.max(0, netPaidCents - pricing.totalCents);

    if (previewOnly) {
      return NextResponse.json({
        success: true,
        preview: true,
        available: true,
        checkIn,
        checkOut,
        nights: pricing.nights,
        currency: pricing.currency,
        previousTotalCents,
        newTotalCents: pricing.totalCents,
        priceDeltaCents,
        paidCents: netPaidCents,
        newRemainingBalanceCents,
        creditDueCents,
      });
    }

    // Optimistic concurrency guard: only one concurrent reschedule can win the update
    const nowIso = new Date().toISOString();
    const priorUpdatedAt = booking.updated_at ? String(booking.updated_at) : null;
    let updateQuery = admin
      .from("bookings")
      .update({
        check_in: checkIn,
        check_out: checkOut,
        nights: pricing.nights,
        nightly_rate_cents: pricing.nightlyRateCents,
        subtotal_cents: pricing.subtotalCents,
        tax_cents: pricing.taxCents,
        fee_cents: pricing.feeCents,
        amount_total_cents: pricing.totalCents,
        deposit_required_cents: pricing.depositCents,
        total_price: Number((pricing.totalCents / 100).toFixed(2)),
        pricing_breakdown: pricing.stayLineItems,
        discount_cents: dynamic.discountCents,
        addons_cents: dynamic.addonsCents,
        selected_addons: dynamic.selectedAddons,
        rescheduled_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", booking.id)
      .eq("status", "confirmed");

    if (priorUpdatedAt) {
      updateQuery = updateQuery.eq("updated_at", priorUpdatedAt);
    }

    const { data: lockedBooking, error: updateErr } = await updateQuery
      .select("id")
      .maybeSingle();

    if (updateErr) {
      if (updateErr.code === "23P01") {
        return NextResponse.json(
          { error: "Those dates were just reserved by another guest." },
          { status: 409 }
        );
      }
      console.error("Reschedule booking update error:", updateErr.message);
      return NextResponse.json(
        { error: "Could not reschedule reservation. Please try again." },
        { status: 500 }
      );
    }

    if (!lockedBooking) {
      return NextResponse.json(
        {
          error:
            "This reservation was just updated in another request. Please refresh and try again.",
        },
        { status: 409 }
      );
    }

    // Refund any overpayment credit: restore gift vouchers first (never cash), then refund Square
    let refundedCreditCents = 0;
    let pendingCreditCents = creditDueCents;
    if (creditDueCents > 0) {
      try {
        const voucherRestoredCents = await restoreVoucherPaymentsForBooking({
          bookingId: String(booking.id),
          targetCents: creditDueCents,
          note: `Reschedule rate adjustment (${checkIn} to ${checkOut})`,
        });
        refundedCreditCents += voucherRestoredCents;

        const remainingCardRefundCents = Math.max(
          0,
          creditDueCents - voucherRestoredCents
        );
        if (remainingCardRefundCents > 0) {
          const idempotencyVersion = priorUpdatedAt ?? String(booking.id);
          const refundResult = await issueSquareRefundsForAmount({
            bookingId: String(booking.id),
            targetRefundCents: remainingCardRefundCents,
            reason: `Reschedule rate adjustment (${checkIn} to ${checkOut})`,
            initiatedBy: actingUserId,
            isAdminOverride: isAdminUser,
            idempotencyScope: `reschedule:${idempotencyVersion}:${checkIn}:${checkOut}`,
          });
          refundedCreditCents += refundResult.totalRefundedThisCall;
        }
        pendingCreditCents = Math.max(0, creditDueCents - refundedCreditCents);
      } catch (refundErr) {
        console.error(
          "Reschedule overpayment auto-refund failed; front desk follow-up needed:",
          refundErr
        );
      }
    }

    await recomputeBookingRollup(String(booking.id));
    await sendBookingConfirmationEmail(String(booking.id), {
      ignoreToggle: true,
    });

    revalidatePath("/profile");
    revalidatePath("/admin/bookings");
    revalidatePath("/admin/calendar");
    revalidatePath("/admin/housekeeping");

    return NextResponse.json({
      success: true,
      checkIn,
      checkOut,
      nights: pricing.nights,
      currency: pricing.currency,
      newTotalCents: pricing.totalCents,
      priceDeltaCents,
      newRemainingBalanceCents,
      creditDueCents,
      refundedCreditCents,
      pendingCreditCents,
    });
  } catch (err) {
    console.error("Reschedule booking route error:", err);
    return NextResponse.json(
      { error: "Unable to reschedule reservation. Please try again shortly." },
      { status: 500 }
    );
  }
}
