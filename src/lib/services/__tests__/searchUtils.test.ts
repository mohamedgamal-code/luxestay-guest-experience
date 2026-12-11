import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildMonthCalendarDays,
  filterAndSortSuites,
  findNextBlockedStartAfter,
  isCheckoutDateAllowed,
  isNightBlocked,
  type SearchableSuiteResult,
} from "../searchUtils.ts";
import { normalizeRoomRecord } from "../roomUtils.ts";

describe("searchUtils", () => {
  it("enforces half-open night blocking and same-day turnover checkout dates", () => {
    const blocked = [
      { checkIn: "2026-12-15", checkOut: "2026-12-18" },
      { checkIn: "2026-12-22", checkOut: "2026-12-24" },
    ];

    assert.equal(isNightBlocked("2026-12-14", blocked), false);
    assert.equal(isNightBlocked("2026-12-15", blocked), true);
    assert.equal(isNightBlocked("2026-12-17", blocked), true);
    // Checkout morning is NOT a blocked night
    assert.equal(isNightBlocked("2026-12-18", blocked), false);

    assert.equal(findNextBlockedStartAfter("2026-12-12", blocked), "2026-12-15");
    assert.equal(findNextBlockedStartAfter("2026-12-18", blocked), "2026-12-22");
    assert.equal(findNextBlockedStartAfter("2026-12-24", blocked), null);

    // Checking out ON 2026-12-15 (when next booking checks in) is allowed
    assert.equal(
      isCheckoutDateAllowed({
        checkIn: "2026-12-12",
        candidateCheckOut: "2026-12-15",
        blockedRanges: blocked,
      }),
      true
    );
    // Spanning across 2026-12-15 is NOT allowed
    assert.equal(
      isCheckoutDateAllowed({
        checkIn: "2026-12-12",
        candidateCheckOut: "2026-12-16",
        blockedRanges: blocked,
      }),
      false
    );
  });

  it("builds accurate UTC-safe month calendar grids", () => {
    // December 2026 starts on Tuesday (weekday index 2) and has 31 days
    const dec2026 = buildMonthCalendarDays(2026, 11);
    assert.equal(dec2026[0], null);
    assert.equal(dec2026[1], null);
    assert.equal(dec2026[2], "2026-12-01");
    assert.equal(dec2026[dec2026.length - 1], "2026-12-31");
    assert.equal(dec2026.length, 33);
  });

  it("filters suites by occupancy, flags, category, availability, and sorts correctly", () => {
    const s1: SearchableSuiteResult = {
      ...normalizeRoomRecord({
        id: "s1",
        name: "Harbour King",
        category: "Executive",
        price_per_night: 320,
        max_adults: 2,
        max_children: 0,
        capacity: 2,
        size_sqft: 520,
        view_type: "Harbour View",
        pet_friendly: true,
        accessible: false,
        sort_order: 1,
      }),
      available: true,
    };
    const s2: SearchableSuiteResult = {
      ...normalizeRoomRecord({
        id: "s2",
        name: "Penthouse Loft",
        category: "Penthouse",
        price_per_night: 680,
        max_adults: 4,
        max_children: 2,
        capacity: 6,
        size_sqft: 1200,
        view_type: "City Skyline",
        pet_friendly: false,
        accessible: true,
        sort_order: 2,
      }),
      available: true,
    };
    const s3: SearchableSuiteResult = {
      ...normalizeRoomRecord({
        id: "s3",
        name: "Garden Queen",
        category: "Executive",
        price_per_night: 260,
        max_adults: 2,
        max_children: 1,
        capacity: 3,
        size_sqft: 450,
        view_type: "Courtyard Garden",
        pet_friendly: true,
        accessible: true,
        sort_order: 3,
      }),
      available: false,
    };

    const petSuites = filterAndSortSuites([s1, s2, s3], {
      petFriendly: true,
      availableOnly: true,
    });
    assert.deepEqual(
      petSuites.map((s) => s.id),
      ["s1"]
    );

    const familySuites = filterAndSortSuites([s1, s2, s3], {
      adults: 3,
      children: 1,
    });
    assert.deepEqual(
      familySuites.map((s) => s.id),
      ["s2"]
    );

    const byPriceAsc = filterAndSortSuites([s2, s1, s3], { sort: "price_asc" });
    // Available suites float first (s1 320, s2 680), then unavailable (s3 260)
    assert.deepEqual(
      byPriceAsc.map((s) => s.id),
      ["s1", "s2", "s3"]
    );
  });
});
