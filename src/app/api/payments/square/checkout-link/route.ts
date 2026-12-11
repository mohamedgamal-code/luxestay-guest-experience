import { NextResponse, type NextRequest } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  buildSquareOrderInput,
  formatSquareError,
  getActiveSquareContext,
} from "@/lib/square";
import { checkRateLimit, getTrustedOrigin } from "@/lib/security";
import { signGuestBookingToken } from "@/lib/guestToken";
import { parseAndValidateStayDates } from "@/lib/services/pricing";
import { expireStaleBookingHolds } from "@/lib/services/bookingLedger";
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
import { DIRECT_WEB_SOURCE_ID } from "@/lib/types/pms";

export const runtime = "nodejs";

const CheckoutLinkSchema = z.object({
  roomId: z.string().min(1),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentPlan: z.enum(["deposit", "full"]).default("deposit"),
  ratePlan: z
    .enum(["flexible", "non_refundable", "breakfast_included"])
    .default("flexible"),
  bookingSourceCode: z.string().trim().max(40).optional(),
  promoCode: z.string().trim().max(40).optional(),
  addonIds: z.array(z.string().min(1)).max(20).optional().default([]),
  guestDetails: GuestDetailsSchema.optional(),
});

function getClientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function POST(request: NextRequest) {
  let createdBookingId: string | null = null;
  let createdPaymentRowId: string | null = null;

  try {
    const body = await request.json();
    const parsed = CheckoutLinkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Invalid checkout request.",
        },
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
      addonIds,
      guestDetails,
    } = parsed.data;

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
            "Please enter your name, email address, and phone number to proceed to Square Checkout.",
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
      ? `sq-checkout-link:user:${user.id}`
      : `sq-checkout-link:guest:${clientIp}:${resolvedEmail}`;
    const rl = checkRateLimit({
      key: rateKey,
      maxRequests: 8,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Too many checkout attempts. Please wait ${rl.retryAfterSeconds}s and try again.`,
        },
        { status: 429 }
      );
    }

    const dateCheck = parseAndValidateStayDates(checkIn, checkOut);
    if (!dateCheck.ok) {
      return NextResponse.json({ error: dateCheck.error }, { status: 400 });
    }

    const { client: squareClient, config } = await getActiveSquareContext();
    if (!config.settings.enable_hosted_checkout) {
      return NextResponse.json(
        { error: "Square Hosted Checkout links are currently disabled." },
        { status: 400 }
      );
    }

    await expireStaleBookingHolds();
    const admin = createAdminClient();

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
            "You already have 2 pending checkout holds. Complete or wait for them to expire before creating another.",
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
      console.error("Square checkout-link booking hold error:", bookingError?.message);
      return NextResponse.json(
        { error: "Could not reserve room hold. Please try again." },
        { status: 500 }
      );
    }

    createdBookingId = booking.id;

    const idempotencyKey = crypto.randomUUID();
    const paymentKind = pricing.paymentPlan === "full" ? "full" : "deposit";

    const { data: paymentRow, error: paymentRowError } = await admin
      .from("booking_payments")
      .insert({
        booking_id: booking.id,
        kind: paymentKind,
        method: "square_checkout_link",
        status: "pending",
        currency: pricing.currency,
        amount_cents: pricing.chargeNowCents,
        idempotency_key: idempotencyKey,
      })
      .select("*")
      .single();

    if (paymentRowError || !paymentRow) {
      throw new Error(
        paymentRowError?.message || "Failed to create pending payment row."
      );
    }

    createdPaymentRowId = paymentRow.id;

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

    const guestToken = signGuestBookingToken({
      bookingId: booking.id,
      guestEmail: resolvedEmail,
    });
    const origin = getTrustedOrigin(request, config.webhookUrl);
    const redirectUrl = `${origin}/checkout/confirmation?bookingId=${booking.id}&token=${encodeURIComponent(guestToken)}`;

    const linkRes = await squareClient.checkout.paymentLinks.create({
      idempotencyKey,
      description: `${confirmationCode} — ${room.name} (${checkIn} to ${checkOut})`,
      order: orderInput,
      checkoutOptions: {
        redirectUrl,
        askForShippingAddress: false,
        acceptedPaymentMethods: {
          applePay: config.settings.enable_apple_pay,
          googlePay: config.settings.enable_google_pay,
        },
      },
      prePopulatedData: {
        buyerEmail: resolvedEmail,
      },
    });

    const paymentLink = linkRes.paymentLink;
    if (!paymentLink?.url || !paymentLink?.id) {
      throw new Error("Square did not return a hosted checkout URL.");
    }

    await admin
      .from("booking_payments")
      .update({
        square_payment_link_id: paymentLink.id,
        square_payment_link_url: paymentLink.url,
        square_order_id: paymentLink.orderId ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", paymentRow.id);

    return NextResponse.json({
      success: true,
      url: paymentLink.url,
      bookingId: booking.id,
      confirmationCode,
      guestToken,
    });
  } catch (err) {
    if (createdPaymentRowId || createdBookingId) {
      const admin = createAdminClient();
      if (createdPaymentRowId) {
        await admin
          .from("booking_payments")
          .update({ status: "failed", updated_at: new Date().toISOString() })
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
    console.error("Square checkout-link error:", formatted, err);
    return NextResponse.json(
      { error: formatted.message, code: formatted.code },
      { status: formatted.statusCode }
    );
  }
}
