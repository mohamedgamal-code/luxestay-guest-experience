import {
  ACTIVE_OCCUPANCY_STATUS_SET,
  type BlockedDateRange,
  type RoomBlockType,
} from "../types/pms.ts";

export interface RawBookingRange {
  id: string;
  check_in: string;
  check_out: string;
  status: string;
}

export interface RawRoomBlockRange {
  id: string;
  start_date: string;
  end_date: string;
  block_type: RoomBlockType;
  reason?: string | null;
  channel_connection_id?: string | null;
}

/**
 * Half-open interval overlap check for [aStart, aEnd) and [bStart, bEnd).
 * Same-day checkout (aEnd === bStart) and check-in (bEnd === aStart) do NOT overlap.
 */
export function dateRangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  const s1 = aStart.slice(0, 10);
  const e1 = aEnd.slice(0, 10);
  const s2 = bStart.slice(0, 10);
  const e2 = bEnd.slice(0, 10);
  return s1 < e2 && e1 > s2;
}

/**
 * Merges active occupancy bookings (`confirmed`, `pending_payment`, `checked_in`)
 * and independent `room_blocks` into a normalized list of half-open blocked ranges.
 */
export function buildBlockedDateRanges(params: {
  bookings: RawBookingRange[];
  roomBlocks: RawRoomBlockRange[];
  ignoreChannelConnectionId?: string | null;
}): BlockedDateRange[] {
  const ranges: BlockedDateRange[] = [];

  for (const b of params.bookings) {
    if (!ACTIVE_OCCUPANCY_STATUS_SET.has(b.status)) continue;
    const checkIn = String(b.check_in).slice(0, 10);
    const checkOut = String(b.check_out).slice(0, 10);
    if (!checkIn || !checkOut || checkOut <= checkIn) continue;
    ranges.push({
      id: b.id,
      checkIn,
      checkOut,
      kind: "booking",
      status: b.status,
    });
  }

  for (const rb of params.roomBlocks) {
    if (
      params.ignoreChannelConnectionId &&
      rb.channel_connection_id === params.ignoreChannelConnectionId
    ) {
      continue;
    }
    const checkIn = String(rb.start_date).slice(0, 10);
    const checkOut = String(rb.end_date).slice(0, 10);
    if (!checkIn || !checkOut || checkOut <= checkIn) continue;
    ranges.push({
      id: rb.id,
      checkIn,
      checkOut,
      kind: rb.block_type,
      reason: rb.reason ?? undefined,
    });
  }

  return ranges.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
}

/**
 * Returns the first conflicting blocked range for [checkIn, checkOut), or null if available.
 */
export function findAvailabilityConflict(
  checkIn: string,
  checkOut: string,
  blockedRanges: BlockedDateRange[]
): BlockedDateRange | null {
  for (const range of blockedRanges) {
    if (dateRangesOverlap(checkIn, checkOut, range.checkIn, range.checkOut)) {
      return range;
    }
  }
  return null;
}

/**
 * Formats a user-facing availability conflict message without leaking private guest info.
 */
export function formatConflictMessage(conflict: BlockedDateRange): string {
  if (conflict.kind === "maintenance" || conflict.kind === "renovation") {
    return "This suite is scheduled for maintenance on one or more of your selected dates.";
  }
  if (conflict.kind === "owner_hold") {
    return "This suite is unavailable on one or more of your selected dates.";
  }
  return "This suite is already reserved for one or more of your selected dates.";
}
