import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateDynamicStayPricing,
  computeDynamicNightlyRates,
  evaluatePromoCode,
} from "../revenueUtils.ts";
import { DEFAULT_HOTEL_SETTINGS } from "../../types/payments.ts";
import type {
  PromoCodeRecord,
  RateRuleRecord,
  StayAddonRecord,
} from "../../types/revenue.ts";

describe("revenueUtils", () => {
  const sampleRules: RateRuleRecord[] = [
    {
      id: "rule-weekend",
      name: "Weekend Rate (+15%)",
      room_id: null,
      rule_type: "weekend",
      adjustment_type: "percent",
      adjustment_value: 15,
      start_date: null,
      end_date: null,
      days_of_week: [5, 6], // Fri & Sat
      min_nights: 1,
      priority: 10,
      is_active: true,
    },
    {
      id: "rule-los",
      name: "Extended Stay 4+ Nights (-10%)",
      room_id: null,
      rule_type: "los_discount",
      adjustment_type: "percent",
      adjustment_value: 10,
      start_date: null,
      end_date: null,
      days_of_week: [],
      min_nights: 4,
      priority: 5,
      is_active: true,
    },
  ];

  const sampleAddons: StayAddonRecord[] = [
    {
      id: "addon-yvr",
      name: "YVR Private Sedan Transfer",
      description: "Chauffeured pickup",
      price_cents: 9500,
      pricing_mode: "per_stay",
      is_active: true,
      sort_order: 1,
    },
    {
      id: "addon-valet",
      name: "Overnight Valet Parking",
      description: "Secured garage",
      price_cents: 3800,
      pricing_mode: "per_night",
      is_active: true,
      sort_order: 2,
    },
  ];

  it("applies weekend Fri/Sat multiplier and 4-night LOS discount cleanly", () => {
    // 2026-12-10 is Thu, 11=Fri, 12=Sat, 13=Sun
    const res = computeDynamicNightlyRates({
      baseNightlyCents: 30000,
      roomId: "room-1",
      checkIn: "2026-12-10",
      nights: 4,
      rateRules: sampleRules,
    });

    assert.equal(res.nightlyRates.length, 4);
    // Thu: 30000 * 0.90 = 27000
    assert.equal(res.nightlyRates[0].finalCents, 27000);
    // Fri: 30000 * 1.15 = 34500 * 0.90 = 31050
    assert.equal(res.nightlyRates[1].finalCents, 31050);
    // Sat: 31050
    assert.equal(res.nightlyRates[2].finalCents, 31050);
    // Sun: 27000
    assert.equal(res.nightlyRates[3].finalCents, 27000);
    assert.equal(res.accommodationGrossCents, 27000 + 31050 + 31050 + 27000);
  });

  it("validates promo code min nights, expiry, and usage caps", () => {
    const promo: PromoCodeRecord = {
      id: "p1",
      code: "PENDER50",
      description: "$50 off 2+ nights",
      discount_type: "fixed_cents",
      discount_value: 5000,
      min_nights: 2,
      valid_from: "2026-01-01",
      valid_to: "2026-12-31",
      max_uses: 5,
      times_used: 2,
      is_active: true,
    };

    const tooShort = evaluatePromoCode({
      inputCode: "pender50",
      promo,
      checkIn: "2026-12-10",
      nights: 1,
      accommodationGrossCents: 30000,
    });
    assert.equal(tooShort.discountCents, 0);
    assert.match(tooShort.error ?? "", /minimum stay of 2 nights/);

    const ok = evaluatePromoCode({
      inputCode: "pender50",
      promo,
      checkIn: "2026-12-10",
      nights: 3,
      accommodationGrossCents: 90000,
    });
    assert.equal(ok.error, null);
    assert.equal(ok.discountCents, 5000);

    const exhausted = evaluatePromoCode({
      inputCode: "PENDER50",
      promo: { ...promo, times_used: 5 },
      checkIn: "2026-12-10",
      nights: 3,
      accommodationGrossCents: 90000,
    });
    assert.match(exhausted.error ?? "", /redemption limit/);
  });

  it("maintains penny-exact Square line item sums with dynamic rates, promo codes, and add-ons", () => {
    const promo: PromoCodeRecord = {
      id: "p2",
      code: "DIRECT10",
      description: "10% direct booking discount",
      discount_type: "percent",
      discount_value: 10,
      min_nights: 1,
      valid_from: null,
      valid_to: null,
      max_uses: null,
      times_used: 0,
      is_active: true,
    };

    const { pricing, dynamic } = calculateDynamicStayPricing({
      baseNightlyDollars: 320,
      roomId: "room-1",
      checkIn: "2026-12-11", // Fri + Sat (2 nights)
      nights: 2,
      paymentPlan: "full",
      settings: DEFAULT_HOTEL_SETTINGS,
      rateRules: sampleRules,
      inputPromoCode: "direct10",
      promoRecord: promo,
      selectedAddonIds: ["addon-yvr", "addon-valet"],
      addonCatalog: sampleAddons,
    });

    // Add-ons: $95 per stay + $38 * 2 nights = $171 (17100 cents)
    assert.equal(dynamic.addonsCents, 17100);
    assert.equal(dynamic.promoCode, "DIRECT10");
    assert.ok(dynamic.discountCents > 0);

    const staySum = pricing.stayLineItems.reduce(
      (sum, item) => sum + item.amountCents,
      0
    );
    const chargeSum = pricing.chargeNowLineItems.reduce(
      (sum, item) => sum + item.amountCents,
      0
    );
    assert.equal(staySum, pricing.totalCents);
    assert.equal(chargeSum, pricing.chargeNowCents);
  });
});
