import "server-only";

import crypto from "node:crypto";
import type { NextRequest } from "next/server";

/**
 * Resolves a trusted origin for payment redirect URLs without trusting spoofable X-Forwarded-Host headers.
 */
export function getTrustedOrigin(
  request: NextRequest,
  configuredWebhookUrl?: string
): string {
  // 1. If admin has configured a verified HTTPS webhook URL, reuse its exact origin
  if (configuredWebhookUrl && configuredWebhookUrl.startsWith("https://")) {
    try {
      return new URL(configuredWebhookUrl).origin;
    } catch {
      // fall through
    }
  }

  // 2. Prefer Next.js parsed request.nextUrl.origin (derived from server host, not raw X-Forwarded-Host)
  const nextOrigin = request.nextUrl.origin;
  if (
    nextOrigin.startsWith("https://") ||
    nextOrigin.startsWith("http://localhost:") ||
    nextOrigin.startsWith("http://127.0.0.1:")
  ) {
    return nextOrigin;
  }

  // 3. Fallback to Vercel deployment URL if present
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }

  return nextOrigin;
}

/**
 * Generates a deterministic RFC-4122-formatted UUID string from arbitrary seed text.
 * Used for retry-safe Square refund idempotency keys stored in UUID columns.
 */
export function deterministicUuid(seed: string): string {
  const hash = crypto.createHash("sha256").update(seed).digest();
  // Set version 5 (0101) and variant (10xx) bits for strict UUID column compliance
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

// Lightweight in-memory sliding-window rate limiter per server instance
const rateLimitStore = new Map<string, number[]>();

export function checkRateLimit(params: {
  key: string;
  maxRequests: number;
  windowMs: number;
}): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const windowStart = now - params.windowMs;
  const timestamps = (rateLimitStore.get(params.key) ?? []).filter(
    (t) => t > windowStart
  );

  if (timestamps.length >= params.maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + params.windowMs - now) / 1000)
    );
    rateLimitStore.set(params.key, timestamps);
    return { allowed: false, retryAfterSeconds };
  }

  timestamps.push(now);
  rateLimitStore.set(params.key, timestamps);

  // Periodic cleanup to keep memory bounded
  if (rateLimitStore.size > 5000) {
    for (const [k, list] of rateLimitStore.entries()) {
      const fresh = list.filter((t) => t > windowStart);
      if (fresh.length === 0) rateLimitStore.delete(k);
      else rateLimitStore.set(k, fresh);
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}
