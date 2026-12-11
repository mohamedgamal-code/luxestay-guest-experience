import type {
  PaymentPlan,
  PricingLineItem,
  PublicHotelSettings,
  RefundEligibility,
  StayPricingBreakdown,
  TaxAndFeeItem,
} from "../types/payments.ts";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates check-in / check-out YYYY-MM-DD dates and returns the number of nights.
 */
export function parseAndValidateStayDates(
  checkIn: string,
  checkOut: string,
  options: number | { maxNights?: number; allowPastCheckIn?: boolean } = 60
): { ok: true; nights: number } | { ok: false; error: string } {
  const maxNights =
    typeof options === "number" ? options : (options.maxNights ?? 60);
  const allowPastCheckIn =
    typeof options === "number" ? false : Boolean(options.allowPastCheckIn);

  if (!ISO_DATE_RE.test(checkIn) || !ISO_DATE_RE.test(checkOut)) {
    return { ok: false, error: "Please select valid check-in and check-out dates." };
  }

  const start = new Date(`${checkIn}T00:00:00Z`);
  const end = new Date(`${checkOut}T00:00:00Z`);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { ok: false, error: "Invalid stay dates provided." };
  }

  if (!allowPastCheckIn) {
    // Compare against today's UTC date minus 1 day grace for western timezones
    const now = new Date();
    const minAllowed = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1)
    );
    if (start < minAllowed) {
      return { ok: false, error: "Check-in date cannot be in the past." };
    }
  }

  const diffMs = end.getTime() - start.getTime();
  const nights = Math.round(diffMs / (1000 * 60 * 60 * 24));

  if (nights <= 0) {
    return { ok: false, error: "Check-out date must be after check-in date." };
  }

  if (nights > maxNights) {
    return {
      ok: false,
      error: `Online reservations are limited to ${maxNights} nights. Contact the concierge for extended stays.`,
    };
  }

  return { ok: true, nights };
}

/**
 * Splits an inclusive integer-cent total into exact base room subtotal + separate tax & fee line items.
 * Guarantees: subtotalCents + sum(tax & fee cents) === totalCents (zero rounding drift).
 */
export function splitInclusiveTotalCents(
  totalCents: number,
  taxAndFeeItems: TaxAndFeeItem[],
  roomLineLabel: string
): {
  subtotalCents: number;
  taxCents: number;
  feeCents: number;
  lineItems: PricingLineItem[];
} {
  const safeTotal = Math.max(0, Math.round(totalCents));
  const activeItems = taxAndFeeItems.filter((item) => item.active && item.rate > 0);
  const combinedRate = activeItems.reduce((sum, item) => sum + item.rate, 0);

  if (combinedRate <= 0 || safeTotal === 0) {
    return {
      subtotalCents: safeTotal,
      taxCents: 0,
      feeCents: 0,
      lineItems: [
        {
          id: "room",
          name: roomLineLabel,
          kind: "room",
          amountCents: safeTotal,
        },
      ],
    };
  }

  const rawSubtotal = Math.round(safeTotal / (1 + combinedRate));
  const computedComponents: PricingLineItem[] = activeItems.map((item) => ({
    id: item.id,
    name: item.name,
    kind: item.kind,
    rate: item.rate,
    amountCents: Math.round(rawSubtotal * item.rate),
  }));

  const componentsSum = computedComponents.reduce(
    (sum, item) => sum + item.amountCents,
    0
  );

  // Absorb any ±1¢ rounding remainder into the room subtotal so totals match penny-for-penny
  const exactSubtotalCents = Math.max(0, safeTotal - componentsSum);

  const taxCents = computedComponents
    .filter((i) => i.kind === "tax")
    .reduce((sum, i) => sum + i.amountCents, 0);
  const feeCents = computedComponents
    .filter((i) => i.kind === "fee")
    .reduce((sum, i) => sum + i.amountCents, 0);

  return {
    subtotalCents: exactSubtotalCents,
    taxCents,
    feeCents,
    lineItems: [
      {
        id: "room",
        name: roomLineLabel,
        kind: "room",
        amountCents: exactSubtotalCents,
      },
      ...computedComponents,
    ],
  };
}

/**
 * Computes full-stay CAD inclusive breakdown, 1-night deposit, and amount due now.
 */
export function calculateInclusiveStayPricing(params: {
  nightlyRateDollars: number;
  nights: number;
  paymentPlan: PaymentPlan;
  settings: Pick<
    PublicHotelSettings,
    | "currency"
    | "tax_and_fee_items"
    | "require_one_night_deposit"
    | "allow_full_payment_at_checkout"
  >;
}): StayPricingBreakdown {
  const { nightlyRateDollars, nights, settings } = params;
  const safeNights = Math.max(1, Math.round(nights));
  const nightlyRateCents = Math.max(0, Math.round(nightlyRateDollars * 100));
  const totalCents = nightlyRateCents * safeNights;
  const depositCents = nightlyRateCents; // Mandatory 1-night deposit

  // For 1-night stays or if full payment isn't allowed, normalize paymentPlan
  let effectivePlan: PaymentPlan = params.paymentPlan;
  if (safeNights === 1) {
    effectivePlan = "full";
  } else if (!settings.allow_full_payment_at_checkout) {
    effectivePlan = "deposit";
  } else if (!settings.require_one_night_deposit) {
    effectivePlan = "full";
  }

  const chargeNowCents =
    effectivePlan === "full" ? totalCents : depositCents;
  const remainingBalanceCents = Math.max(0, totalCents - chargeNowCents);

  const staySplit = splitInclusiveTotalCents(
    totalCents,
    settings.tax_and_fee_items,
    `Accommodation (${safeNights} ${safeNights === 1 ? "Night" : "Nights"})`
  );

  const chargeNowLabel =
    effectivePlan === "full"
      ? `Accommodation (${safeNights} ${safeNights === 1 ? "Night" : "Nights"})`
      : "1-Night Stay Deposit";

  const chargeNowSplit =
    effectivePlan === "full"
      ? staySplit
      : splitInclusiveTotalCents(
          chargeNowCents,
          settings.tax_and_fee_items,
          chargeNowLabel
        );

  return {
    currency: settings.currency || "CAD",
    nights: safeNights,
    nightlyRateCents,
    subtotalCents: staySplit.subtotalCents,
    taxCents: staySplit.taxCents,
    feeCents: staySplit.feeCents,
    totalCents,
    depositCents,
    paymentPlan: effectivePlan,
    chargeNowCents,
    remainingBalanceCents,
    stayLineItems: staySplit.lineItems,
    chargeNowLineItems: chargeNowSplit.lineItems,
  };
}

/**
 * Converts a YYYY-MM-DD date + local hour in an IANA timezone to a UTC Date timestamp.
 */
function getZonedCheckInDate(
  checkInDateStr: string,
  checkinHour: number,
  timeZone: string
): Date {
  const [year, month, day] = checkInDateStr.split("-").map(Number);
  const approxUtc = new Date(Date.UTC(year, month - 1, day, checkinHour, 0, 0));

  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(approxUtc);
    const get = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0);
    const zonedAsUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour") === 24 ? 0 : get("hour"),
      get("minute")
    );
    const offsetMs = zonedAsUtc - approxUtc.getTime();
    return new Date(approxUtc.getTime() - offsetMs);
  } catch {
    return approxUtc;
  }
}

/**
 * Implements the 24-hour cancellation & 1-night deposit retention policy:
 * - >= free_cancellation_hours before check-in: 100% of net paid amount is refundable.
 * - <  free_cancellation_hours before check-in: 1-night deposit is retained; any pre-paid excess is refundable.
 */
export function calculateRefundEligibility(
  booking: {
    check_in: string;
    nightly_rate_cents: number;
    deposit_required_cents?: number;
    amount_paid_cents: number;
    amount_refunded_cents?: number;
  },
  settings: Pick<
    PublicHotelSettings,
    "free_cancellation_hours" | "timezone" | "checkin_hour"
  >,
  now: Date = new Date()
): RefundEligibility {
  const checkInTimestamp = getZonedCheckInDate(
    booking.check_in.slice(0, 10),
    settings.checkin_hour ?? 14,
    settings.timezone || "America/Vancouver"
  );

  const hoursUntilCheckIn =
    (checkInTimestamp.getTime() - now.getTime()) / (1000 * 60 * 60);
  const isFreeWindow = hoursUntilCheckIn >= settings.free_cancellation_hours;

  const alreadyRefundedCents = Math.max(0, Number(booking.amount_refunded_cents ?? 0));
  const netPaidCents = Math.max(
    0,
    Number(booking.amount_paid_cents ?? 0) - alreadyRefundedCents
  );

  const depositCents = Math.max(
    0,
    Number(booking.deposit_required_cents || booking.nightly_rate_cents || 0)
  );

  if (isFreeWindow) {
    return {
      isFreeWindow: true,
      hoursUntilCheckIn,
      freeCancellationHours: settings.free_cancellation_hours,
      refundableCents: netPaidCents,
      retainedDepositCents: 0,
      alreadyRefundedCents,
    };
  }

  const retainedDepositCents = Math.min(netPaidCents, depositCents);
  const refundableCents = Math.max(0, netPaidCents - retainedDepositCents);

  return {
    isFreeWindow: false,
    hoursUntilCheckIn,
    freeCancellationHours: settings.free_cancellation_hours,
    refundableCents,
    retainedDepositCents,
    alreadyRefundedCents,
  };
}
