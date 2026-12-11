import { addIsoDays, buildDateRange } from "./calendarUtils.ts";
import { dateRangesOverlap } from "./availabilityUtils.ts";
import type { BlockedDateRange } from "../types/pms.ts";
import type { PublicHotelSettings } from "../types/payments.ts";

export interface IcalEventItem {
  uid: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD (exclusive, RFC 5545 VALUE=DATE)
  summary: string;
}

/**
 * Escapes RFC 5545 text property values.
 */
function escapeIcalText(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function toIcalDate(isoDate: string): string {
  return isoDate.slice(0, 10).replace(/-/g, "");
}

function toIcalUtcTimestamp(date: Date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/**
 * Generates an RFC 5545 VCALENDAR export feed for a single suite.
 * Never exports guest PII — only generic availability summary labels.
 */
export function generateRoomIcalFeed(params: {
  hotelName: string;
  roomId: string;
  roomName: string;
  blockedRanges: BlockedDateRange[];
  now?: Date;
}): string {
  const dtstamp = toIcalUtcTimestamp(params.now);
  const prodId = `-//${escapeIcalText(params.hotelName || "LuxeStay")}//Boutique PMS//EN`;
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${prodId}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcalText(`${params.hotelName} - ${params.roomName}`)}`,
  ];

  for (const range of params.blockedRanges) {
    // Do not echo back imported OTA blocks to avoid circular sync loops across OTAs
    if (range.kind === "ota_sync") continue;

    const summary =
      range.kind === "booking"
        ? `Reserved - ${params.hotelName}`
        : `Unavailable - ${params.hotelName}`;

    lines.push(
      "BEGIN:VEVENT",
      `UID:luxestay-${params.roomId}-${range.id}@luxestay.local`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${toIcalDate(range.checkIn)}`,
      `DTEND;VALUE=DATE:${toIcalDate(range.checkOut)}`,
      `SUMMARY:${escapeIcalText(summary)}`,
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

function parseIcalDateValue(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso) {
    return null;
  }
  return iso;
}

/**
 * Parses an RFC 5545 VCALENDAR payload into normalized half-open [startDate, endDate) events.
 * Handles line unfolding, VALUE=DATE and DATETIME values, skips CANCELLED events, and deduplicates UIDs.
 */
export function parseIcalEvents(rawIcs: string): IcalEventItem[] {
  // RFC 5545 Section 3.1 line unfolding: CRLF or LF followed by space/tab
  const unfolded = rawIcs.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  const eventsByUid = new Map<string, IcalEventItem>();
  let inEvent = false;
  let uid = "";
  let startRaw = "";
  let endRaw = "";
  let summary = "";
  let status = "";
  let anonymousCounter = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "BEGIN:VEVENT") {
      inEvent = true;
      uid = "";
      startRaw = "";
      endRaw = "";
      summary = "";
      status = "";
      continue;
    }

    if (trimmed === "END:VEVENT") {
      if (inEvent && status.toUpperCase() !== "CANCELLED") {
        const startDate = parseIcalDateValue(startRaw);
        let endDate = parseIcalDateValue(endRaw);
        if (startDate && !endDate) {
          endDate = addIsoDays(startDate, 1);
        }
        if (startDate && endDate && endDate > startDate) {
          const finalUid =
            uid || `anon-${startDate}-${endDate}-${++anonymousCounter}`;
          eventsByUid.set(finalUid, {
            uid: finalUid.slice(0, 200),
            startDate,
            endDate,
            summary: (summary || "External OTA Reservation").slice(0, 180),
          });
        }
      }
      inEvent = false;
      continue;
    }

    if (!inEvent) continue;

    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;

    const propHeader = trimmed.slice(0, colonIdx).toUpperCase();
    const propName = propHeader.split(";")[0];
    const value = trimmed.slice(colonIdx + 1);

    if (propName === "UID") uid = value.trim();
    else if (propName === "DTSTART") startRaw = value;
    else if (propName === "DTEND") endRaw = value;
    else if (propName === "SUMMARY") {
      summary = value
        .replace(/\\n/gi, " ")
        .replace(/\\,/g, ",")
        .replace(/\\;/g, ";")
        .replace(/\\\\/g, "\\")
        .trim();
    } else if (propName === "STATUS") status = value.trim();
  }

  return Array.from(eventsByUid.values()).sort((a, b) =>
    a.startDate.localeCompare(b.startDate)
  );
}

/**
 * Checks whether an IPv4 or IPv6 literal is loopback, private (RFC 1918),
 * link-local (including cloud metadata 169.254.169.254), CGNAT, multicast, or unspecified.
 */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses (e.g., ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (ip.startsWith("::ffff:")) {
    const tail = ip.slice(7);
    if (tail.includes(".")) {
      return isPrivateOrReservedIp(tail);
    }
    const hexParts = tail.split(":");
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateOrReservedIp(ipv4);
      }
    }
    return true;
  }

  // IPv4
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const octets = ip.split(".").map(Number);
    if (octets.some((o) => Number.isNaN(o) || o < 0 || o > 255)) return true;
    const [a, b] = octets;

    if (a === 0) return true; // 0.0.0.0/8 unspecified
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  // IPv6
  if (ip === "::" || ip === "::1") return true; // unspecified / loopback
  if (ip.startsWith("fc") || ip.startsWith("fd")) return true; // fc00::/7 unique local
  if (
    ip.startsWith("fe8") ||
    ip.startsWith("fe9") ||
    ip.startsWith("fea") ||
    ip.startsWith("feb")
  ) {
    return true; // fe80::/10 link-local
  }
  if (ip.startsWith("ff")) return true; // multicast

  return false;
}

const FORBIDDEN_HOST_SUFFIXES = [
  "localhost",
  ".localhost",
  ".local",
  ".internal",
  ".lan",
  ".home",
  ".corp",
];

/**
 * Validates an outbound external .ics URL against SSRF rules before DNS resolution.
 */
export function validateExternalIcalUrl(
  rawUrl: string
): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Enter a valid HTTPS iCalendar (.ics) URL." };
  }

  if (parsed.protocol !== "https:") {
    return {
      ok: false,
      error: "Only HTTPS iCalendar (.ics) URLs are allowed for security.",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: "Embedded URL credentials are not permitted.",
    };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !hostname ||
    FORBIDDEN_HOST_SUFFIXES.some(
      (s) => hostname === s || hostname.endsWith(s)
    )
  ) {
    return {
      ok: false,
      error: "Local or internal hostnames are not permitted.",
    };
  }

  if (isPrivateOrReservedIp(hostname)) {
    return {
      ok: false,
      error: "Private, loopback, or reserved IP addresses are not permitted.",
    };
  }

  return { ok: true, url: parsed };
}

/**
 * Escapes XML special characters safely.
 */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Generates Google Hotel Center Property List XML (<listings>).
 */
export function buildGoogleHotelListXml(params: {
  settings: PublicHotelSettings;
  origin: string;
  propertyId?: string;
}): string {
  const propId = params.propertyId || "pender-and-silk-vancouver-01";
  const nowIso = new Date().toISOString();
  const addressParts = params.settings.contact_address
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const hasStreet = addressParts.length >= 3 && /^\d/.test(addressParts[0]);
  const street = hasStreet ? addressParts[0] : "";
  const city = hasStreet
    ? addressParts[1] || "Vancouver"
    : addressParts[0] || "Vancouver";
  const rawProvince = hasStreet
    ? addressParts[2] || "BC"
    : addressParts[1] || "BC";
  const province = rawProvince.split(/\s+/)[0] || "BC";

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<listings xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    "  <language>en</language>",
    "  <listing>",
    `    <id>${escapeXml(propId)}</id>`,
    `    <name>${escapeXml(params.settings.hotel_name)}</name>`,
    '    <address format="structured">',
    ...(street
      ? [`      <component name="addr1">${escapeXml(street)}</component>`]
      : []),
    `      <component name="city">${escapeXml(city)}</component>`,
    `      <component name="province">${escapeXml(province)}</component>`,
    "    </address>",
    "    <country>CA</country>",
    `    <phone type="main">${escapeXml(params.settings.contact_phone)}</phone>`,
    "    <category>Boutique Hotel</category>",
    "    <content>",
    "      <text type=\"description\">",
    `        <body language="en">${escapeXml(params.settings.hotel_tagline)}</body>`,
    "      </text>",
    `      <attributes><website>${escapeXml(params.origin)}</website></attributes>`,
    "    </content>",
    `    <updated>${escapeXml(nowIso)}</updated>`,
    "  </listing>",
    "</listings>",
    "",
  ].join("\n");
}

export interface GoogleAriRoomInput {
  id: string;
  name: string;
  price_per_night: number;
  capacity?: number;
  max_adults?: number;
  min_nights?: number;
  max_nights?: number;
  blockedRanges: BlockedDateRange[];
}

/**
 * Generates Google Hotel Center ARI (Availability, Rates & Inventory) Transaction XML.
 */
export function buildGoogleAvailabilityXml(params: {
  settings: PublicHotelSettings;
  rooms: GoogleAriRoomInput[];
  startDate: string;
  horizonDays: number;
  propertyId?: string;
}): string {
  const propId = params.propertyId || "luxestay-vancouver-01";
  const timestamp = new Date().toISOString();
  const currency = (params.settings.currency || "CAD").toUpperCase();
  const safeHorizon = Math.max(1, Math.min(365, params.horizonDays));
  const dates = buildDateRange(params.startDate, safeHorizon);

  const activeTaxRate = params.settings.tax_and_fee_items
    .filter((i) => i.active)
    .reduce((sum, i) => sum + i.rate, 0);

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<transaction timestamp="${escapeXml(timestamp)}" id="luxestay-ari-${escapeXml(params.startDate)}">`,
  ];

  for (const room of params.rooms) {
    const inclusiveNightly = Number(room.price_per_night);
    const baseNightly =
      activeTaxRate > 0 ? inclusiveNightly / (1 + activeTaxRate) : inclusiveNightly;
    const taxNightly = Math.max(0, inclusiveNightly - baseNightly);
    const occupancy = Math.max(
      1,
      Number(room.max_adults || room.capacity || 2)
    );
    const minNights = Math.max(1, Number(room.min_nights || 1));

    for (const checkIn of dates) {
      const checkOut = addIsoDays(checkIn, 1);
      const blocked = room.blockedRanges.some((r) =>
        dateRangesOverlap(checkIn, checkOut, r.checkIn, r.checkOut)
      );

      lines.push(
        "  <Result>",
        `    <Property>${escapeXml(propId)}</Property>`,
        `    <RoomID>${escapeXml(room.id)}</RoomID>`,
        `    <RoomName>${escapeXml(room.name)}</RoomName>`,
        `    <Checkin>${escapeXml(checkIn)}</Checkin>`,
        "    <Nights>1</Nights>",
        `    <Inventory>${blocked ? 0 : 1}</Inventory>`,
        `    <Baserate currency="${escapeXml(currency)}">${baseNightly.toFixed(2)}</Baserate>`,
        `    <Tax currency="${escapeXml(currency)}">${taxNightly.toFixed(2)}</Tax>`,
        `    <OtherFees currency="${escapeXml(currency)}">0.00</OtherFees>`,
        `    <Occupancy>${occupancy}</Occupancy>`,
        ...(minNights > 1 ? [`    <MinStay>${minNights}</MinStay>`] : []),
        "  </Result>"
      );
    }
  }

  lines.push("</transaction>", "");
  return lines.join("\n");
}
