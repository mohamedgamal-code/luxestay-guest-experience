import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildCsv,
  computeHotelReport,
  countOverlapNights,
  sanitizeCsvCell,
} from "../reportsUtils.ts";
import { DEFAULT_BOOKING_SOURCES } from "../../types/pms.ts";

describe("reportsUtils", () => {
  it("computes pro-rated Occupancy, ADR, RevPAR, maintenance OOO nights, and BC tax remittance", () => {
    const rooms = [
      { id: "r1", name: "Penthouse", category: "Luxury", price_per_night: 500 },
      { id: "r2", name: "Harbour Suite", category: "Suite", price_per_night: 300 },
    ];

    // Window: Dec 01..Dec 10 inclusive (10 days) -> 20 total room-nights
    // Maintenance on r2 for Dec 01..Dec 03 (2 nights) -> 18 sellable room-nights
    const blocks = [
      {
        id: "bl-1",
        room_id: "r2",
        start_date: "2026-12-01",
        end_date: "2026-12-03",
        block_type: "maintenance" as const,
        reason: "HVAC",
        channel_connection_id: null,
        external_uid: null,
        created_by: null,
        created_at: "2026-12-01T00:00:00Z",
      },
    ];

    const directId = DEFAULT_BOOKING_SOURCES[0].id;
    const airbnbId = DEFAULT_BOOKING_SOURCES[7].id;

    // Booking 1: 4 nights fully inside window (Dec 02..Dec 06), subtotal $1600, GST $80, PST $128, MRDT $48 -> gross $1856
    // Booking 2: 4 nights straddling window edge (Dec 09..Dec 13) -> 2 nights inside window (Dec 09, Dec 10) -> 50% pro-rated!
    // Booking 3: No-show retaining 1-night deposit ($300)
    const bookings = [
      {
        id: "b1",
        room_id: "r1",
        room_name: "Penthouse",
        guest_name: "Alice",
        guest_email: "alice@example.ca",
        check_in: "2026-12-02",
        check_out: "2026-12-06",
        nights: 4,
        status: "checked_out",
        payment_status: "paid",
        currency: "CAD",
        subtotal_cents: 160000,
        tax_cents: 25600,
        fee_cents: 0,
        amount_total_cents: 185600,
        amount_paid_cents: 185600,
        amount_refunded_cents: 0,
        pricing_breakdown: [
          { id: "room", name: "4 nights", kind: "room" as const, amountCents: 160000 },
          { id: "gst", name: "GST", kind: "tax" as const, rate: 0.05, amountCents: 8000 },
          { id: "pst", name: "BC PST", kind: "tax" as const, rate: 0.08, amountCents: 12800 },
          { id: "mrdt", name: "MRDT", kind: "tax" as const, rate: 0.03, amountCents: 4800 },
        ],
        booking_source_id: directId,
        business_source_note: "",
        created_at: "2026-11-20T00:00:00Z",
      },
      {
        id: "b2",
        room_id: "r2",
        room_name: "Harbour Suite",
        guest_name: "Bob",
        guest_email: "bob@example.ca",
        check_in: "2026-12-09",
        check_out: "2026-12-13",
        nights: 4,
        status: "confirmed",
        payment_status: "deposit_paid",
        currency: "CAD",
        subtotal_cents: 100000,
        tax_cents: 16000,
        fee_cents: 0,
        amount_total_cents: 116000,
        amount_paid_cents: 30000,
        amount_refunded_cents: 0,
        pricing_breakdown: [
          { id: "gst", name: "GST", kind: "tax" as const, rate: 0.05, amountCents: 5000 },
          { id: "pst", name: "BC PST", kind: "tax" as const, rate: 0.08, amountCents: 8000 },
          { id: "mrdt", name: "MRDT", kind: "tax" as const, rate: 0.03, amountCents: 3000 },
        ],
        booking_source_id: airbnbId,
        business_source_note: "",
        created_at: "2026-11-25T00:00:00Z",
      },
      {
        id: "b3",
        room_id: "r2",
        room_name: "Harbour Suite",
        guest_name: "Charlie",
        guest_email: "charlie@example.ca",
        check_in: "2026-12-04",
        check_out: "2026-12-06",
        nights: 2,
        status: "no_show",
        payment_status: "deposit_paid",
        currency: "CAD",
        subtotal_cents: 50000,
        tax_cents: 8000,
        fee_cents: 0,
        amount_total_cents: 58000,
        amount_paid_cents: 29000,
        amount_refunded_cents: 0,
        pricing_breakdown: [],
        booking_source_id: directId,
        business_source_note: "",
        created_at: "2026-11-28T00:00:00Z",
      },
    ];

    const report = computeHotelReport({
      fromDate: "2026-12-01",
      toDate: "2026-12-10",
      currency: "CAD",
      rooms,
      bookings,
      blocks,
      sources: DEFAULT_BOOKING_SOURCES,
    });

    assert.equal(countOverlapNights("2026-12-09", "2026-12-13", "2026-12-01", "2026-12-11"), 2);
    assert.equal(report.totalRoomNights, 20);
    assert.equal(report.outOfOrderNights, 2);
    assert.equal(report.sellableRoomNights, 18);
    assert.equal(report.occupiedRoomNights, 6); // 4 + 2 (no-show does not count as occupied)
    assert.equal(report.roomSubtotalCents, 210000); // 160000 + 50% of 100000
    assert.equal(report.adrCents, 35000); // 210000 / 6
    assert.equal(report.revparCents, Math.round(210000 / 18));
    assert.equal(report.noShowBookings, 1);

    const gstRow = report.taxRemittance.find((t) => t.id === "gst");
    const pstRow = report.taxRemittance.find((t) => t.id === "pst");
    const mrdtRow = report.taxRemittance.find((t) => t.id === "mrdt");
    assert.equal(gstRow?.amountCents, 10500); // 8000 + 2500
    assert.equal(pstRow?.amountCents, 16800); // 12800 + 4000
    assert.equal(mrdtRow?.amountCents, 6300); // 4800 + 1500

    const airbnbSource = report.sourceAttribution.find((s) => s.code === "airbnb");
    assert.equal(airbnbSource?.occupiedNights, 2);
    assert.equal(airbnbSource?.estimatedCommissionCents, 7000); // 14% of 50000
  });

  it("sanitizes CSV formula injection payloads and escapes quotes/commas", () => {
    assert.equal(sanitizeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
    assert.equal(sanitizeCsvCell("+SUM(A1:A2)"), "'+SUM(A1:A2)");
    assert.equal(sanitizeCsvCell("@import"), "'@import");
    assert.equal(sanitizeCsvCell('Suite "A", Floor 2'), '"Suite ""A"", Floor 2"');

    const csv = buildCsv(["Guest", "Note"], [["=HYPERLINK(x)", "VIP, early"]]);
    assert.equal(csv, 'Guest,Note\r\n\'=HYPERLINK(x),"VIP, early"\r\n');
  });
});
