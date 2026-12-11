import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateGiftVoucherApplication,
  generateGiftVoucherCode,
  normalizeGiftVoucherCode,
} from "../voucherUtils.ts";
import { buildGiftVoucherEmail } from "../emailUtils.ts";

describe("voucherUtils", () => {
  it("generates and normalizes unambiguous GIFT-PS-XXXXXX codes", () => {
    const code = generateGiftVoucherCode();
    assert.match(code, /^GIFT-PS-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
    assert.equal(normalizeGiftVoucherCode(" gift-ps-7k4m92 "), "GIFT-PS-7K4M92");
    assert.equal(normalizeGiftVoucherCode("7k4m92"), "GIFT-PS-7K4M92");
    assert.equal(normalizeGiftVoucherCode("ps-7k4m92"), "GIFT-PS-7K4M92");
  });

  it("computes partial and full ($0 Square bypass) voucher redemptions accurately", () => {
    // Partial redemption: $150 voucher against $260 deposit
    const partial = evaluateGiftVoucherApplication({
      voucher: {
        code: "GIFT-PS-ABC234",
        status: "active",
        remaining_amount_cents: 15000,
        currency: "CAD",
      },
      chargeNowCents: 26000,
      currency: "CAD",
    });
    assert.equal(partial.valid, true);
    assert.equal(partial.appliedCents, 15000);
    assert.equal(partial.remainingCardChargeCents, 11000);
    assert.equal(partial.remainingVoucherAfterCents, 0);
    assert.equal(partial.coversFullCharge, false);

    // Full coverage: $500 voucher against $320 stay -> $0 Square charge, $180 left on voucher
    const full = evaluateGiftVoucherApplication({
      voucher: {
        code: "GIFT-PS-XYZ789",
        status: "active",
        remaining_amount_cents: 50000,
        currency: "CAD",
      },
      chargeNowCents: 32000,
      currency: "CAD",
    });
    assert.equal(full.valid, true);
    assert.equal(full.appliedCents, 32000);
    assert.equal(full.remainingCardChargeCents, 0);
    assert.equal(full.remainingVoucherAfterCents, 18000);
    assert.equal(full.coversFullCharge, true);

    // Rejects void / depleted / wrong currency vouchers
    assert.equal(
      evaluateGiftVoucherApplication({
        voucher: {
          code: "GIFT-PS-VOID99",
          status: "void",
          remaining_amount_cents: 25000,
          currency: "CAD",
        },
        chargeNowCents: 20000,
      }).valid,
      false
    );
    assert.equal(
      evaluateGiftVoucherApplication({
        voucher: {
          code: "GIFT-PS-ZERO00",
          status: "redeemed",
          remaining_amount_cents: 0,
          currency: "CAD",
        },
        chargeNowCents: 20000,
      }).valid,
      false
    );
  });

  it("renders escaped gift voucher delivery email", () => {
    const email = buildGiftVoucherEmail({
      hotelName: "Pender & Silk",
      hotelAddress: "142 East Pender St, Vancouver, BC V6A 1T3",
      hotelPhone: "+1 604 555 0142",
      hotelEmail: "concierge@penderandsilk.ca",
      code: "GIFT-PS-9K4M2B",
      amountCents: 25000,
      currency: "CAD",
      purchaserName: `Elena <Wu>`,
      recipientName: "Marcus",
      personalMessage: "Enjoy a weekend in Chinatown!",
      roomsUrl: "https://penderandsilk.ca/rooms",
    });

    assert.match(email.subject, /CAD \$250\.00/);
    assert.ok(email.html.includes("GIFT-PS-9K4M2B"));
    assert.ok(email.html.includes("Elena &lt;Wu&gt;"));
    assert.ok(email.text.includes("GIFT-PS-9K4M2B"));
  });
});
