import "server-only";

import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/utils/supabase/admin";
import type {
  AddonPricingMode,
  PromoCodeRecord,
  PromoDiscountType,
  RateAdjustmentType,
  RateRuleRecord,
  RateRuleType,
  StayAddonRecord,
} from "@/lib/types/revenue";

export const REVENUE_CONFIG_CACHE_TAG = "revenue-config";

function normalizeRateRule(raw: Record<string, unknown>): RateRuleRecord {
  return {
    id: String(raw.id),
    name: String(raw.name ?? "Rate Rule"),
    room_id: raw.room_id ? String(raw.room_id) : null,
    rule_type: String(raw.rule_type ?? "seasonal") as RateRuleType,
    adjustment_type: String(raw.adjustment_type ?? "percent") as RateAdjustmentType,
    adjustment_value: Number(raw.adjustment_value ?? 0),
    start_date: raw.start_date ? String(raw.start_date).slice(0, 10) : null,
    end_date: raw.end_date ? String(raw.end_date).slice(0, 10) : null,
    days_of_week: Array.isArray(raw.days_of_week)
      ? raw.days_of_week.map((n) => Number(n)).filter((n) => Number.isInteger(n))
      : [],
    min_nights: Math.max(1, Number(raw.min_nights ?? 1) || 1),
    priority: Number(raw.priority ?? 10) || 10,
    is_active: Boolean(raw.is_active ?? true),
    created_at: raw.created_at ? String(raw.created_at) : undefined,
  };
}

function normalizePromoCode(raw: Record<string, unknown>): PromoCodeRecord {
  return {
    id: String(raw.id),
    code: String(raw.code ?? "").toUpperCase(),
    description: String(raw.description ?? ""),
    discount_type: String(raw.discount_type ?? "percent") as PromoDiscountType,
    discount_value: Number(raw.discount_value ?? 0),
    min_nights: Math.max(1, Number(raw.min_nights ?? 1) || 1),
    valid_from: raw.valid_from ? String(raw.valid_from).slice(0, 10) : null,
    valid_to: raw.valid_to ? String(raw.valid_to).slice(0, 10) : null,
    max_uses:
      raw.max_uses === null || raw.max_uses === undefined
        ? null
        : Number(raw.max_uses),
    times_used: Math.max(0, Number(raw.times_used ?? 0) || 0),
    is_active: Boolean(raw.is_active ?? true),
    created_at: raw.created_at ? String(raw.created_at) : undefined,
  };
}

function normalizeStayAddon(raw: Record<string, unknown>): StayAddonRecord {
  return {
    id: String(raw.id),
    name: String(raw.name ?? "Add-On"),
    description: String(raw.description ?? ""),
    price_cents: Math.max(0, Number(raw.price_cents ?? 0) || 0),
    pricing_mode: String(raw.pricing_mode ?? "per_stay") as AddonPricingMode,
    is_active: Boolean(raw.is_active ?? true),
    sort_order: Number(raw.sort_order ?? 0) || 0,
    created_at: raw.created_at ? String(raw.created_at) : undefined,
  };
}

async function fetchActiveRevenueConfigUncached(): Promise<{
  rateRules: RateRuleRecord[];
  stayAddons: StayAddonRecord[];
}> {
  try {
    const admin = createAdminClient();
    const [rulesRes, addonsRes] = await Promise.all([
      admin
        .from("rate_rules")
        .select("*")
        .eq("is_active", true)
        .order("priority", { ascending: false }),
      admin
        .from("stay_addons")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
    ]);

    const rateRules = rulesRes.error
      ? []
      : ((rulesRes.data ?? []) as Array<Record<string, unknown>>).map(
          normalizeRateRule
        );

    const stayAddons = addonsRes.error
      ? []
      : ((addonsRes.data ?? []) as Array<Record<string, unknown>>).map(
          normalizeStayAddon
        );

    return { rateRules, stayAddons };
  } catch {
    return { rateRules: [], stayAddons: [] };
  }
}

/**
 * Loads active dynamic rate rules and checkout stay add-ons (cached 60s, invalidated on admin edits).
 * Gracefully degrades to empty arrays if pre-migration DB lacks the tables.
 */
export const loadActiveRevenueConfig = unstable_cache(
  fetchActiveRevenueConfigUncached,
  ["active-revenue-config"],
  {
    tags: [REVENUE_CONFIG_CACHE_TAG],
    revalidate: 60,
  }
);

/**
 * Server-side exact case-insensitive promo code lookup.
 */
export async function lookupPromoCode(
  rawCode?: string | null
): Promise<PromoCodeRecord | null> {
  const cleaned = (rawCode || "").trim().toUpperCase();
  if (!cleaned) return null;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("promo_codes")
      .select("*")
      .eq("code", cleaned)
      .maybeSingle();
    if (error || !data) return null;
    return normalizePromoCode(data as Record<string, unknown>);
  } catch {
    return null;
  }
}

/**
 * Atomically increments promo code usage count after a confirmed booking payment.
 * Uses SECURITY DEFINER RPC in Postgres to avoid check-then-act races under concurrency.
 */
export async function incrementPromoCodeUsage(code?: string | null) {
  const cleaned = (code || "").trim().toUpperCase();
  if (!cleaned) return;
  try {
    const admin = createAdminClient();
    const { error: rpcError } = await admin.rpc("increment_promo_code_usage", {
      p_code: cleaned,
    });
    if (!rpcError) return;

    // Fallback for Local Dev Mode / pre-migration DB
    const promo = await lookupPromoCode(cleaned);
    if (!promo) return;
    if (promo.max_uses !== null && promo.times_used >= promo.max_uses) return;
    await admin
      .from("promo_codes")
      .update({ times_used: promo.times_used + 1 })
      .eq("id", promo.id);
  } catch (err) {
    console.warn("incrementPromoCodeUsage skipped:", err);
  }
}
