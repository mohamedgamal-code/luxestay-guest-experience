import { z } from "zod";

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export const ARRIVAL_TIME_OPTIONS = [
  "14:00 – 16:00 (Standard Check-in)",
  "16:00 – 18:00",
  "18:00 – 21:00",
  "After 21:00 (Late Arrival)",
  "Early Luggage Drop-Off (Before 14:00)",
] as const;

export const GuestDetailsSchema = z.object({
  guestName: z
    .string()
    .trim()
    .min(2, "Please enter the primary guest's full name.")
    .max(100, "Guest name is too long."),
  guestEmail: z
    .string()
    .trim()
    .email("Please enter a valid email address for your confirmation receipt.")
    .max(160),
  guestPhone: z
    .string()
    .trim()
    .min(7, "Please enter a valid mobile or contact phone number.")
    .max(30, "Phone number is too long."),
  adults: z.coerce.number().int().min(1).max(16).default(2),
  children: z.coerce.number().int().min(0).max(12).default(0),
  estimatedArrivalTime: z.string().trim().max(80).default(""),
  specialRequests: z.string().trim().max(600).default(""),
});

export type GuestDetailsInput = z.infer<typeof GuestDetailsSchema>;

export function normalizeGuestEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeConfirmationCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

/**
 * Formats a fallback confirmation code from a booking UUID for pre-migration records.
 */
export function fallbackConfirmationCode(bookingId: string): string {
  const clean = bookingId.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  return `PS-${clean.slice(0, 6) || "000000"}`;
}

/**
 * Generates a human-friendly, unambiguous reservation confirmation code (e.g. PS-7K4M92).
 */
export function generateConfirmationCode(randomBytesFn?: (len: number) => Uint8Array): string {
  const bytes = randomBytesFn
    ? randomBytesFn(6)
    : (() => {
        const arr = new Uint8Array(6);
        if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
          globalThis.crypto.getRandomValues(arr);
        } else {
          for (let i = 0; i < 6; i++) {
            arr[i] = Math.floor(Math.random() * 256);
          }
        }
        return arr;
      })();

  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `PS-${suffix}`;
}

/**
 * Checks whether a candidate booking matches a guest lookup by confirmation code + email.
 * Supports:
 * - Full confirmation code ("PS-7K4M92")
 * - Suffix without prefix ("7K4M92")
 * - Legacy 8-char UUID reference ("A1B2C3D4" or full UUID)
 */
export function bookingMatchesGuestLookup(params: {
  bookingId: string;
  confirmationCode?: string | null;
  bookingEmail?: string | null;
  inputCode: string;
  inputEmail: string;
}): boolean {
  const targetEmail = normalizeGuestEmail(params.bookingEmail ?? "");
  const queryEmail = normalizeGuestEmail(params.inputEmail);
  if (!targetEmail || !queryEmail || targetEmail !== queryEmail) {
    return false;
  }

  const normalizedInput = normalizeConfirmationCode(params.inputCode);
  if (!normalizedInput || normalizedInput.length < 6) {
    return false;
  }

  const storedCode = normalizeConfirmationCode(
    params.confirmationCode || fallbackConfirmationCode(params.bookingId)
  );
  const storedWithoutPrefix = storedCode.startsWith("PS-")
    ? storedCode.slice(3)
    : storedCode;

  const inputWithoutPrefix = normalizedInput.startsWith("PS-")
    ? normalizedInput.slice(3)
    : normalizedInput;

  if (
    normalizedInput === storedCode ||
    inputWithoutPrefix === storedWithoutPrefix
  ) {
    return true;
  }

  // Legacy 8-char UUID REF fallback strictly for pre-migration rows without a confirmation_code
  const upperId = params.bookingId.trim().toUpperCase();
  if (normalizedInput === upperId) {
    return true;
  }
  if (
    !params.confirmationCode &&
    normalizedInput.length === 8 &&
    upperId.startsWith(normalizedInput)
  ) {
    return true;
  }

  return false;
}

/**
 * Validates that requested adults & children fit the suite's occupancy limits.
 */
export function validateSuiteOccupancy(params: {
  adults: number;
  children: number;
  maxAdults: number;
  maxChildren: number;
  capacity: number;
}): { ok: true } | { ok: false; error: string } {
  const maxAdults = Math.max(1, Number(params.maxAdults || 2));
  const maxChildren = Math.max(0, Number(params.maxChildren || 0));
  const capacity = Math.max(maxAdults, Number(params.capacity || maxAdults + maxChildren));

  if (params.adults > maxAdults) {
    return {
      ok: false,
      error: `This suite accommodates up to ${maxAdults} adult${maxAdults === 1 ? "" : "s"}.`,
    };
  }
  if (params.children > maxChildren) {
    return {
      ok: false,
      error:
        maxChildren === 0
          ? "This suite is configured for adult guests only."
          : `This suite accommodates up to ${maxChildren} child${maxChildren === 1 ? "" : "ren"}.`,
    };
  }
  if (params.adults + params.children > capacity) {
    return {
      ok: false,
      error: `This suite has a maximum total occupancy of ${capacity} guests.`,
    };
  }

  return { ok: true };
}
