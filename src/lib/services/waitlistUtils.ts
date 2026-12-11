import type { WaitlistStatus } from "../types/operations.ts";

export interface RawWaitlistEntry {
  id: string;
  room_id: string;
  guest_name: string;
  guest_email: string;
  check_in: string;
  check_out: string;
  status: WaitlistStatus | string;
  notified_at?: string | null;
  created_at: string;
}

export function normalizeWaitlistEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Half-open interval overlap check: [startA, endA) overlaps [startB, endB).
 */
export function dateRangesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const a1 = startA.slice(0, 10);
  const a2 = endA.slice(0, 10);
  const b1 = startB.slice(0, 10);
  const b2 = endB.slice(0, 10);
  return a1 < b2 && a2 > b1;
}

/**
 * Filters active waitlist entries for `roomId` whose requested dates overlap
 * the newly freed `[freedCheckIn, freedCheckOut)` range and are still in the
 * future (`check_in >= todayStr`), sorted FIFO (`created_at ASC`) so callers
 * can notify one guest at a time and prevent checkout stampedes.
 */
export function selectOrderedWaitlistCandidates(params: {
  entries: RawWaitlistEntry[];
  roomId: string;
  freedCheckIn: string;
  freedCheckOut: string;
  todayStr: string;
}): RawWaitlistEntry[] {
  const { entries, roomId, freedCheckIn, freedCheckOut, todayStr } = params;
  const today = todayStr.slice(0, 10);

  return entries
    .filter((entry) => {
      if (String(entry.room_id) !== String(roomId)) return false;
      if (String(entry.status) !== "active") return false;
      const ci = String(entry.check_in).slice(0, 10);
      const co = String(entry.check_out).slice(0, 10);
      if (ci < today || co <= ci) return false;
      return dateRangesOverlap(ci, co, freedCheckIn, freedCheckOut);
    })
    .sort((a, b) => {
      const tA = Date.parse(a.created_at) || 0;
      const tB = Date.parse(b.created_at) || 0;
      if (tA !== tB) return tA - tB;
      return String(a.id).localeCompare(String(b.id));
    });
}
