import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  dateRangesOverlap,
  normalizeWaitlistEmail,
  selectOrderedWaitlistCandidates,
} from "../waitlistUtils.ts";
import { buildWaitlistAvailableEmail } from "../emailUtils.ts";

describe("waitlistUtils", () => {
  it("normalizes emails and checks half-open date overlaps accurately", () => {
    assert.equal(
      normalizeWaitlistEmail("  Guest@Example.CA "),
      "guest@example.ca"
    );

    // Half-open [Dec 10, Dec 12) and [Dec 12, Dec 14) do NOT overlap
    assert.equal(
      dateRangesOverlap("2026-12-10", "2026-12-12", "2026-12-12", "2026-12-14"),
      false
    );
    // [Dec 10, Dec 13) and [Dec 12, Dec 14) DO overlap
    assert.equal(
      dateRangesOverlap("2026-12-10", "2026-12-13", "2026-12-12", "2026-12-14"),
      true
    );
  });

  it("selects active future overlapping waitlist candidates in strict FIFO order", () => {
    const candidates = selectOrderedWaitlistCandidates({
      roomId: "room-1",
      freedCheckIn: "2026-12-20",
      freedCheckOut: "2026-12-23",
      todayStr: "2026-12-18",
      entries: [
        {
          id: "w-late",
          room_id: "room-1",
          guest_name: "Second Guest",
          guest_email: "second@example.ca",
          check_in: "2026-12-21",
          check_out: "2026-12-23",
          status: "active",
          created_at: "2026-12-10T15:00:00Z",
        },
        {
          id: "w-first",
          room_id: "room-1",
          guest_name: "First Guest",
          guest_email: "first@example.ca",
          check_in: "2026-12-20",
          check_out: "2026-12-22",
          status: "active",
          created_at: "2026-12-09T10:00:00Z",
        },
        {
          id: "w-notified",
          room_id: "room-1",
          guest_name: "Already Notified",
          guest_email: "done@example.ca",
          check_in: "2026-12-20",
          check_out: "2026-12-22",
          status: "notified",
          created_at: "2026-12-01T10:00:00Z",
        },
        {
          id: "w-past",
          room_id: "room-1",
          guest_name: "Past Stay",
          guest_email: "past@example.ca",
          check_in: "2026-12-15",
          check_out: "2026-12-21",
          status: "active",
          created_at: "2026-12-01T10:00:00Z",
        },
        {
          id: "w-other-room",
          room_id: "room-2",
          guest_name: "Other Room",
          guest_email: "other@example.ca",
          check_in: "2026-12-20",
          check_out: "2026-12-22",
          status: "active",
          created_at: "2026-12-01T10:00:00Z",
        },
        {
          id: "w-non-overlap",
          room_id: "room-1",
          guest_name: "Adjacent Stay",
          guest_email: "adj@example.ca",
          check_in: "2026-12-23",
          check_out: "2026-12-25",
          status: "active",
          created_at: "2026-12-01T10:00:00Z",
        },
      ],
    });

    assert.deepEqual(
      candidates.map((c) => c.id),
      ["w-first", "w-late"]
    );
  });

  it("renders escaped waitlist availability alert email with pre-filled checkout URL", () => {
    const email = buildWaitlistAvailableEmail({
      hotelName: "Pender & Silk",
      hotelAddress: "142 East Pender St, Vancouver, BC V6A 1T3",
      hotelPhone: "+1 604 555 0142",
      hotelEmail: "concierge@penderandsilk.ca",
      guestName: `Alex <Chan>`,
      suiteName: "Silk Courtyard King",
      checkIn: "2026-12-20",
      checkOut: "2026-12-22",
      checkoutUrl:
        "https://penderandsilk.ca/checkout/room-1?checkIn=2026-12-20&checkOut=2026-12-22",
    });

    assert.match(email.subject, /Your Dates Opened Up: Silk Courtyard King/);
    assert.ok(email.html.includes("Alex &lt;Chan&gt;"));
    assert.ok(
      email.html.includes(
        "https://penderandsilk.ca/checkout/room-1?checkIn=2026-12-20&amp;checkOut=2026-12-22"
      )
    );
    assert.ok(email.text.includes("2026-12-20 to 2026-12-22"));
  });
});
