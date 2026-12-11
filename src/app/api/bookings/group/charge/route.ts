import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Square } from "square";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { isLocalDevMode } from "@/lib/localDevMode";
import {
  bigIntToNumber,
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
} from "@/lib/services/guestBookingUtils";
import {
  loadActiveRevenueConfig,
  lookupPromoCode,
} from "@/lib/services/revenueService";
import { calculateDynamicStayPricing } from "@/lib/services/revenueUtils";
import {
  allocateGroupPaymentCents,
  generateGroupCode,
  MAX_GROUP_SUITES,
  validateGroupRoomIds,
} from "@/lib/services/groupBookingUtils";
import { DIRECT_WEB_SOURCE_ID } from "@/lib/types/pms";

export const runtime = "nodejs";

const GroupChargeSchema = z.object({
  roomIds: z.array(z.string().min(1)).min(2).max(MAX_GROUP_SUITES),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentPlan: z.enum(["deposit", "full"]).default("deposit"),
  ratePlan: z
    .enum(["flexible", "non_refundable", "breakfast_included"])
    .default("flexible"),
  promoCode: z.string().trim().max(40).optional(),
  guestDetails: GuestDetailsSchema,
  sourceId: z.string().min(1),
  verificationToken: z.string().optional(),
  idempotencyKey: z.string().uuid(),
});

function getClientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function POST(request: NextRequest) {
  let createdGroupId: string | null = null;
  let createdBookingIds: string[] = [];

  try {
    const body = await request.json();
    const parsed = GroupChargeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Please complete all required group reservation fields.",
        },
        { status: 400 }
      );
    }

    const {
      roomIds: rawRoomIds,
      checkIn,
      checkOut,
      paymentPlan,
      ratePlan,
      promoCode,
      guestDetails,
      sourceId,
      verificationToken,
      idempotencyKey,
    } = parsed.data;

    const validatedIds = validateGroupRoomIds(rawRoomIds, {
      minSuites: 2,
      maxSuites: MAX_GROUP_SUITES,
    });
    if (!validatedIds.ok) {
      return NextResponse.json({ error: validatedIds.error }, { status: 400 });
    }

    const resolvedEmail = normalizeGuestEmail(guestDetails.guestEmail);
    const resolvedName = guestDetails.guestName.trim();
    const resolvedPhone = guestDetails.guestPhone.trim();

    const clientIp = getClientIp(request);
    const rl = checkRateLimit({
      key: `sq-group-charge:${clientIp}:${resolvedEmail}`,
      maxRequests: 6,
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

    let userId: string | null = null;
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      if (data?.user?.id) userId = data.user.id;
    } catch {
      userId = null;
    }

    const dateCheck = parseAndValidateStayDates(checkIn, checkOut);
    if (!dateCheck.ok) {
      return NextResponse.json({ error: dateCheck.error }, { status: 400 });
    }

    await expireStaleBookingHolds();
    const admin = createAdminClient();

    const [roomsRes, revenueConfig, promoRecord] = await Promise.all([
      admin.from("rooms").select("*").in("id", validatedIds.roomIds),
      loadActiveRevenueConfig(),
      promoCode ? lookupPromoCode(promoCode) : Promise.resolve(null),
    ]);

    const roomMap = new Map<string, Record<string, unknown>>(
      ((roomsRes.data ?? []) as Array<Record<string, unknown>>).map((r) => [
        String(r.id),
        r,
      ])
    );

    const { client: squareClient, config } = await getActiveSquareContext();
    const holdExpiresAt = new Date(
      Date.now() + config.settings.hold_ttl_minutes * 60 * 1000
    ).toISOString();

    // Validate eligibility, live availability, and pricing for every suite
    const preparedSuites: Array<{
      room: Record<string, unknown>;
      confirmationCode: string;
      pricing: ReturnType<typeof calculateDynamicStayPricing>["pricing"];
      dynamic: ReturnType<typeof calculateDynamicStayPricing>["dynamic"];
    }> = [];

    for (const roomId of validatedIds.roomIds) {
      const room = roomMap.get(roomId);
      if (!room) {
        return NextResponse.json(
          { error: "One of the selected suites could not be found." },
          { status: 404 }
        );
      }

      const stayCheck = validateSuiteStayEligibility({
        status: room.status ? String(room.status) : "active",
        minNights: Number(room.min_nights ?? 1),
        maxNights: Number(room.max_nights ?? 60),
        nights: dateCheck.nights,
      });
      if (!stayCheck.ok) {
        return NextResponse.json(
          { error: `${String(room.name)}: ${stayCheck.error}` },
          { status: 400 }
        );
      }

      const availability = await checkSuiteAvailability({
        roomId,
        checkIn,
        checkOut,
        skipExpireHolds: true,
      });
      if (!availability.available) {
        return NextResponse.json(
          {
            error: `${String(room.name)} is unavailable for ${checkIn} to ${checkOut}.`,
          },
          { status: 409 }
        );
      }

      const { pricing, dynamic } = calculateDynamicStayPricing({
        baseNightlyDollars: Number(room.price_per_night),
        roomId,
        checkIn,
        nights: dateCheck.nights,
        paymentPlan,
        ratePlan,
        settings: config.settings,
        rateRules: revenueConfig.rateRules,
        inputPromoCode: promoCode,
        promoRecord,
      });

      if (promoCode && dynamic.promoError) {
        return NextResponse.json({ error: dynamic.promoError }, { status: 400 });
      }

      preparedSuites.push({
        room,
        confirmationCode: generateConfirmationCode(),
        pricing,
        dynamic,
      });
    }

    const currency = (config.settings.currency || "CAD").toUpperCase();
    const groupTotalCents = preparedSuites.reduce(
      (sum, s) => sum + s.pricing.totalCents,
      0
    );
    const groupChargeNowCents = preparedSuites.reduce(
      (sum, s) => sum + s.pricing.chargeNowCents,
      0
    );
    const groupCode = generateGroupCode();

    const groupPayload = {
      group_code: groupCode,
      primary_guest_name: resolvedName,
      primary_guest_email: resolvedEmail,
      primary_guest_phone: resolvedPhone,
      check_in: checkIn,
      check_out: checkOut,
      nights: dateCheck.nights,
      currency,
      total_cents: groupTotalCents,
    };

    const bookingsPayload = preparedSuites.map((item) => ({
      room_id: String(item.room.id),
      user_id: userId,
      confirmation_code: item.confirmationCode,
      guest_name: resolvedName,
      guest_email: resolvedEmail,
      guest_phone: resolvedPhone,
      guest_count_adults: guestDetails.adults ?? 2,
      guest_count_children: guestDetails.children ?? 0,
      estimated_arrival_time: (guestDetails.estimatedArrivalTime || "").trim(),
      special_requests: (guestDetails.specialRequests || "").trim(),
      check_in: checkIn,
      check_out: checkOut,
      total_price: Number((item.pricing.totalCents / 100).toFixed(2)),
      currency,
      nights: item.pricing.nights,
      nightly_rate_cents: item.pricing.nightlyRateCents,
      subtotal_cents: item.pricing.subtotalCents,
      tax_cents: item.pricing.taxCents,
      fee_cents: item.pricing.feeCents,
      amount_total_cents: item.pricing.totalCents,
      deposit_required_cents: item.pricing.depositCents,
      pricing_breakdown: item.pricing.stayLineItems,
      rate_plan: item.dynamic.ratePlan ?? "flexible",
      rate_plan_label: item.dynamic.ratePlanLabel ?? "Best Flexible Rate",
      promo_code: item.dynamic.promoCode,
      discount_cents: item.dynamic.discountCents,
      addons_cents: item.dynamic.addonsCents,
      selected_addons: item.dynamic.selectedAddons,
      payment_plan: item.pricing.paymentPlan,
      booking_source_id: DIRECT_WEB_SOURCE_ID,
      expires_at: holdExpiresAt,
    }));

    // 1. Atomically acquire all suite holds inside one Postgres transaction
    if (!isLocalDevMode()) {
      const { data: rpcData, error: rpcErr } = await admin.rpc(
        "create_group_booking_holds",
        {
          p_group: groupPayload,
          p_bookings: bookingsPayload,
        }
      );

      if (rpcErr) {
        if (rpcErr.code === "23P01") {
          return NextResponse.json(
            {
              error:
                "One of the selected suites was just booked for overlapping dates. No charge was made.",
            },
            { status: 409 }
          );
        }
        console.error("create_group_booking_holds RPC error:", rpcErr.message);
        return NextResponse.json(
          { error: "Could not reserve group suite holds. Please try again." },
          { status: 500 }
        );
      }

      const resultObj = rpcData as {
        group_id?: string;
        booking_ids?: string[];
      } | null;
      if (
        !resultObj?.group_id ||
        !Array.isArray(resultObj.booking_ids) ||
        resultObj.booking_ids.length !== preparedSuites.length
      ) {
        throw new Error("Group hold RPC returned an invalid response.");
      }
      createdGroupId = String(resultObj.group_id);
      createdBookingIds = resultObj.booking_ids.map(String);
    } else {
      // Local Dev Mode fallback
      const nowIso = new Date().toISOString();
      const { data: grpRow, error: grpErr } = await admin
        .from("booking_groups")
        .insert({
          ...groupPayload,
          status: "pending_payment",
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select("*")
        .single();
      if (grpErr || !grpRow) {
        throw new Error(grpErr?.message || "Failed to create local booking group.");
      }
      createdGroupId = String(grpRow.id);

      for (const bPayload of bookingsPayload) {
        const { data: bRow, error: bErr } = await admin
          .from("bookings")
          .insert({
            ...bPayload,
            booking_group_id: createdGroupId,
            status: "pending_payment",
            payment_status: "pending",
            amount_paid_cents: 0,
            amount_refunded_cents: 0,
          })
          .select("id")
          .single();
        if (bErr || !bRow) {
          throw new Error(bErr?.message || "Failed to reserve suite hold.");
        }
        createdBookingIds.push(String(bRow.id));
      }
    }

    // 2. Process a single Square payment for the combined group charge
    let squarePaymentId: string | null = null;
    let squareOrderId: string | null = null;
    let receiptUrl: string | null = null;
    let cardBrand = "CARD";
    let cardLast4 = "0000";
    let paidCentsActual = groupChargeNowCents;

    if (isLocalDevMode() && sourceId.startsWith("local-dev-")) {
      squarePaymentId = `local_sq_grp_${idempotencyKey.slice(0, 12)}`;
      cardBrand = "VISA";
      cardLast4 = "1111";
    } else {
      const suiteNames = preparedSuites
        .map((s) => String(s.room.name))
        .join(" + ");
      const paymentRes = await squareClient.payments.create({
        idempotencyKey,
        sourceId,
        locationId: config.locationId,
        autocomplete: true,
        referenceId: createdGroupId,
        amountMoney: {
          amount: BigInt(groupChargeNowCents),
          currency: currency as Square.Currency,
        },
        verificationToken: verificationToken || undefined,
        buyerEmailAddress: resolvedEmail,
        note: `Group Stay ${groupCode} (${suiteNames} · ${checkIn} to ${checkOut})`.slice(
          0,
          490
        ),
      });

      const sqPayment = paymentRes.payment;
      if (!sqPayment || sqPayment.status !== "COMPLETED") {
        throw new Error("Square did not complete the group stay payment.");
      }

      squarePaymentId = sqPayment.id ?? null;
      squareOrderId = sqPayment.orderId ?? null;
      receiptUrl = sqPayment.receiptUrl ?? null;
      cardBrand = sqPayment.cardDetails?.card?.cardBrand ?? "CARD";
      cardLast4 = sqPayment.cardDetails?.card?.last4 ?? "";
      paidCentsActual =
        bigIntToNumber(sqPayment.amountMoney?.amount) || groupChargeNowCents;
    }

    // 3. Allocate payment penny-for-penny across each suite's booking_payments ledger
    const allocations = allocateGroupPaymentCents(
      preparedSuites.map((s, idx) => ({
        id: createdBookingIds[idx],
        dueCents: s.pricing.chargeNowCents,
      })),
      paidCentsActual
    );

    const paymentKind = paymentPlan === "full" ? "full" : "deposit";
    const paidNowIso = new Date().toISOString();

    await Promise.all(
      allocations.map(async (alloc, idx) => {
        await admin.from("booking_payments").insert({
          booking_id: alloc.id,
          kind: paymentKind,
          method: "square_web",
          status: "completed",
          currency,
          amount_cents: alloc.allocatedCents,
          idempotency_key: `${idempotencyKey}:${idx}`,
          square_payment_id: squarePaymentId,
          square_order_id: squareOrderId,
          square_receipt_url: receiptUrl,
          card_brand: cardBrand,
          card_last_4: cardLast4,
          paid_at: paidNowIso,
        });
        await recomputeBookingRollup(alloc.id);
      })
    );

    await admin
      .from("booking_groups")
      .update({
        status: "confirmed",
        square_payment_id: squarePaymentId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", createdGroupId);

    revalidatePath("/admin/bookings");
    revalidatePath("/admin/calendar");
    revalidatePath("/admin/housekeeping");
    revalidatePath("/profile");

    const responseBookings = preparedSuites.map((s, idx) => {
      const bookingId = createdBookingIds[idx];
      const alloc = allocations[idx];
      const guestToken = signGuestBookingToken({
        bookingId,
        guestEmail: resolvedEmail,
      });
      return {
        id: bookingId,
        roomId: String(s.room.id),
        roomName: String(s.room.name),
        confirmationCode: s.confirmationCode,
        guestToken,
        amountTotalCents: s.pricing.totalCents,
        amountPaidCents: alloc.allocatedCents,
      };
    });

    return NextResponse.json({
      success: true,
      groupId: createdGroupId,
      groupCode,
      checkIn,
      checkOut,
      nights: dateCheck.nights,
      currency,
      groupTotalCents,
      groupPaidCents: paidCentsActual,
      receiptUrl,
      bookings: responseBookings,
    });
  } catch (err) {
    // Roll back any pending holds if Square charge failed
    if (createdGroupId || createdBookingIds.length > 0) {
      const admin = createAdminClient();
      const nowIso = new Date().toISOString();
      if (createdBookingIds.length > 0) {
        await admin
          .from("bookings")
          .update({
            status: "failed",
            payment_status: "failed",
            expires_at: null,
            updated_at: nowIso,
          })
          .in("id", createdBookingIds);
      }
      if (createdGroupId) {
        await admin
          .from("booking_groups")
          .update({ status: "failed", updated_at: nowIso })
          .eq("id", createdGroupId);
      }
    }

    const formatted = formatSquareError(err);
    console.error("Group charge API error:", formatted, err);
    return NextResponse.json(
      { error: formatted.message, code: formatted.code },
      { status: formatted.statusCode }
    );
  }
}
