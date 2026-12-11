import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import crypto from "node:crypto";
import { z } from "zod";
import type { Square } from "square";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  bigIntToNumber,
  buildSquareOrderInput,
  formatSquareError,
  getActiveSquareContext,
} from "@/lib/square";
import { checkRateLimit } from "@/lib/security";
import { signGuestBookingToken } from "@/lib/guestToken";
import { parseAndValidateStayDates } from "@/lib/services/pricing";
import {
  expireStaleBookingHolds,
  recomputeBookingRollup,
} from "@/lib/services/bookingLedger";
import { checkSuiteAvailability } from "@/lib/services/availabilityService";
import { validateSuiteStayEligibility } from "@/lib/services/roomUtils";
import {
  generateConfirmationCode,
  GuestDetailsSchema,
  normalizeGuestEmail,
  validateSuiteOccupancy,
} from "@/lib/services/guestBookingUtils";
import {
  loadActiveRevenueConfig,
  lookupPromoCode,
} from "@/lib/services/revenueService";
import { calculateDynamicStayPricing } from "@/lib/services/revenueUtils";
import {
  lookupGiftVoucherByCode,
  redeemGiftVoucherAtomically,
  restoreGiftVouchersForBooking,
} from "@/lib/services/voucherService";
import { evaluateGiftVoucherApplication } from "@/lib/services/voucherUtils";
import { resolveChargeIdempotency } from "@/lib/services/paymentUtils";
import { DIRECT_WEB_SOURCE_ID } from "@/lib/types/pms";

export const runtime = "nodejs";

const ChargeRequestSchema = z.object({
  roomId: z.string().min(1),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentPlan: z.enum(["deposit", "full"]).default("deposit"),
  ratePlan: z
    .enum(["flexible", "non_refundable", "breakfast_included"])
    .default("flexible"),
  bookingSourceCode: z.string().trim().max(40).optional(),
  promoCode: z.string().trim().max(40).optional(),
  voucherCode: z.string().trim().max(32).optional(),
  addonIds: z.array(z.string().min(1)).max(20).optional().default([]),
  guestDetails: GuestDetailsSchema.optional(),
  sourceId: z.string().min(1).optional(),
  verificationToken: z.string().optional(),
  idempotencyKey: z.string().uuid(),
});

function getClientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function POST(request: NextRequest) {
  let createdBookingId: string | null = null;
  let createdPaymentRowId: string | null = null;
  let redeemedVoucherCents = 0;

  try {
    const body = await request.json();
    const parsed = ChargeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid payment request." },
        { status: 400 }
      );
    }

    const {
      roomId,
      checkIn,
      checkOut,
      paymentPlan,
      ratePlan,
      bookingSourceCode,
      promoCode,
      voucherCode,
      addonIds,
      guestDetails,
      sourceId,
      verificationToken,
      idempotencyKey,
    } = parsed.data;

    // 1. Resolve optional authenticated user; allow frictionless Guest Checkout when guestDetails are provided
    let user: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null =
      null;
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      if (data?.user) {
        user = {
          id: data.user.id,
          email: data.user.email ?? undefined,
          user_metadata: data.user.user_metadata as Record<string, unknown> | undefined,
        };
      }
    } catch {
      user = null;
    }

    const resolvedEmail = normalizeGuestEmail(
      guestDetails?.guestEmail || user?.email || ""
    );
    const resolvedName = (
      guestDetails?.guestName ||
      (typeof user?.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name
        : "") ||
      (typeof user?.user_metadata?.name === "string"
        ? user.user_metadata.name
        : "") ||
      (resolvedEmail ? resolvedEmail.split("@")[0] : "")
    ).trim();
    const resolvedPhone = (guestDetails?.guestPhone || "").trim();
    const adults = guestDetails?.adults ?? 2;
    const children = guestDetails?.children ?? 0;
    const estimatedArrivalTime = (guestDetails?.estimatedArrivalTime || "").trim();
    const specialRequests = (guestDetails?.specialRequests || "").trim();

    if (!user && !guestDetails) {
      return NextResponse.json(
        {
          error:
            "Please enter your name, email address, and phone number to complete your reservation.",
        },
        { status: 400 }
      );
    }

    if (!resolvedEmail) {
      return NextResponse.json(
        { error: "A valid email address is required for your confirmation receipt." },
        { status: 400 }
      );
    }

    const clientIp = getClientIp(request);
    const rateKey = user
      ? `sq-charge:user:${user.id}`
      : `sq-charge:guest:${clientIp}:${resolvedEmail}`;
    const rl = checkRateLimit({
      key: rateKey,
      maxRequests: 8,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Too many payment attempts. Please wait ${rl.retryAfterSeconds}s and try again.`,
        },
        { status: 429 }
      );
    }

    // 2. Validate dates & load active Square runtime config from GUI settings + Vault
    const dateCheck = parseAndValidateStayDates(checkIn, checkOut);
    if (!dateCheck.ok) {
      return NextResponse.json({ error: dateCheck.error }, { status: 400 });
    }

    const { client: squareClient, config } = await getActiveSquareContext();
    if (!config.settings.enable_web_payments_sdk) {
      return NextResponse.json(
        { error: "Embedded card payments are currently disabled." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    // Check idempotent retry first (scoped strictly to requesting user/email)
    const { data: existingPayment } = await admin
      .from("booking_payments")
      .select("id, booking_id, status, receipt_url")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (existingPayment) {
      const { data: existingBooking } = await admin
        .from("bookings")
        .select("id, user_id, confirmation_code, guest_email")
        .eq("id", existingPayment.booking_id)
        .maybeSingle();

      const decision = resolveChargeIdempotency({
        existingPayment,
        existingBooking,
        requesterUserId: user?.id ?? null,
        requesterEmail: resolvedEmail,
      });

      if (decision.kind === "reject-foreign") {
        return NextResponse.json(
          { error: "This payment reference belongs to another session. Please refresh and try again." },
          { status: 409 }
        );
      }

      if (decision.kind === "replay-completed") {
        return NextResponse.json({
          success: true,
          bookingId: decision.bookingId,
          confirmationCode: decision.confirmationCode,
          guestToken: signGuestBookingToken({
            bookingId: decision.bookingId,
            guestEmail: decision.emailForToken,
          }),
          receiptUrl: decision.receiptUrl,
        });
      }

      if (decision.kind === "reject-pending") {
        return NextResponse.json(
          {
            error:
              "This payment is still processing. Please wait a few seconds before retrying.",
          },
          { status: 409 }
        );
      }
    }

    // 3. Expire stale holds, cap active pending holds, & fetch room rate from DB
    await expireStaleBookingHolds();

    const holdQuery = admin
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending_payment");

    const { count: activeHoldCount } = user
      ? await holdQuery.eq("user_id", user.id)
      : await holdQuery.eq("guest_email", resolvedEmail);

    if ((activeHoldCount ?? 0) >= 2) {
      return NextResponse.json(
        {
          error:
            "You already have pending payment holds in progress. Complete or wait for them to expire before starting another.",
        },
        { status: 429 }
      );
    }

    const { data: room, error: roomError } = await admin
      .from("rooms")
      .select("*")
      .eq("id", roomId)
      .single();

    if (roomError || !room) {
      return NextResponse.json({ error: "Suite not found." }, { status: 404 });
    }

    const stayCheck = validateSuiteStayEligibility({
      status: room.status ? String(room.status) : "active",
      minNights: Number(room.min_nights ?? 1),
      maxNights: Number(room.max_nights ?? 60),
      nights: dateCheck.nights,
    });
    if (!stayCheck.ok) {
      return NextResponse.json({ error: stayCheck.error }, { status: 400 });
    }

    const occupancyCheck = validateSuiteOccupancy({
      adults,
      children,
      maxAdults: Number(room.max_adults ?? room.capacity ?? 2),
      maxChildren: Number(room.max_children ?? 0),
      capacity: Number(room.capacity ?? 2),
    });
    if (!occupancyCheck.ok) {
      return NextResponse.json({ error: occupancyCheck.error }, { status: 400 });
    }

    const availability = await checkSuiteAvailability({
      roomId: room.id,
      checkIn,
      checkOut,
      skipExpireHolds: true,
    });
    if (!availability.available) {
      return NextResponse.json(
        {
          error:
            availability.conflictMessage ||
            "This suite is unavailable for your selected dates.",
        },
        { status: 409 }
      );
    }

    const [revenueConfig, promoRecord] = await Promise.all([
      loadActiveRevenueConfig(),
      promoCode ? lookupPromoCode(promoCode) : Promise.resolve(null),
    ]);

    const { pricing, dynamic } = calculateDynamicStayPricing({
      baseNightlyDollars: Number(room.price_per_night),
      roomId: String(room.id),
      checkIn,
      nights: dateCheck.nights,
      paymentPlan,
      ratePlan,
      settings: config.settings,
      rateRules: revenueConfig.rateRules,
      inputPromoCode: promoCode,
      promoRecord,
      selectedAddonIds: addonIds,
      addonCatalog: revenueConfig.stayAddons,
    });

    if (promoCode && dynamic.promoError) {
      return NextResponse.json({ error: dynamic.promoError }, { status: 400 });
    }

    // Optional Gift Voucher evaluation (supports both partial split-tender and $0 Square bypass)
    let voucherRecord = null as Awaited<
      ReturnType<typeof lookupGiftVoucherByCode>
    >;
    let voucherAppliedCents = 0;
    let cardChargeCents = pricing.chargeNowCents;

    if (voucherCode) {
      voucherRecord = await lookupGiftVoucherByCode(voucherCode);
      const evalResult = evaluateGiftVoucherApplication({
        voucher: voucherRecord,
        chargeNowCents: pricing.chargeNowCents,
        currency: pricing.currency,
      });
      if (!evalResult.valid) {
        return NextResponse.json(
          { error: evalResult.error || "Invalid gift voucher." },
          { status: 400 }
        );
      }
      voucherAppliedCents = evalResult.appliedCents;
      cardChargeCents = evalResult.remainingCardChargeCents;
    }

    if (cardChargeCents > 0 && !sourceId) {
      return NextResponse.json(
        { error: "Payment card token is required to cover the remaining balance." },
        { status: 400 }
      );
    }

    const holdExpiresAt = new Date(
      Date.now() + config.settings.hold_ttl_minutes * 60 * 1000
    ).toISOString();

    let resolvedSourceId = DIRECT_WEB_SOURCE_ID;
    if (bookingSourceCode) {
      const { data: srcRow } = await admin
        .from("booking_sources")
        .select("id")
        .eq("code", bookingSourceCode)
        .maybeSingle();
      if (srcRow?.id) resolvedSourceId = String(srcRow.id);
    }

    const confirmationCode = generateConfirmationCode();

    // 4. Insert booking hold (Postgres btree_gist constraint prevents double-booking)
    const { data: booking, error: bookingError } = await admin
      .from("bookings")
      .insert({
        room_id: room.id,
        user_id: user?.id ?? null,
        confirmation_code: confirmationCode,
        guest_name: resolvedName,
        guest_email: resolvedEmail,
        guest_phone: resolvedPhone,
        guest_count_adults: adults,
        guest_count_children: children,
        estimated_arrival_time: estimatedArrivalTime,
        special_requests: specialRequests,
        check_in: checkIn,
        check_out: checkOut,
        total_price: Number((pricing.totalCents / 100).toFixed(2)),
        status: "pending_payment",
        currency: pricing.currency,
        nights: pricing.nights,
        nightly_rate_cents: pricing.nightlyRateCents,
        subtotal_cents: pricing.subtotalCents,
        tax_cents: pricing.taxCents,
        fee_cents: pricing.feeCents,
        amount_total_cents: pricing.totalCents,
        deposit_required_cents: pricing.depositCents,
        amount_paid_cents: 0,
        amount_refunded_cents: 0,
        pricing_breakdown: pricing.stayLineItems,
        rate_plan: dynamic.ratePlan ?? "flexible",
        rate_plan_label: dynamic.ratePlanLabel ?? "Best Flexible Rate",
        promo_code: dynamic.promoCode,
        discount_cents: dynamic.discountCents,
        addons_cents: dynamic.addonsCents,
        selected_addons: dynamic.selectedAddons,
        payment_plan: pricing.paymentPlan,
        payment_status: "pending",
        booking_source_id: resolvedSourceId,
        expires_at: holdExpiresAt,
      })
      .select("*")
      .single();

    if (bookingError || !booking) {
      if (bookingError?.code === "23P01") {
        return NextResponse.json(
          {
            error:
              "This suite was just booked for overlapping dates. Please choose different dates.",
          },
          { status: 409 }
        );
      }
      console.error("Square charge booking hold error:", bookingError?.message);
      return NextResponse.json(
        { error: "Could not create reservation hold. Please try again." },
        { status: 500 }
      );
    }

    createdBookingId = booking.id;

    const paymentKind = pricing.paymentPlan === "full" ? "full" : "deposit";

    // 4b. Atomically redeem gift voucher (if applied) into the unified booking_payments ledger
    if (voucherRecord && voucherAppliedCents > 0) {
      const redeemRes = await redeemGiftVoucherAtomically({
        voucherId: voucherRecord.id,
        bookingId: booking.id,
        amountCents: voucherAppliedCents,
        note: `Applied to reservation ${confirmationCode}`,
      });
      if (!redeemRes.ok) {
        throw new Error(
          "This gift voucher no longer has sufficient balance. Please refresh and try again."
        );
      }
      redeemedVoucherCents = voucherAppliedCents;

      const voucherLedgerKey =
        cardChargeCents === 0 ? idempotencyKey : crypto.randomUUID();
      await admin.from("booking_payments").insert({
        booking_id: booking.id,
        kind: paymentKind,
        method: "gift_voucher",
        status: "completed",
        currency: pricing.currency,
        amount_cents: voucherAppliedCents,
        idempotency_key: voucherLedgerKey,
        card_brand: "GIFT_VOUCHER",
        card_last_4: voucherRecord.code.slice(-4),
        paid_at: new Date().toISOString(),
      });
    }

    // 4c. $0 Square Bypass when gift voucher covers 100% of due-today amount
    if (cardChargeCents === 0 && redeemedVoucherCents > 0) {
      const updatedBooking = await recomputeBookingRollup(booking.id);
      const guestToken = signGuestBookingToken({
        bookingId: booking.id,
        guestEmail: resolvedEmail,
      });

      revalidatePath("/profile");
      revalidatePath("/admin/dashboard");
      revalidatePath("/admin/bookings");
      revalidatePath("/admin/pricing");

      return NextResponse.json({
        success: true,
        bookingId: booking.id,
        confirmationCode,
        guestToken,
        status: updatedBooking?.status ?? "confirmed",
        paymentStatus:
          updatedBooking?.payment_status ??
          (paymentKind === "full" ? "paid" : "deposit_paid"),
        amountPaidCents: redeemedVoucherCents,
        voucherAppliedCents: redeemedVoucherCents,
        remainingBalanceCents: Math.max(
          0,
          pricing.totalCents - redeemedVoucherCents
        ),
        currency: pricing.currency,
        receiptUrl: null,
        cardBrand: "GIFT_VOUCHER",
        cardLast4: voucherRecord?.code.slice(-4) ?? null,
      });
    }

    // 5. Insert pending Square booking_payments ledger row for remaining card balance
    const { data: paymentRow, error: paymentRowError } = await admin
      .from("booking_payments")
      .insert({
        booking_id: booking.id,
        kind: paymentKind,
        method: "square_web",
        status: "pending",
        currency: pricing.currency,
        amount_cents: cardChargeCents,
        idempotency_key: idempotencyKey,
      })
      .select("*")
      .single();

    if (paymentRowError || !paymentRow) {
      throw new Error(
        paymentRowError?.message || "Could not initialize payment ledger."
      );
    }

    createdPaymentRowId = paymentRow.id;

    // 6. Create itemized Square Order (for full card charge) or net remaining balance order (split-tender with gift voucher)
    let squareOrderId: string | undefined;
    if (voucherAppliedCents === 0) {
      const orderInput = buildSquareOrderInput({
        locationId: config.locationId,
        referenceId: booking.id,
        currency: pricing.currency,
        roomName: room.name,
        checkIn,
        checkOut,
        lineItems: pricing.chargeNowLineItems,
        note:
          paymentKind === "deposit"
            ? `1-Night Deposit (${confirmationCode} · ${checkIn} to ${checkOut})`
            : `Full Stay Payment (${confirmationCode} · ${checkIn} to ${checkOut})`,
      });

      const orderRes = await squareClient.orders.create({
        idempotencyKey: crypto.randomUUID(),
        order: orderInput,
      });

      squareOrderId = orderRes.order?.id;
      if (!squareOrderId) {
        throw new Error("Square did not return an order ID.");
      }

      await admin
        .from("booking_payments")
        .update({ square_order_id: squareOrderId })
        .eq("id", paymentRow.id);
    }

    // 7. Capture payment via Square Payments API v46+
    const paymentRes = await squareClient.payments.create({
      sourceId: sourceId!,
      idempotencyKey,
      orderId: squareOrderId,
      locationId: config.locationId,
      referenceId: booking.id,
      amountMoney: {
        amount: BigInt(cardChargeCents),
        currency: pricing.currency.toUpperCase() as Square.Currency,
      },
      buyerEmailAddress: resolvedEmail,
      verificationToken: verificationToken || undefined,
      note: `${confirmationCode} — ${room.name} (${checkIn} to ${checkOut}) — ${
        voucherAppliedCents > 0
          ? `Card Balance after Voucher ${voucherRecord?.code ?? ""}`
          : paymentKind === "deposit"
            ? "1-Night Deposit"
            : "Full Stay"
      }`.slice(0, 490),
      autocomplete: true,
    });

    const sqPayment = paymentRes.payment;
    if (!sqPayment?.id || sqPayment.status !== "COMPLETED") {
      throw new Error(
        `Payment was not completed (status: ${sqPayment?.status ?? "UNKNOWN"}).`
      );
    }

    const cardPaidCents =
      bigIntToNumber(sqPayment.amountMoney?.amount) || cardChargeCents;
    const totalPaidNowCents = cardPaidCents + redeemedVoucherCents;

    // 8. Finalize ledger row & booking rollup
    await admin
      .from("booking_payments")
      .update({
        status: "completed",
        amount_cents: cardPaidCents,
        square_payment_id: sqPayment.id,
        square_order_id: sqPayment.orderId ?? squareOrderId ?? null,
        receipt_url: sqPayment.receiptUrl ?? null,
        card_brand: sqPayment.cardDetails?.card?.cardBrand ?? null,
        card_last_4: sqPayment.cardDetails?.card?.last4 ?? null,
        paid_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", paymentRow.id);

    const updatedBooking = await recomputeBookingRollup(booking.id);
    const guestToken = signGuestBookingToken({
      bookingId: booking.id,
      guestEmail: resolvedEmail,
    });

    revalidatePath("/profile");
    revalidatePath("/admin/dashboard");
    revalidatePath("/admin/bookings");
    if (redeemedVoucherCents > 0) {
      revalidatePath("/admin/pricing");
    }

    return NextResponse.json({
      success: true,
      bookingId: booking.id,
      confirmationCode,
      guestToken,
      status: updatedBooking?.status ?? "confirmed",
      paymentStatus:
        updatedBooking?.payment_status ??
        (paymentKind === "full" ? "paid" : "deposit_paid"),
      amountPaidCents: totalPaidNowCents,
      voucherAppliedCents: redeemedVoucherCents,
      remainingBalanceCents: Math.max(0, pricing.totalCents - totalPaidNowCents),
      currency: pricing.currency,
      receiptUrl: sqPayment.receiptUrl ?? null,
      cardBrand: sqPayment.cardDetails?.card?.cardBrand ?? null,
      cardLast4: sqPayment.cardDetails?.card?.last4 ?? null,
    });
  } catch (err) {
    // Release the room hold and restore any redeemed gift voucher immediately on payment decline/failure
    if (createdPaymentRowId || createdBookingId) {
      const admin = createAdminClient();
      if (createdBookingId && redeemedVoucherCents > 0) {
        try {
          await restoreGiftVouchersForBooking({
            bookingId: createdBookingId,
            targetRestoreCents: redeemedVoucherCents,
            note: "Automatic rollback after card payment decline",
          });
          await admin
            .from("booking_payments")
            .update({
              status: "canceled",
              updated_at: new Date().toISOString(),
            })
            .eq("booking_id", createdBookingId)
            .eq("method", "gift_voucher");
        } catch (restoreErr) {
          console.error("Failed to restore gift voucher on payment decline:", restoreErr);
        }
      }
      if (createdPaymentRowId) {
        await admin
          .from("booking_payments")
          .update({
            status: "failed",
            updated_at: new Date().toISOString(),
          })
          .eq("id", createdPaymentRowId);
      }
      if (createdBookingId) {
        await admin
          .from("bookings")
          .update({
            status: "failed",
            payment_status: "failed",
            expires_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", createdBookingId);
      }
    }

    const formatted = formatSquareError(err);
    console.error("Square charge error:", formatted, err);
    return NextResponse.json(
      { error: formatted.message, code: formatted.code },
      { status: formatted.statusCode }
    );
  }
}
