import crypto from "node:crypto";

export const MAX_GROUP_SUITES = 4;

const GROUP_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Generates an unambiguous group reservation code: GRP-PS-XXXXXX.
 */
export function generateGroupCode(): string {
  const bytes = crypto.randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += GROUP_CODE_ALPHABET[bytes[i] % GROUP_CODE_ALPHABET.length];
  }
  return `GRP-PS-${suffix}`;
}

export interface GroupAllocationInput {
  id: string;
  dueCents: number;
}

export interface GroupAllocationResult {
  id: string;
  allocatedCents: number;
}

/**
 * Allocates `totalPaidCents` proportionally across suites using the
 * largest-remainder (Hamilton) method so SUM(allocatedCents) === totalPaidCents
 * with zero penny drift.
 */
export function allocateGroupPaymentCents(
  items: GroupAllocationInput[],
  totalPaidCents: number
): GroupAllocationResult[] {
  if (items.length === 0) return [];
  const safeTotalPaid = Math.max(0, Math.round(totalPaidCents));
  const totalDue = items.reduce(
    (sum, item) => sum + Math.max(0, Math.round(item.dueCents)),
    0
  );

  if (safeTotalPaid === 0 || totalDue === 0) {
    return items.map((item) => ({ id: item.id, allocatedCents: 0 }));
  }

  // Exact match fast-path
  if (safeTotalPaid === totalDue) {
    return items.map((item) => ({
      id: item.id,
      allocatedCents: Math.max(0, Math.round(item.dueCents)),
    }));
  }

  const shares = items.map((item, index) => {
    const due = Math.max(0, Math.round(item.dueCents));
    const exact = (safeTotalPaid * due) / totalDue;
    const floored = Math.floor(exact);
    return {
      id: item.id,
      index,
      floored,
      remainder: exact - floored,
    };
  });

  const sumFloored = shares.reduce((sum, s) => sum + s.floored, 0);
  let remainingPennies = safeTotalPaid - sumFloored;

  // Distribute leftover pennies to suites with the largest fractional remainders
  const sortedByRemainder = [...shares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.index - b.index;
  });

  for (let i = 0; i < sortedByRemainder.length && remainingPennies > 0; i += 1) {
    sortedByRemainder[i].floored += 1;
    remainingPennies -= 1;
  }

  return shares.map((s) => ({
    id: s.id,
    allocatedCents: s.floored,
  }));
}

/**
 * Validates and deduplicates room IDs for a group reservation (2..MAX_GROUP_SUITES).
 */
export function validateGroupRoomIds(
  roomIds: string[],
  options?: { minSuites?: number; maxSuites?: number }
): { ok: true; roomIds: string[] } | { ok: false; error: string } {
  const minSuites = options?.minSuites ?? 2;
  const maxSuites = options?.maxSuites ?? MAX_GROUP_SUITES;
  const unique = Array.from(
    new Set(roomIds.map((id) => String(id || "").trim()).filter(Boolean))
  );

  if (unique.length < minSuites) {
    return {
      ok: false,
      error: `Please select at least ${minSuites} distinct suites for a group reservation.`,
    };
  }
  if (unique.length > maxSuites) {
    return {
      ok: false,
      error: `Online group checkout supports up to ${maxSuites} suites per transaction. For larger parties, please contact our concierge desk.`,
    };
  }
  return { ok: true, roomIds: unique };
}
