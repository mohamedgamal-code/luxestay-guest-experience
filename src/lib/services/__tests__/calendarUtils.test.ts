import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  addIsoDays,
  buildDateRange,
  canTransitionBookingStatus,
  computeTimelineSpan,
  diffIsoDays,
} from "../calendarUtils.ts";

describe("calendarUtils", () => {
  it("computes UTC-safe ISO date arithmetic", () => {
    assert.equal(addIsoDays("2026-12-30", 3), "2027-01-02");
    assert.equal(diffIsoDays("2026-12-10", "2026-12-14"), 4);
    assert.deepEqual(buildDateRange("2026-12-30", 3), [
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
  });

  it("clips timeline spans accurately across viewport boundaries", () => {
    // Fully inside window [Dec 10, Dec 24)
    assert.deepEqual(
      computeTimelineSpan({
        itemStart: "2026-12-12",
        itemEnd: "2026-12-15",
        windowStart: "2026-12-10",
        windowDays: 14,
      }),
      {
        startCol: 2,
        colSpan: 3,
        clippedLeft: false,
        clippedRight: false,
      }
    );

    // Clipped on both sides
    assert.deepEqual(
      computeTimelineSpan({
        itemStart: "2026-12-01",
        itemEnd: "2027-01-05",
        windowStart: "2026-12-10",
        windowDays: 14,
      }),
      {
        startCol: 0,
        colSpan: 14,
        clippedLeft: true,
        clippedRight: true,
      }
    );

    // Ends exactly on windowStart (half-open -> outside)
    assert.equal(
      computeTimelineSpan({
        itemStart: "2026-12-05",
        itemEnd: "2026-12-10",
        windowStart: "2026-12-10",
        windowDays: 14,
      }),
      null
    );
  });

  it("enforces valid booking lifecycle state transitions", () => {
    assert.equal(canTransitionBookingStatus("confirmed", "checked_in"), true);
    assert.equal(canTransitionBookingStatus("confirmed", "no_show"), true);
    assert.equal(canTransitionBookingStatus("checked_in", "checked_out"), true);
    assert.equal(canTransitionBookingStatus("no_show", "confirmed"), true);
    assert.equal(canTransitionBookingStatus("cancelling", "confirmed"), true);
    assert.equal(canTransitionBookingStatus("cancelling", "cancelled"), true);

    assert.equal(canTransitionBookingStatus("cancelling", "checked_in"), false);
    assert.equal(canTransitionBookingStatus("confirmed", "checked_out"), false);
    assert.equal(canTransitionBookingStatus("cancelled", "checked_in"), false);
    assert.equal(canTransitionBookingStatus("checked_out", "no_show"), false);
  });
});
