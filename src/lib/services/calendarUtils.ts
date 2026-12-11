import type { BookingLifecycleStatus } from "../types/pms.ts";

/**
 * Valid front-desk lifecycle state transitions.
 */
const ALLOWED_TRANSITIONS: Record<string, ReadonlySet<BookingLifecycleStatus>> = {
  pending: new Set(["confirmed", "cancelled"]),
  pending_payment: new Set(["confirmed", "cancelled", "expired"]),
  confirmed: new Set(["checked_in", "no_show", "cancelled"]),
  checked_in: new Set(["checked_out"]),
  checked_out: new Set([]),
  no_show: new Set(["confirmed"]), // Allow desk reinstatement if guest arrives late
  cancelling: new Set(["confirmed", "cancelled"]), // Allow admin recovery if a refund timed out mid-cancel
  cancelled: new Set([]),
  expired: new Set([]),
  failed: new Set([]),
};

export function canTransitionBookingStatus(
  currentStatus: string,
  nextStatus: BookingLifecycleStatus
): boolean {
  const allowed = ALLOWED_TRANSITIONS[currentStatus];
  return Boolean(allowed && allowed.has(nextStatus));
}

/**
 * Adds `days` calendar days to a YYYY-MM-DD date string using UTC arithmetic (DST-safe).
 */
export function addIsoDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Returns whole calendar day difference (end - start) for YYYY-MM-DD dates.
 */
export function diffIsoDays(startIso: string, endIso: string): number {
  const [y1, m1, d1] = startIso.slice(0, 10).split("-").map(Number);
  const [y2, m2, d2] = endIso.slice(0, 10).split("-").map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

/**
 * Generates an array of `count` consecutive YYYY-MM-DD strings starting from `startIso`.
 */
export function buildDateRange(startIso: string, count: number): string[] {
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    dates.push(addIsoDays(startIso, i));
  }
  return dates;
}

export interface TimelineBarSpan {
  /** 0-indexed column where the clipped bar begins */
  startCol: number;
  /** Number of day columns covered by the clipped bar */
  colSpan: number;
  /** True if the stay/block started before the visible window */
  clippedLeft: boolean;
  /** True if the stay/block extends past the visible window */
  clippedRight: boolean;
}

/**
 * Computes clipped horizontal grid placement for a half-open [itemStart, itemEnd) range
 * inside a calendar viewport [windowStart, windowStart + windowDays).
 * Returns null if the item does not intersect the visible window.
 */
export function computeTimelineSpan(params: {
  itemStart: string;
  itemEnd: string;
  windowStart: string;
  windowDays: number;
}): TimelineBarSpan | null {
  const windowEnd = addIsoDays(params.windowStart, params.windowDays);
  const start = params.itemStart.slice(0, 10);
  const end = params.itemEnd.slice(0, 10);

  if (!start || !end || end <= start) return null;
  if (end <= params.windowStart || start >= windowEnd) return null;

  const clippedLeft = start < params.windowStart;
  const clippedRight = end > windowEnd;
  const visibleStart = clippedLeft ? params.windowStart : start;
  const visibleEnd = clippedRight ? windowEnd : end;

  const startCol = diffIsoDays(params.windowStart, visibleStart);
  const colSpan = Math.max(1, diffIsoDays(visibleStart, visibleEnd));

  return {
    startCol,
    colSpan,
    clippedLeft,
    clippedRight,
  };
}
