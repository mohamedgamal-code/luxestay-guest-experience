import "server-only";

import crypto from "node:crypto";
import { isLocalDevMode } from "@/lib/localDevMode";
import { normalizeGuestEmail } from "@/lib/services/guestBookingUtils";

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

let warnedServiceKeyFallback = false;

function getGuestTokenSecret(): Buffer {
  const dedicated = process.env.GUEST_TOKEN_SECRET?.trim();
  if (dedicated) {
    return crypto
      .createHash("sha256")
      .update(`pender-and-silk:guest-token:v2:${dedicated}`)
      .digest();
  }

  // Never fall back to public anon key or hardcoded repo literals outside explicit Local Dev Mode.
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (serviceKey) {
    if (!warnedServiceKeyFallback) {
      warnedServiceKeyFallback = true;
      console.warn(
        "GUEST_TOKEN_SECRET is not set; temporarily deriving guest token HMAC key from SUPABASE_SERVICE_ROLE_KEY. Set an independent 32-byte GUEST_TOKEN_SECRET in production."
      );
    }
    return crypto
      .createHash("sha256")
      .update(`pender-and-silk:guest-token:svc-fallback:${serviceKey}`)
      .digest();
  }

  if (isLocalDevMode()) {
    return crypto
      .createHash("sha256")
      .update("pender-and-silk:local-dev-only-guest-secret-v2")
      .digest();
  }

  throw new Error(
    "Missing GUEST_TOKEN_SECRET environment variable. Generate one with `openssl rand -hex 32`."
  );
}

function hmacSign(payload: string): string {
  return crypto
    .createHmac("sha256", getGuestTokenSecret())
    .update(payload)
    .digest("base64url");
}

/**
 * Signs a stateless, time-limited HMAC token scoped to a single (bookingId, guestEmail).
 * Allows guests who booked without OAuth to view receipts, pay remaining balances,
 * reschedule, or cancel their own booking without exposing any IDOR surface.
 */
export function signGuestBookingToken(params: {
  bookingId: string;
  guestEmail: string;
  ttlMs?: number;
}): string {
  const exp = Date.now() + (params.ttlMs ?? TOKEN_TTL_MS);
  const normalizedEmail = normalizeGuestEmail(params.guestEmail);
  const payload = `${params.bookingId}|${normalizedEmail}|${exp}`;
  const sig = hmacSign(payload);
  return `${exp}.${sig}`;
}

/**
 * Verifies a signed guest booking token using constant-time HMAC comparison.
 */
export function verifyGuestBookingToken(params: {
  token: string | null | undefined;
  bookingId: string;
  guestEmail: string | null | undefined;
}): boolean {
  if (!params.token || !params.bookingId || !params.guestEmail) {
    return false;
  }
  const parts = params.token.trim().split(".");
  if (parts.length !== 2) return false;

  const [expStr, providedSig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) {
    return false;
  }

  const normalizedEmail = normalizeGuestEmail(params.guestEmail);
  const expectedSig = hmacSign(`${params.bookingId}|${normalizedEmail}|${exp}`);

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const CLEANER_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Signs a short-lived HMAC token scoped to a single suite so housekeeping staff
 * can mark a suite "Ready for Inspection" from a mobile email link without an
 * Admin PMS login.
 */
export function signCleanerReadyToken(params: {
  roomId: string;
  ttlMs?: number;
}): string {
  const exp = Date.now() + (params.ttlMs ?? CLEANER_TOKEN_TTL_MS);
  const payload = `cleaner-ready:v1|${params.roomId}|${exp}`;
  const sig = hmacSign(payload);
  return `${exp}.${sig}`;
}

export function verifyCleanerReadyToken(params: {
  token: string | null | undefined;
  roomId: string | null | undefined;
}): boolean {
  if (!params.token || !params.roomId) return false;
  const parts = params.token.trim().split(".");
  if (parts.length !== 2) return false;

  const [expStr, providedSig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) {
    return false;
  }

  const expectedSig = hmacSign(`cleaner-ready:v1|${params.roomId}|${exp}`);
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
