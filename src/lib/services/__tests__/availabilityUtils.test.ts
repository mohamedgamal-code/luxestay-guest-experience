import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBlockedDateRanges,
  dateRangesOverlap,
  findAvailabilityConflict,
  formatConflictMessage,
} from "../availabilityUtils.ts";

describe("availabilityUtils", () => {
  it("treats [checkIn, checkOut) as half-open so same-day turnover is allowed", () => {
    assert.equal(
      dateRangesOverlap("2026-12-10", "2026-12-12", "2026-12-12", "2026-12-15"),
      false
    );
    assert.equal(
      dateRangesOverlap("2026-12-12", "2026-12-15", "2026-12-10", "2026-12-12"),
      false
    );
    assert.equal(
      dateRangesOverlap("2026-12-10", "2026-12-13", "2026-12-12", "2026-12-15"),
      true
    );
  });

  it("blocks confirmed, pending_payment, and checked_in bookings while ignoring non-active statuses", () => {
    const blocked = buildBlockedDateRanges({
      bookings: [
        {
          id: "b-confirmed",
          check_in: "2026-12-10",
          check_out: "2026-12-12",
          status: "confirmed",
        },
        {
          id: "b-checked-in",
          check_in: "2026-12-14",
          check_out: "2026-12-16",
          status: "checked_in",
        },
        {
          id: "b-hold",
          check_in: "2026-12-18",
          check_out: "2026-12-19",
          status: "pending_payment",
        },
        {
          id: "b-cancelled",
          check_in: "2026-12-20",
          check_out: "2026-12-22",
          status: "cancelled",
        },
        {
          id: "b-noshow",
          check_in: "2026-12-22",
          check_out: "2026-12-24",
          status: "no_show",
        },
        {
          id: "b-checked-out",
          check_in: "2026-12-24",
          check_out: "2026-12-26",
          status: "checked_out",
        },
      ],
      roomBlocks: [],
    });

    assert.equal(blocked.length, 3);
    assert.equal(
      findAvailabilityConflict("2026-12-14", "2026-12-15", blocked)?.id,
      "b-checked-in"
    );
    assert.equal(
      findAvailabilityConflict("2026-12-12", "2026-12-14", blocked),
      null
    );
    assert.equal(
      findAvailabilityConflict("2026-12-20", "2026-12-25", blocked),
      null
    );
  });

  it("blocks maintenance, owner_hold, renovation, and ota_sync room_blocks", () => {
    const blocked = buildBlockedDateRanges({
      bookings: [],
      roomBlocks: [
        {
          id: "rb-maint",
          start_date: "2026-12-05",
          end_date: "2026-12-08",
          block_type: "maintenance",
          reason: "HVAC inspection",
        },
        {
          id: "rb-ota",
          start_date: "2026-12-15",
          end_date: "2026-12-18",
          block_type: "ota_sync",
          channel_connection_id: "chan-airbnb",
        },
      ],
    });

    const maintConflict = findAvailabilityConflict(
      "2026-12-07",
      "2026-12-09",
      blocked
    );
    assert.equal(maintConflict?.id, "rb-maint");
    assert.match(formatConflictMessage(maintConflict!), /maintenance/i);

    const otaConflict = findAvailabilityConflict(
      "2026-12-16",
      "2026-12-17",
      blocked
    );
    assert.equal(otaConflict?.id, "rb-ota");
    assert.match(formatConflictMessage(otaConflict!), /already reserved/i);
  });

  it("ignores only the matching channel's OTA blocks when ingesting bookings from that channel", () => {
    const blocked = buildBlockedDateRanges({
      bookings: [],
      roomBlocks: [
        {
          id: "rb-airbnb",
          start_date: "2026-12-15",
          end_date: "2026-12-18",
          block_type: "ota_sync",
          channel_connection_id: "chan-airbnb",
        },
        {
          id: "rb-maint",
          start_date: "2026-12-15",
          end_date: "2026-12-16",
          block_type: "maintenance",
          channel_connection_id: null,
        },
      ],
      ignoreChannelConnectionId: "chan-airbnb",
    });

    assert.equal(blocked.length, 1);
    assert.equal(blocked[0].id, "rb-maint");
  });
});
