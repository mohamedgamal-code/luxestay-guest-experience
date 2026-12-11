import { addIsoDays, buildDateRange, diffIsoDays } from "./calendarUtils.ts";
import type { PricingLineItem } from "../types/payments.ts";
import type {
  BookingSourceRecord,
  RoomBlockRecord,
} from "../types/pms.ts";

export interface ReportRoomInput {
  id: string;
  name: string;
  category: string;
  price_per_night: number;
}

export interface ReportBookingInput {
  id: string;
  room_id: string;
  room_name: string;
  guest_name: string;
  guest_email: string;
  check_in: string;
  check_out: string;
  nights: number;
  status: string;
  payment_status: string;
  currency: string;
  subtotal_cents: number;
  tax_cents: number;
  fee_cents: number;
  amount_total_cents: number;
  amount_paid_cents: number;
  amount_refunded_cents: number;
  pricing_breakdown: PricingLineItem[];
  booking_source_id: string;
  business_source_note: string;
  created_at: string;
}

export interface TaxRemittanceRow {
  id: string;
  name: string;
  kind: "tax" | "fee";
  rate?: number;
  amountCents: number;
  bookingCount: number;
}

export interface SourceAttributionRow {
  sourceId: string;
  code: string;
  name: string;
  category: string;
  colorHex: string;
  commissionRate: number;
  bookingCount: number;
  occupiedNights: number;
  roomSubtotalCents: number;
  grossRevenueCents: number;
  estimatedCommissionCents: number;
  netRevenueCents: number;
  revenueSharePct: number;
}

export interface SuitePerformanceRow {
  roomId: string;
  roomName: string;
  category: string;
  totalNights: number;
  outOfOrderNights: number;
  sellableNights: number;
  occupiedNights: number;
  occupancyRate: number;
  roomSubtotalCents: number;
  grossRevenueCents: number;
  adrCents: number;
  revparCents: number;
}

export interface DailyTrendPoint {
  date: string;
  occupiedRooms: number;
  sellableRooms: number;
  occupancyRate: number;
  roomRevenueCents: number;
}

export interface HotelReportSummary {
  fromDate: string;
  toDate: string;
  windowDays: number;
  currency: string;
  totalRoomNights: number;
  outOfOrderNights: number;
  sellableRoomNights: number;
  occupiedRoomNights: number;
  occupancyRate: number;
  adrCents: number;
  revparCents: number;
  roomSubtotalCents: number;
  taxCents: number;
  feeCents: number;
  grossRevenueCents: number;
  collectedCents: number;
  refundedCents: number;
  netCollectedCents: number;
  outstandingBalanceCents: number;
  totalBookings: number;
  activeOrCompletedBookings: number;
  cancelledBookings: number;
  noShowBookings: number;
  cancellationRate: number;
  noShowRate: number;
  taxRemittance: TaxRemittanceRow[];
  sourceAttribution: SourceAttributionRow[];
  suitePerformance: SuitePerformanceRow[];
  dailyTrend: DailyTrendPoint[];
  windowBookings: Array<
    ReportBookingInput & {
      overlapNights: number;
      sourceName: string;
      proRatedGrossCents: number;
      proRatedSubtotalCents: number;
    }
  >;
}

const REVENUE_OCCUPANCY_STATUSES = new Set([
  "confirmed",
  "checked_in",
  "checked_out",
]);

const OUT_OF_ORDER_BLOCK_TYPES = new Set(["maintenance", "renovation"]);

/**
 * Computes the number of overlapping nights between two half-open intervals
 * [aStart, aEnd) and [bStart, bEnd).
 */
export function countOverlapNights(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): number {
  const start = aStart > bStart ? aStart : bStart;
  const end = aEnd < bEnd ? aEnd : bEnd;
  if (end <= start) return 0;
  return diffIsoDays(start, end);
}

/**
 * Computes full hospitality KPIs, tax remittance totals, source attribution,
 * per-suite performance, and daily occupancy trend over inclusive [fromDate, toDate].
 */
export function computeHotelReport(params: {
  fromDate: string;
  toDate: string;
  currency: string;
  rooms: ReportRoomInput[];
  bookings: ReportBookingInput[];
  blocks: RoomBlockRecord[];
  sources: BookingSourceRecord[];
  sourceFilterId?: string | null;
}): HotelReportSummary {
  const fromDate = params.fromDate.slice(0, 10);
  const toDate = params.toDate.slice(0, 10);
  const safeToDate = toDate >= fromDate ? toDate : fromDate;
  const windowEndExclusive = addIsoDays(safeToDate, 1);
  const windowDays = Math.max(1, diffIsoDays(fromDate, windowEndExclusive));
  const dates = buildDateRange(fromDate, windowDays);

  const sourceMap = new Map(params.sources.map((s) => [s.id, s]));
  const fallbackSource = params.sources[0] ?? {
    id: "direct_web",
    code: "direct_web",
    name: "Direct Website",
    category: "direct" as const,
    commission_rate: 0,
    color_hex: "#d97706",
    is_active: true,
  };

  // Deduplicate out-of-order nights per (room_id, date) for maintenance & renovation blocks
  const outOfOrderByRoom = new Map<string, Set<string>>();
  for (const r of params.rooms) {
    outOfOrderByRoom.set(r.id, new Set<string>());
  }
  for (const bl of params.blocks) {
    if (!OUT_OF_ORDER_BLOCK_TYPES.has(bl.block_type)) continue;
    const roomSet = outOfOrderByRoom.get(bl.room_id);
    if (!roomSet) continue;
    const s = bl.start_date.slice(0, 10);
    const e = bl.end_date.slice(0, 10);
    const overlapStart = s > fromDate ? s : fromDate;
    const overlapEnd = e < windowEndExclusive ? e : windowEndExclusive;
    if (overlapEnd <= overlapStart) continue;
    const nights = diffIsoDays(overlapStart, overlapEnd);
    for (let i = 0; i < nights; i++) {
      roomSet.add(addIsoDays(overlapStart, i));
    }
  }

  let outOfOrderNights = 0;
  for (const set of outOfOrderByRoom.values()) {
    outOfOrderNights += set.size;
  }

  const totalRoomNights = params.rooms.length * windowDays;
  const sellableRoomNights = Math.max(0, totalRoomNights - outOfOrderNights);

  // Filter bookings intersecting [fromDate, windowEndExclusive)
  const filteredBookings = params.bookings.filter((b) => {
    if (params.sourceFilterId && params.sourceFilterId !== "all") {
      if (b.booking_source_id !== params.sourceFilterId) return false;
    }
    const checkIn = b.check_in.slice(0, 10);
    const checkOut = b.check_out.slice(0, 10);
    return countOverlapNights(checkIn, checkOut, fromDate, windowEndExclusive) > 0;
  });

  // Per-day accumulators
  const dailyMap = new Map<
    string,
    { occupied: number; roomRevenueCents: number }
  >();
  for (const d of dates) {
    dailyMap.set(d, { occupied: 0, roomRevenueCents: 0 });
  }

  // Per-suite accumulators
  const suiteAcc = new Map<
    string,
    {
      occupiedNights: number;
      roomSubtotalCents: number;
      grossRevenueCents: number;
    }
  >();
  for (const r of params.rooms) {
    suiteAcc.set(r.id, {
      occupiedNights: 0,
      roomSubtotalCents: 0,
      grossRevenueCents: 0,
    });
  }

  // Per-source accumulators
  const sourceAcc = new Map<
    string,
    {
      bookingCount: number;
      occupiedNights: number;
      roomSubtotalCents: number;
      grossRevenueCents: number;
    }
  >();

  // Tax/Fee remittance accumulators
  const taxMap = new Map<
    string,
    {
      id: string;
      name: string;
      kind: "tax" | "fee";
      rate?: number;
      amountCents: number;
      bookingIds: Set<string>;
    }
  >();

  let occupiedRoomNights = 0;
  let roomSubtotalCents = 0;
  let taxCents = 0;
  let feeCents = 0;
  let grossRevenueCents = 0;
  let collectedCents = 0;
  let refundedCents = 0;
  let outstandingBalanceCents = 0;

  let activeOrCompletedBookings = 0;
  let cancelledBookings = 0;
  let noShowBookings = 0;

  const windowBookings: HotelReportSummary["windowBookings"] = [];

  for (const b of filteredBookings) {
    const checkIn = b.check_in.slice(0, 10);
    const checkOut = b.check_out.slice(0, 10);
    const totalNights = Math.max(1, b.nights || diffIsoDays(checkIn, checkOut));
    const overlapNights = countOverlapNights(
      checkIn,
      checkOut,
      fromDate,
      windowEndExclusive
    );
    const ratio = overlapNights / totalNights;

    const src = sourceMap.get(b.booking_source_id) ?? fallbackSource;

    const proGross = Math.round(b.amount_total_cents * ratio);
    const proSubtotal = Math.round(
      (b.subtotal_cents > 0 ? b.subtotal_cents : b.amount_total_cents) * ratio
    );
    const proTax = Math.round(b.tax_cents * ratio);
    const proFee = Math.round(b.fee_cents * ratio);
    const proPaid = Math.round(b.amount_paid_cents * ratio);
    const proRefunded = Math.round(b.amount_refunded_cents * ratio);

    windowBookings.push({
      ...b,
      overlapNights,
      sourceName: src.name,
      proRatedGrossCents: proGross,
      proRatedSubtotalCents: proSubtotal,
    });

    if (b.status === "cancelled") {
      cancelledBookings++;
      collectedCents += proPaid;
      refundedCents += proRefunded;
      continue;
    }

    if (b.status === "no_show") {
      noShowBookings++;
      // Retained deposit counts toward collected cash
      collectedCents += proPaid;
      refundedCents += proRefunded;
      continue;
    }

    if (!REVENUE_OCCUPANCY_STATUSES.has(b.status)) {
      continue;
    }

    activeOrCompletedBookings++;
    occupiedRoomNights += overlapNights;
    roomSubtotalCents += proSubtotal;
    taxCents += proTax;
    feeCents += proFee;
    grossRevenueCents += proGross;
    collectedCents += proPaid;
    refundedCents += proRefunded;
    outstandingBalanceCents += Math.max(0, proGross - proPaid);

    // Suite breakdown
    const sAcc = suiteAcc.get(b.room_id);
    if (sAcc) {
      sAcc.occupiedNights += overlapNights;
      sAcc.roomSubtotalCents += proSubtotal;
      sAcc.grossRevenueCents += proGross;
    }

    // Source breakdown
    const curSrc = sourceAcc.get(src.id) ?? {
      bookingCount: 0,
      occupiedNights: 0,
      roomSubtotalCents: 0,
      grossRevenueCents: 0,
    };
    curSrc.bookingCount += 1;
    curSrc.occupiedNights += overlapNights;
    curSrc.roomSubtotalCents += proSubtotal;
    curSrc.grossRevenueCents += proGross;
    sourceAcc.set(src.id, curSrc);

    // Tax & Fee itemized remittance
    const breakdownItems = Array.isArray(b.pricing_breakdown)
      ? b.pricing_breakdown.filter(
          (item) => item.kind === "tax" || item.kind === "fee"
        )
      : [];

    if (breakdownItems.length > 0) {
      for (const item of breakdownItems) {
        const key = `${item.kind}:${item.id}:${item.name}`;
        const existing = taxMap.get(key) ?? {
          id: item.id,
          name: item.name,
          kind: item.kind as "tax" | "fee",
          rate: item.rate,
          amountCents: 0,
          bookingIds: new Set<string>(),
        };
        existing.amountCents += Math.round(Number(item.amountCents || 0) * ratio);
        existing.bookingIds.add(b.id);
        taxMap.set(key, existing);
      }
    } else if (proTax > 0 || proFee > 0) {
      if (proTax > 0) {
        const key = "tax:general:Taxes";
        const existing = taxMap.get(key) ?? {
          id: "general",
          name: "Taxes",
          kind: "tax" as const,
          amountCents: 0,
          bookingIds: new Set<string>(),
        };
        existing.amountCents += proTax;
        existing.bookingIds.add(b.id);
        taxMap.set(key, existing);
      }
      if (proFee > 0) {
        const key = "fee:general:Fees";
        const existing = taxMap.get(key) ?? {
          id: "general",
          name: "Fees",
          kind: "fee" as const,
          amountCents: 0,
          bookingIds: new Set<string>(),
        };
        existing.amountCents += proFee;
        existing.bookingIds.add(b.id);
        taxMap.set(key, existing);
      }
    }

    // Daily trend accumulation
    const overlapStart = checkIn > fromDate ? checkIn : fromDate;
    const perNightRoomCents = Math.round(
      (b.subtotal_cents > 0 ? b.subtotal_cents : b.amount_total_cents) /
        totalNights
    );
    for (let i = 0; i < overlapNights; i++) {
      const dayIso = addIsoDays(overlapStart, i);
      const dayEntry = dailyMap.get(dayIso);
      if (dayEntry) {
        dayEntry.occupied += 1;
        dayEntry.roomRevenueCents += perNightRoomCents;
      }
    }
  }

  const denominatorBookings =
    activeOrCompletedBookings + cancelledBookings + noShowBookings;

  const occupancyRate =
    sellableRoomNights > 0 ? occupiedRoomNights / sellableRoomNights : 0;
  const adrCents =
    occupiedRoomNights > 0
      ? Math.round(roomSubtotalCents / occupiedRoomNights)
      : 0;
  const revparCents =
    sellableRoomNights > 0
      ? Math.round(roomSubtotalCents / sellableRoomNights)
      : 0;

  const taxRemittance: TaxRemittanceRow[] = Array.from(taxMap.values())
    .map((t) => ({
      id: t.id,
      name: t.name,
      kind: t.kind,
      rate: t.rate,
      amountCents: t.amountCents,
      bookingCount: t.bookingIds.size,
    }))
    .sort((a, b) => b.amountCents - a.amountCents);

  const sourceAttribution: SourceAttributionRow[] = Array.from(
    sourceAcc.entries()
  )
    .map(([sourceId, acc]) => {
      const src = sourceMap.get(sourceId) ?? fallbackSource;
      const commissionRate = Number(src.commission_rate || 0);
      const estimatedCommissionCents = Math.round(
        acc.roomSubtotalCents * commissionRate
      );
      return {
        sourceId,
        code: src.code,
        name: src.name,
        category: src.category,
        colorHex: src.color_hex,
        commissionRate,
        bookingCount: acc.bookingCount,
        occupiedNights: acc.occupiedNights,
        roomSubtotalCents: acc.roomSubtotalCents,
        grossRevenueCents: acc.grossRevenueCents,
        estimatedCommissionCents,
        netRevenueCents: acc.grossRevenueCents - estimatedCommissionCents,
        revenueSharePct:
          grossRevenueCents > 0
            ? (acc.grossRevenueCents / grossRevenueCents) * 100
            : 0,
      };
    })
    .sort((a, b) => b.grossRevenueCents - a.grossRevenueCents);

  const suitePerformance: SuitePerformanceRow[] = params.rooms
    .map((r) => {
      const ooo = outOfOrderByRoom.get(r.id)?.size ?? 0;
      const sellable = Math.max(0, windowDays - ooo);
      const acc = suiteAcc.get(r.id) ?? {
        occupiedNights: 0,
        roomSubtotalCents: 0,
        grossRevenueCents: 0,
      };
      return {
        roomId: r.id,
        roomName: r.name,
        category: r.category,
        totalNights: windowDays,
        outOfOrderNights: ooo,
        sellableNights: sellable,
        occupiedNights: acc.occupiedNights,
        occupancyRate: sellable > 0 ? acc.occupiedNights / sellable : 0,
        roomSubtotalCents: acc.roomSubtotalCents,
        grossRevenueCents: acc.grossRevenueCents,
        adrCents:
          acc.occupiedNights > 0
            ? Math.round(acc.roomSubtotalCents / acc.occupiedNights)
            : 0,
        revparCents:
          sellable > 0 ? Math.round(acc.roomSubtotalCents / sellable) : 0,
      };
    })
    .sort((a, b) => b.grossRevenueCents - a.grossRevenueCents);

  const dailyTrend: DailyTrendPoint[] = dates.map((d) => {
    let oooToday = 0;
    for (const set of outOfOrderByRoom.values()) {
      if (set.has(d)) oooToday++;
    }
    const sellableRooms = Math.max(0, params.rooms.length - oooToday);
    const entry = dailyMap.get(d) ?? { occupied: 0, roomRevenueCents: 0 };
    return {
      date: d,
      occupiedRooms: entry.occupied,
      sellableRooms,
      occupancyRate: sellableRooms > 0 ? entry.occupied / sellableRooms : 0,
      roomRevenueCents: entry.roomRevenueCents,
    };
  });

  return {
    fromDate,
    toDate: safeToDate,
    windowDays,
    currency: params.currency,
    totalRoomNights,
    outOfOrderNights,
    sellableRoomNights,
    occupiedRoomNights,
    occupancyRate,
    adrCents,
    revparCents,
    roomSubtotalCents,
    taxCents,
    feeCents,
    grossRevenueCents,
    collectedCents,
    refundedCents,
    netCollectedCents: Math.max(0, collectedCents - refundedCents),
    outstandingBalanceCents,
    totalBookings: denominatorBookings,
    activeOrCompletedBookings,
    cancelledBookings,
    noShowBookings,
    cancellationRate:
      denominatorBookings > 0 ? cancelledBookings / denominatorBookings : 0,
    noShowRate:
      denominatorBookings > 0 ? noShowBookings / denominatorBookings : 0,
    taxRemittance,
    sourceAttribution,
    suitePerformance,
    dailyTrend,
    windowBookings,
  };
}

/**
 * Sanitizes a single CSV cell against spreadsheet formula injection (=, +, -, @, tab, CR)
 * and properly escapes RFC 4180 quotes/commas/newlines.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function buildCsv(
  headers: string[],
  rows: Array<Array<unknown>>
): string {
  const lines = [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
}
