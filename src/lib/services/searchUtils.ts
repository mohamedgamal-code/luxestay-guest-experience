import { addIsoDays, diffIsoDays } from "./calendarUtils.ts";
import { findAvailabilityConflict } from "./availabilityUtils.ts";
import type { BlockedDateRange } from "../types/pms.ts";
import type { SuiteRecord } from "../types/rooms.ts";

export interface SimpleBlockedRange {
  checkIn: string;
  checkOut: string;
  kind?: string;
}

export type SuiteSortOption =
  | "recommended"
  | "price_asc"
  | "price_desc"
  | "size_desc";

export interface SuiteFilterCriteria {
  adults?: number;
  children?: number;
  category?: string;
  viewType?: string;
  petFriendly?: boolean;
  accessible?: boolean;
  availableOnly?: boolean;
  sort?: SuiteSortOption;
}

export interface SearchableSuiteResult extends SuiteRecord {
  available?: boolean;
  unavailableReason?: string | null;
  stayNights?: number;
  stayTotalDollars?: number | null;
}

/**
 * Returns today's date in YYYY-MM-DD using local calendar date components
 * (safe for browser UI pickers without UTC timezone day-shift bugs).
 */
export function getLocalTodayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Returns true if the night of `isoDate` (i.e. [isoDate, isoDate + 1 day)) is blocked.
 * Half-open semantics mean a booking's checkout date is NOT a blocked night,
 * allowing same-day turnover.
 */
export function isNightBlocked(
  isoDate: string,
  blockedRanges: SimpleBlockedRange[]
): boolean {
  for (const r of blockedRanges) {
    if (isoDate >= r.checkIn && isoDate < r.checkOut) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the earliest blocked checkIn date strictly after `checkIn`, which acts as
 * the furthest permissible checkout date for a stay starting on `checkIn`.
 */
export function findNextBlockedStartAfter(
  checkIn: string,
  blockedRanges: SimpleBlockedRange[]
): string | null {
  let earliest: string | null = null;
  for (const r of blockedRanges) {
    if (r.checkIn > checkIn) {
      if (!earliest || r.checkIn < earliest) {
        earliest = r.checkIn;
      }
    }
  }
  return earliest;
}

/**
 * Checks whether `candidateCheckOut` is a valid check-out date for a stay starting
 * on `checkIn`, honoring half-open turnover (checking out on the morning another
 * booking checks in is allowed) and per-suite `maxNights`.
 */
export function isCheckoutDateAllowed(params: {
  checkIn: string;
  candidateCheckOut: string;
  blockedRanges: SimpleBlockedRange[];
  maxNights?: number;
}): boolean {
  const { checkIn, candidateCheckOut, blockedRanges, maxNights = 60 } = params;
  if (!checkIn || !candidateCheckOut || candidateCheckOut <= checkIn) {
    return false;
  }
  const nights = diffIsoDays(checkIn, candidateCheckOut);
  if (nights < 1 || nights > maxNights) {
    return false;
  }
  const normalized: BlockedDateRange[] = blockedRanges.map((r, i) => ({
    id: `r-${i}`,
    checkIn: r.checkIn,
    checkOut: r.checkOut,
    kind: "booking",
  }));
  return (
    findAvailabilityConflict(checkIn, candidateCheckOut, normalized) === null
  );
}

/**
 * Builds a Sun–Sat calendar grid for a given year & 0-indexed month (0 = Jan).
 * Leading empty cells are `null`; valid dates are `YYYY-MM-DD` strings.
 */
export function buildMonthCalendarDays(
  year: number,
  monthIndex: number
): Array<string | null> {
  const firstDayUtc = new Date(Date.UTC(year, monthIndex, 1));
  const startWeekday = firstDayUtc.getUTCDay(); // 0 (Sun) .. 6 (Sat)
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  const cells: Array<string | null> = [];
  for (let i = 0; i < startWeekday; i++) {
    cells.push(null);
  }
  const monthStr = String(monthIndex + 1).padStart(2, "0");
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(`${year}-${monthStr}-${String(day).padStart(2, "0")}`);
  }
  return cells;
}

/**
 * Formats an ISO date ("2026-12-10") as a concise readable label ("Dec 10").
 */
export function formatShortDisplayDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const dt = new Date(`${isoDate}T12:00:00Z`);
  return dt.toLocaleDateString("en-CA", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Filters and sorts suites by occupancy, category, view, pet/accessibility flags,
 * availability, and chosen sort order.
 */
export function filterAndSortSuites<T extends SearchableSuiteResult>(
  suites: T[],
  criteria: SuiteFilterCriteria
): T[] {
  const adults = Math.max(1, Number(criteria.adults ?? 1) || 1);
  const children = Math.max(0, Number(criteria.children ?? 0) || 0);
  const totalGuests = adults + children;

  const filtered = suites.filter((s) => {
    if (s.max_adults < adults) return false;
    if (children > 0 && s.max_children < children) return false;
    if (s.capacity < totalGuests) return false;

    if (
      criteria.category &&
      criteria.category !== "all" &&
      s.category.toLowerCase() !== criteria.category.toLowerCase()
    ) {
      return false;
    }

    if (
      criteria.viewType &&
      criteria.viewType !== "all" &&
      s.view_type.toLowerCase() !== criteria.viewType.toLowerCase()
    ) {
      return false;
    }

    if (criteria.petFriendly && !s.pet_friendly) return false;
    if (criteria.accessible && !s.accessible) return false;
    if (criteria.availableOnly && s.available === false) return false;

    return true;
  });

  const sort = criteria.sort ?? "recommended";
  return [...filtered].sort((a, b) => {
    // Always float available suites ahead of unavailable suites when availability is evaluated
    const aAvail = a.available === false ? 1 : 0;
    const bAvail = b.available === false ? 1 : 0;
    if (aAvail !== bAvail) return aAvail - bAvail;

    if (sort === "price_asc") {
      return a.price_per_night - b.price_per_night;
    }
    if (sort === "price_desc") {
      return b.price_per_night - a.price_per_night;
    }
    if (sort === "size_desc") {
      return b.size_sqft - a.size_sqft;
    }
    if (a.sort_order !== b.sort_order) {
      return a.sort_order - b.sort_order;
    }
    return b.created_at.localeCompare(a.created_at);
  });
}

/**
 * Returns default next-day check-out suggestion when user picks a check-in date.
 */
export function suggestCheckOutDate(checkIn: string, minNights = 1): string {
  return addIsoDays(checkIn, Math.max(1, minNights));
}
