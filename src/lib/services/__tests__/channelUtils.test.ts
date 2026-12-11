import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildGoogleAvailabilityXml,
  buildGoogleHotelListXml,
  generateRoomIcalFeed,
  isPrivateOrReservedIp,
  parseIcalEvents,
  validateExternalIcalUrl,
} from "../channelUtils.ts";
import { DEFAULT_HOTEL_SETTINGS } from "../../types/payments.ts";

describe("channelUtils", () => {
  it("round-trips RFC 5545 iCal export and import without leaking PII or echoing OTA blocks", () => {
    const ics = generateRoomIcalFeed({
      hotelName: "LuxeStay",
      roomId: "room-1",
      roomName: "Harbour View King Suite",
      blockedRanges: [
        {
          id: "bk-1",
          checkIn: "2026-12-10",
          checkOut: "2026-12-13",
          kind: "booking",
        },
        {
          id: "rb-maint",
          checkIn: "2026-12-15",
          checkOut: "2026-12-17",
          kind: "maintenance",
        },
        {
          id: "rb-ota",
          checkIn: "2026-12-20",
          checkOut: "2026-12-22",
          kind: "ota_sync",
        },
      ],
      now: new Date("2026-12-06T12:00:00Z"),
    });

    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, /DTSTART;VALUE=DATE:20261210/);
    assert.doesNotMatch(ics, /rb-ota/); // Never echo OTA blocks back

    const parsed = parseIcalEvents(ics);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].startDate, "2026-12-10");
    assert.equal(parsed[0].endDate, "2026-12-13");
    assert.equal(parsed[1].startDate, "2026-12-15");
    assert.equal(parsed[1].endDate, "2026-12-17");
  });

  it("unfolds folded iCal lines and ignores CANCELLED events", () => {
    const raw = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:airbnb-123",
      "DTSTART;VALUE=DATE:20261224",
      "DTEND;VALUE=DATE:20261227",
      "SUMMARY:Airbnb (Not ",
      " available)",
      "STATUS:CONFIRMED",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:airbnb-cancelled",
      "DTSTART:20261228T150000Z",
      "DTEND:20261230T110000Z",
      "SUMMARY:Cancelled Stay",
      "STATUS:CANCELLED",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const events = parseIcalEvents(raw);
    assert.equal(events.length, 1);
    assert.equal(events[0].uid, "airbnb-123");
    assert.equal(events[0].summary, "Airbnb (Not available)");
  });

  it("rejects SSRF targets (HTTP, localhost, RFC1918, cloud metadata, IPv4-mapped IPv6)", () => {
    assert.equal(validateExternalIcalUrl("http://airbnb.com/cal.ics").ok, false);
    assert.equal(validateExternalIcalUrl("https://localhost/cal.ics").ok, false);
    assert.equal(validateExternalIcalUrl("https://169.254.169.254/latest").ok, false);
    assert.equal(validateExternalIcalUrl("https://10.0.0.5/cal.ics").ok, false);
    assert.equal(validateExternalIcalUrl("https://user:pass@airbnb.com/c.ics").ok, false);
    assert.equal(validateExternalIcalUrl("https://www.airbnb.ca/calendar/ical/123.ics").ok, true);

    assert.equal(isPrivateOrReservedIp("127.0.0.1"), true);
    assert.equal(isPrivateOrReservedIp("169.254.169.254"), true);
    assert.equal(isPrivateOrReservedIp("192.168.1.10"), true);
    assert.equal(isPrivateOrReservedIp("172.20.0.1"), true);
    assert.equal(isPrivateOrReservedIp("::1"), true);
    assert.equal(isPrivateOrReservedIp("::ffff:127.0.0.1"), true);
    assert.equal(isPrivateOrReservedIp("fe80::1"), true);
    assert.equal(isPrivateOrReservedIp("8.8.8.8"), false);
  });

  it("generates escaped Google Hotel Center property list and ARI XML feeds", () => {
    const listXml = buildGoogleHotelListXml({
      settings: { ...DEFAULT_HOTEL_SETTINGS, hotel_name: "LuxeStay & Spa" },
      origin: "https://luxestay.ca",
    });
    assert.match(listXml, /<name>LuxeStay &amp; Spa<\/name>/);
    assert.match(listXml, /<component name="city">Vancouver<\/component>/);
    assert.match(listXml, /<country>CA<\/country>/);

    const ariXml = buildGoogleAvailabilityXml({
      settings: DEFAULT_HOTEL_SETTINGS,
      rooms: [
        {
          id: "r1",
          name: "Harbour Suite",
          price_per_night: 320,
          capacity: 4,
          max_adults: 3,
          min_nights: 2,
          blockedRanges: [
            {
              id: "b1",
              checkIn: "2026-12-10",
              checkOut: "2026-12-11",
              kind: "booking",
            },
          ],
        },
      ],
      startDate: "2026-12-10",
      horizonDays: 2,
    });

    assert.match(ariXml, /<Checkin>2026-12-10<\/Checkin>\n\s*<Nights>1<\/Nights>\n\s*<Inventory>0<\/Inventory>/);
    assert.match(ariXml, /<Checkin>2026-12-11<\/Checkin>\n\s*<Nights>1<\/Nights>\n\s*<Inventory>1<\/Inventory>/);
    assert.match(ariXml, /<Occupancy>3<\/Occupancy>/);
    assert.match(ariXml, /<MinStay>2<\/MinStay>/);
    assert.match(ariXml, /currency="CAD"/);
  });
});
