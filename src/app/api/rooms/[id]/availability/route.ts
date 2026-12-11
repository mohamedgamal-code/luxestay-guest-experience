import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  extractActiveSquarePublicConfig,
  getPublicHotelSettings,
} from "@/lib/services/settingsService";
import {
  calculateInclusiveStayPricing,
  parseAndValidateStayDates,
} from "@/lib/services/pricing";
import { getSuiteBlockedRanges } from "@/lib/services/availabilityService";
import {
  findAvailabilityConflict,
  formatConflictMessage,
} from "@/lib/services/availabilityUtils";
import { validateSuiteStayEligibility } from "@/lib/services/roomUtils";
import {
  loadActiveRevenueConfig,
  lookupPromoCode,
} from "@/lib/services/revenueService";
import { calculateDynamicStayPricing } from "@/lib/services/revenueUtils";
import {
  normalizeRatePlan,
  RATE_PLAN_CATALOG,
  RATE_PLAN_KEYS,
} from "@/lib/services/ratePlanUtils";
import type { PaymentPlan } from "@/lib/types/payments";
import type { DynamicPricingSummary } from "@/lib/types/revenue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: roomId } = await context.params;
    const { searchParams } = new URL(request.url);
    const checkIn = searchParams.get("checkIn") ?? "";
    const checkOut = searchParams.get("checkOut") ?? "";
    const rawPlan = searchParams.get("paymentPlan");
    const paymentPlan: PaymentPlan = rawPlan === "full" ? "full" : "deposit";
    const ratePlan = normalizeRatePlan(searchParams.get("ratePlan"));
    const rawPromoCode = (searchParams.get("promoCode") || "").trim();
    const rawAddons = (searchParams.get("addons") || "").trim();
    const selectedAddonIds = rawAddons
      ? rawAddons
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const admin = createAdminClient();
    const [
      { data: room, error: roomError },
      settings,
      blockedRanges,
      revenueConfig,
      promoRecord,
    ] = await Promise.all([
      admin.from("rooms").select("*").eq("id", roomId).maybeSingle(),
      getPublicHotelSettings(),
      getSuiteBlockedRanges({ roomId }),
      loadActiveRevenueConfig(),
      rawPromoCode ? lookupPromoCode(rawPromoCode) : Promise.resolve(null),
    ]);

    if (roomError || !room) {
      return NextResponse.json({ error: "Suite not found." }, { status: 404 });
    }

    const squareConfig = extractActiveSquarePublicConfig(settings);

    let available = String(room.status ?? "active") === "active";
    let dateError: string | null = available
      ? null
      : "This suite is not currently available for online booking.";
    let pricing = calculateInclusiveStayPricing({
      nightlyRateDollars: Number(room.price_per_night),
      nights: 1,
      paymentPlan: "full",
      settings,
    });
    let dynamicPricing: DynamicPricingSummary = {
      nightlyRates: [],
      appliedRateRules: [],
      accommodationGrossCents: pricing.totalCents,
      ratePlan,
      ratePlanLabel: RATE_PLAN_CATALOG[ratePlan].label,
      ratePlanAdjustmentCents: 0,
      promoCode: null,
      promoLabel: null,
      promoError: null,
      discountCents: 0,
      addonsCents: 0,
      selectedAddons: [],
    };
    let ratePlanQuotes = RATE_PLAN_KEYS.map((key) => ({
      ...RATE_PLAN_CATALOG[key],
      totalCents: pricing.totalCents,
      nightlyRateCents: pricing.nightlyRateCents,
    }));

    if (checkIn && checkOut) {
      const maxSuiteNights = Math.max(1, Number(room.max_nights ?? 60) || 60);
      const dateCheck = parseAndValidateStayDates(
        checkIn,
        checkOut,
        maxSuiteNights
      );
      if (!dateCheck.ok) {
        available = false;
        dateError = dateCheck.error;
      } else {
        const stayCheck = validateSuiteStayEligibility({
          status: room.status ? String(room.status) : "active",
          minNights: Number(room.min_nights ?? 1),
          maxNights: maxSuiteNights,
          nights: dateCheck.nights,
        });
        if (!stayCheck.ok) {
          available = false;
          dateError = stayCheck.error;
        } else {
          const conflict = findAvailabilityConflict(
            checkIn,
            checkOut,
            blockedRanges
          );
          available = conflict === null;
          if (conflict) {
            dateError = formatConflictMessage(conflict);
          }
        }

        const computed = calculateDynamicStayPricing({
          baseNightlyDollars: Number(room.price_per_night),
          roomId: String(room.id),
          checkIn,
          nights: dateCheck.nights,
          paymentPlan,
          ratePlan,
          settings,
          rateRules: revenueConfig.rateRules,
          inputPromoCode: rawPromoCode,
          promoRecord,
          selectedAddonIds,
          addonCatalog: revenueConfig.stayAddons,
        });
        pricing = computed.pricing;
        dynamicPricing = computed.dynamic;

        ratePlanQuotes = RATE_PLAN_KEYS.map((key) => {
          const q = calculateDynamicStayPricing({
            baseNightlyDollars: Number(room.price_per_night),
            roomId: String(room.id),
            checkIn,
            nights: dateCheck.nights,
            paymentPlan,
            ratePlan: key,
            settings,
            rateRules: revenueConfig.rateRules,
            inputPromoCode: rawPromoCode,
            promoRecord,
            selectedAddonIds,
            addonCatalog: revenueConfig.stayAddons,
          });
          return {
            ...RATE_PLAN_CATALOG[key],
            totalCents: q.pricing.totalCents,
            nightlyRateCents: q.pricing.nightlyRateCents,
          };
        });
      }
    }

    return NextResponse.json({
      room: {
        id: room.id,
        name: room.name,
        category: room.category,
        image_url: room.image_url,
        price_per_night: Number(room.price_per_night),
        status: String(room.status ?? "active"),
        min_nights: Number(room.min_nights ?? 1),
        max_nights: Number(room.max_nights ?? 60),
        max_adults: Number(room.max_adults ?? room.capacity ?? 2),
        max_children: Number(room.max_children ?? 0),
        capacity: Number(room.capacity ?? 2),
      },
      available,
      dateError,
      blockedRanges: blockedRanges.map((r) => ({
        checkIn: r.checkIn,
        checkOut: r.checkOut,
        kind: r.kind,
      })),
      pricing,
      dynamicPricing,
      ratePlanQuotes,
      availableAddons: revenueConfig.stayAddons,
      policy: {
        currency: settings.currency,
        timezone: settings.timezone,
        checkinHour: settings.checkin_hour,
        checkoutHour: settings.checkout_hour,
        freeCancellationHours: settings.free_cancellation_hours,
        requireOneNightDeposit: settings.require_one_night_deposit,
        allowFullPaymentAtCheckout: settings.allow_full_payment_at_checkout,
      },
      square: squareConfig,
    });
  } catch (err) {
    console.error("Availability API error:", err);
    return NextResponse.json(
      { error: "Unable to check suite availability right now." },
      { status: 500 }
    );
  }
}
