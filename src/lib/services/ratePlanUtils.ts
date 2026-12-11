export const RATE_PLAN_KEYS = [
  "flexible",
  "non_refundable",
  "breakfast_included",
] as const;

export type RatePlanKey = (typeof RATE_PLAN_KEYS)[number];

export interface RatePlanDefinition {
  key: RatePlanKey;
  label: string;
  badge: string;
  description: string;
  isRefundable: boolean;
  requiresFullPayment: boolean;
  /** Percent adjustment on accommodation gross (-12 = 12% savings) */
  percentAdjustment: number;
  /** Flat per-night adjustment in cents (e.g. +3800 = +CA$38/night) */
  perNightCents: number;
}

export const RATE_PLAN_CATALOG: Record<RatePlanKey, RatePlanDefinition> = {
  flexible: {
    key: "flexible",
    label: "Best Flexible Rate",
    badge: "Free Cancellation",
    description:
      "Complimentary cancellation & date changes up to 24h before check-in. 1-night deposit secures your stay.",
    isRefundable: true,
    requiresFullPayment: false,
    percentAdjustment: 0,
    perNightCents: 0,
  },
  non_refundable: {
    key: "non_refundable",
    label: "Advance Purchase",
    badge: "Save 12%",
    description:
      "12% off nightly accommodation when paid in full at booking. Non-refundable upon cancellation.",
    isRefundable: false,
    requiresFullPayment: true,
    percentAdjustment: -12,
    perNightCents: 0,
  },
  breakfast_included: {
    key: "breakfast_included",
    label: "Stay + Dim Sum Breakfast",
    badge: "+CA$38 / night",
    description:
      "Includes daily dim sum & single-origin gongfu tea breakfast for two in our mezzanine parlour. Free 24h cancellation.",
    isRefundable: true,
    requiresFullPayment: false,
    percentAdjustment: 0,
    perNightCents: 3800,
  },
};

export function normalizeRatePlan(raw?: string | null): RatePlanKey {
  if (raw === "non_refundable" || raw === "breakfast_included") {
    return raw;
  }
  return "flexible";
}

export function applyRatePlanAdjustment(params: {
  accommodationGrossCents: number;
  nights: number;
  ratePlan?: string | null;
}): {
  plan: RatePlanDefinition;
  adjustedGrossCents: number;
  adjustmentCents: number;
} {
  const key = normalizeRatePlan(params.ratePlan);
  const plan = RATE_PLAN_CATALOG[key];
  const safeNights = Math.max(1, Math.round(params.nights));

  let adjustmentCents = 0;
  if (plan.percentAdjustment !== 0) {
    adjustmentCents += Math.round(
      (params.accommodationGrossCents * plan.percentAdjustment) / 100
    );
  }
  if (plan.perNightCents !== 0) {
    adjustmentCents += plan.perNightCents * safeNights;
  }

  const adjustedGrossCents = Math.max(
    1000,
    params.accommodationGrossCents + adjustmentCents
  );

  return {
    plan,
    adjustedGrossCents,
    adjustmentCents: adjustedGrossCents - params.accommodationGrossCents,
  };
}
