import { z } from "zod";

export const RATE_RULE_TYPES = ["seasonal", "weekend", "los_discount"] as const;
export type RateRuleType = (typeof RATE_RULE_TYPES)[number];

export const RATE_ADJUSTMENT_TYPES = [
  "percent",
  "fixed_cents",
  "override_cents",
] as const;
export type RateAdjustmentType = (typeof RATE_ADJUSTMENT_TYPES)[number];

export interface RateRuleRecord {
  id: string;
  name: string;
  room_id: string | null;
  rule_type: RateRuleType;
  adjustment_type: RateAdjustmentType;
  adjustment_value: number;
  start_date: string | null;
  end_date: string | null;
  days_of_week: number[];
  min_nights: number;
  priority: number;
  is_active: boolean;
  created_at?: string;
}

export const PROMO_DISCOUNT_TYPES = ["percent", "fixed_cents"] as const;
export type PromoDiscountType = (typeof PROMO_DISCOUNT_TYPES)[number];

export interface PromoCodeRecord {
  id: string;
  code: string;
  description: string;
  discount_type: PromoDiscountType;
  discount_value: number;
  min_nights: number;
  valid_from: string | null;
  valid_to: string | null;
  max_uses: number | null;
  times_used: number;
  is_active: boolean;
  created_at?: string;
}

export const ADDON_PRICING_MODES = ["per_stay", "per_night"] as const;
export type AddonPricingMode = (typeof ADDON_PRICING_MODES)[number];

export interface StayAddonRecord {
  id: string;
  name: string;
  description: string;
  price_cents: number;
  pricing_mode: AddonPricingMode;
  is_active: boolean;
  sort_order: number;
  created_at?: string;
}

export interface NightlyRateDetail {
  date: string;
  baseCents: number;
  finalCents: number;
  appliedRules: string[];
}

export interface SelectedAddonSnapshot {
  id: string;
  name: string;
  pricing_mode: AddonPricingMode;
  unit_price_cents: number;
  quantity: number;
  total_cents: number;
}

export interface DynamicPricingSummary {
  nightlyRates: NightlyRateDetail[];
  appliedRateRules: string[];
  accommodationGrossCents: number;
  ratePlan?: "flexible" | "non_refundable" | "breakfast_included";
  ratePlanLabel?: string;
  ratePlanAdjustmentCents?: number;
  promoCode: string | null;
  promoLabel: string | null;
  promoError: string | null;
  discountCents: number;
  addonsCents: number;
  selectedAddons: SelectedAddonSnapshot[];
}

export const CreateRateRuleSchema = z.object({
  name: z.string().trim().min(2, "Rule name is required.").max(100),
  room_id: z.string().uuid().nullable().optional().default(null),
  rule_type: z.enum(RATE_RULE_TYPES),
  adjustment_type: z.enum(RATE_ADJUSTMENT_TYPES),
  adjustment_value: z.coerce.number().int().min(-90).max(5000000),
  start_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .default(null),
  end_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .default(null),
  days_of_week: z.array(z.coerce.number().int().min(0).max(6)).default([]),
  min_nights: z.coerce.number().int().min(1).max(60).default(1),
  priority: z.coerce.number().int().min(0).max(100).default(10),
  is_active: z.boolean().default(true),
});

export const CreatePromoCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3, "Promo code must be at least 3 characters.")
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, hyphens, or underscores only."),
  description: z.string().trim().max(160).default(""),
  discount_type: z.enum(PROMO_DISCOUNT_TYPES),
  discount_value: z.coerce.number().int().min(1).max(1000000),
  min_nights: z.coerce.number().int().min(1).max(60).default(1),
  valid_from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .default(null),
  valid_to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional()
    .default(null),
  max_uses: z.coerce.number().int().min(1).max(100000).nullable().optional().default(null),
  is_active: z.boolean().default(true),
});

export const CreateStayAddonSchema = z.object({
  name: z.string().trim().min(2, "Add-on name is required.").max(100),
  description: z.string().trim().max(240).default(""),
  price_cents: z.coerce.number().int().min(0).max(1000000),
  pricing_mode: z.enum(ADDON_PRICING_MODES).default("per_stay"),
  is_active: z.boolean().default(true),
  sort_order: z.coerce.number().int().min(0).max(999).default(0),
});
