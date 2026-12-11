import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { applyRatePlanAdjustment } from "../ratePlanUtils.ts";
import { calculateDynamicStayPricing } from "../revenueUtils.ts";
import { DEFAULT_TAX_AND_FEE_ITEMS } from "../../types/payments.ts";

const SETTINGS = {
  currency: "CAD",
  tax_and_fee_items: DEFAULT_TAX_AND_FEE_ITEMS,
  require_one_night_deposit: true,
  allow_full_payment_at_checkout: true,
};

describe("ratePlanUtils", () => {
  it("applies 12% Advance Purchase savings and forces full upfront payment", () => {
    const res = calculateDynamicStayPricing({
      baseNightlyDollars: 300,
      roomId: "r1",
      checkIn: "2026-12-15",
      nights: 3,
      paymentPlan: "deposit",
      ratePlan: "non_refundable",
      settings: SETTINGS,
      rateRules: [],
    });

    assert.equal(res.dynamic.ratePlan, "non_refundable");
    assert.equal(res.dynamic.ratePlanAdjustmentCents, -10800); // 12% of $900
    assert.equal(res.pricing.totalCents, 79200);
    assert.equal(res.pricing.paymentPlan, "full");
    assert.equal(res.pricing.chargeNowCents, 79200);
    assert.equal(
      res.pricing.chargeNowLineItems.reduce((s, i) => s + i.amountCents, 0),
      res.pricing.chargeNowCents
    );
  });

  it("adds CA$38/night for Stay + Dim Sum Breakfast while keeping deposit flexibility", () => {
    const adj = applyRatePlanAdjustment({
      accommodationGrossCents: 60000,
      nights: 2,
      ratePlan: "breakfast_included",
    });
    assert.equal(adj.adjustmentCents, 7600);
    assert.equal(adj.adjustedGrossCents, 67600);

    const res = calculateDynamicStayPricing({
      baseNightlyDollars: 300,
      roomId: "r1",
      checkIn: "2026-12-15",
      nights: 2,
      paymentPlan: "deposit",
      ratePlan: "breakfast_included",
      settings: SETTINGS,
      rateRules: [],
    });

    assert.equal(res.pricing.totalCents, 67600);
    assert.equal(res.pricing.paymentPlan, "deposit");
    assert.equal(
      res.pricing.stayLineItems.reduce((s, i) => s + i.amountCents, 0),
      res.pricing.totalCents
    );
  });
});
