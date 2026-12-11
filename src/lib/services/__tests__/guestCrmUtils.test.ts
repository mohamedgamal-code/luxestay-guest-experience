import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aggregateGuestCrmProfiles } from "../guestCrmUtils.ts";

describe("guestCrmUtils", () => {
  it("aggregates stays by normalized email, computes NET lifetime spend (paid - refunded), and determines favorite suite", () => {
    const results = aggregateGuestCrmProfiles({
      todayStr: "2026-12-18",
      profiles: [
        {
          id: "gp-1",
          email: "claire@example.ca",
          full_name: "Claire Tremblay",
          phone: "+1 604 555 0199",
          vip_tier: "vip",
          preferences_notes: "Feather-free pillows; loves 8th floor",
        },
      ],
      bookings: [
        {
          id: "b1",
          confirmation_code: "PS-111111",
          guest_name: "Claire Tremblay",
          guest_email: "CLAIRE@Example.CA",
          room_name: "Harbour View King Suite",
          check_in: "2026-10-10",
          check_out: "2026-10-13",
          nights: 3,
          status: "checked_out",
          amount_paid_cents: 120000,
          amount_refunded_cents: 0,
        },
        {
          id: "b2",
          confirmation_code: "PS-222222",
          guest_name: "Claire Tremblay",
          guest_email: "claire@example.ca",
          room_name: "Harbour View King Suite",
          check_in: "2026-12-22",
          check_out: "2026-12-24",
          nights: 2,
          status: "confirmed",
          amount_paid_cents: 40000,
          amount_refunded_cents: 0,
        },
        {
          id: "b3",
          confirmation_code: "PS-333333",
          guest_name: "Claire Tremblay",
          guest_email: "claire@example.ca",
          room_name: "Courtyard Studio",
          check_in: "2026-11-01",
          check_out: "2026-11-03",
          nights: 2,
          status: "cancelled",
          amount_paid_cents: 50000,
          amount_refunded_cents: 50000, // Full refund -> $0 net spend
        },
        {
          id: "b4",
          confirmation_code: "PS-444444",
          guest_name: "Marcus Lee",
          guest_email: "marcus@example.ca",
          room_name: "Silk Courtyard King",
          check_in: "2026-09-01",
          check_out: "2026-09-03",
          nights: 2,
          status: "checked_out",
          amount_paid_cents: 60000,
          amount_refunded_cents: 10000, // $500 net
        },
        {
          id: "b5",
          confirmation_code: "PS-555555",
          guest_name: "Marcus Lee",
          guest_email: "marcus@example.ca",
          room_name: "Silk Courtyard King",
          check_in: "2026-12-28",
          check_out: "2026-12-30",
          nights: 2,
          status: "confirmed",
          amount_paid_cents: 30000,
          amount_refunded_cents: 0, // +$300 net = $800 total net
        },
      ],
    });

    assert.equal(results.length, 2);

    // Claire is VIP and sorted first
    const claire = results[0];
    assert.equal(claire.email, "claire@example.ca");
    assert.equal(claire.vipTier, "vip");
    assert.equal(claire.completedStays, 1);
    assert.equal(claire.upcomingStays, 1);
    assert.equal(claire.cancelledStays, 1);
    assert.equal(claire.totalNights, 5);
    // Strictly NET spend: 120000 + 40000 + (50000 - 50000) = 160000
    assert.equal(claire.lifetimeNetSpendCents, 160000);
    assert.equal(claire.favoriteSuite, "Harbour View King Suite");
    assert.equal(claire.preferencesNotes, "Feather-free pillows; loves 8th floor");

    // Marcus auto-classified as returning (2 stays) with net spend 80000
    const marcus = results[1];
    assert.equal(marcus.email, "marcus@example.ca");
    assert.equal(marcus.vipTier, "returning");
    assert.equal(marcus.lifetimeNetSpendCents, 80000);
    assert.equal(marcus.favoriteSuite, "Silk Courtyard King");
  });
});
