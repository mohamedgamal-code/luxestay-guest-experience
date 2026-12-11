import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatPreCheckinChips,
  isBookingEligibleForPreArrivalCron,
  PreArrivalCheckInSchema,
} from "../preCheckinUtils.ts";

describe("preCheckinUtils", () => {
  it("validates pre-arrival check-in payloads, requires house rules acceptance, and uppercases valet plates", () => {
    const valid = PreArrivalCheckInSchema.safeParse({
      bookingId: "booking-123",
      estimatedArrivalTime: "15:00 – 17:00",
      valetVehiclePlate: " bc 482-px ",
      pillowPreference: "hypoallergenic",
      welcomeBeverage: "wuyi_oolong",
      houseRulesAccepted: true,
      preCheckinNotes: "Celebrating our anniversary",
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.valetVehiclePlate, "BC 482-PX");
    }

    const missingRules = PreArrivalCheckInSchema.safeParse({
      bookingId: "booking-123",
      houseRulesAccepted: false,
    });
    assert.equal(missingRules.success, false);
  });

  it("formats housekeeping prep chips cleanly and omits 'none' beverage", () => {
    assert.deepEqual(
      formatPreCheckinChips({
        pillowPreference: "firm",
        welcomeBeverage: "wuyi_oolong",
        valetVehiclePlate: "ab1 23c",
      }),
      ["Firm Support Pillows", "Wuyi Oolong Tea Service", "Valet: AB1 23C"]
    );

    assert.deepEqual(
      formatPreCheckinChips({
        pillowPreference: "",
        welcomeBeverage: "none",
        valetVehiclePlate: "",
      }),
      []
    );
  });

  it("identifies bookings eligible for automated T-48h pre-arrival emails", () => {
    // 2 days out -> eligible
    assert.equal(
      isBookingEligibleForPreArrivalCron({
        status: "confirmed",
        checkIn: "2026-12-20",
        todayStr: "2026-12-18",
        preArrivalEmailSentAt: null,
      }),
      true
    );

    // 1 day out -> eligible
    assert.equal(
      isBookingEligibleForPreArrivalCron({
        status: "confirmed",
        checkIn: "2026-12-19",
        todayStr: "2026-12-18",
        preArrivalEmailSentAt: null,
      }),
      true
    );

    // Already sent -> skip
    assert.equal(
      isBookingEligibleForPreArrivalCron({
        status: "confirmed",
        checkIn: "2026-12-20",
        todayStr: "2026-12-18",
        preArrivalEmailSentAt: "2026-12-18T09:00:00Z",
      }),
      false
    );

    // Too far out (3 days) or already arrived (0 days) -> skip
    assert.equal(
      isBookingEligibleForPreArrivalCron({
        status: "confirmed",
        checkIn: "2026-12-21",
        todayStr: "2026-12-18",
      }),
      false
    );
    assert.equal(
      isBookingEligibleForPreArrivalCron({
        status: "confirmed",
        checkIn: "2026-12-18",
        todayStr: "2026-12-18",
      }),
      false
    );
    assert.equal(
      isBookingEligibleForPreArrivalCron({
        status: "cancelled",
        checkIn: "2026-12-19",
        todayStr: "2026-12-18",
      }),
      false
    );
  });
});
