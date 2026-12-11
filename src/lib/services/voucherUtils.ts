import crypto from "node:crypto";
import type { GiftVoucherRecord } from "../types/vouchers.ts";

const VOUCHER_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function generateGiftVoucherCode(): string {
  const bytes = crypto.randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i += 1) {
    suffix += VOUCHER_ALPHABET[bytes[i] % VOUCHER_ALPHABET.length];
  }
  return `GIFT-PS-${suffix}`;
}

export function normalizeGiftVoucherCode(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (cleaned.startsWith("GIFT-PS-")) return cleaned;
  if (cleaned.startsWith("PS-") && cleaned.length === 9) {
    return `GIFT-${cleaned}`;
  }
  if (/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/.test(cleaned)) {
    return `GIFT-PS-${cleaned}`;
  }
  return cleaned;
}

export interface VoucherApplicationResult {
  valid: boolean;
  error?: string;
  code?: string;
  availableBalanceCents: number;
  appliedCents: number;
  remainingCardChargeCents: number;
  remainingVoucherAfterCents: number;
  coversFullCharge: boolean;
}

/**
 * Pure validation & split-tender calculation for applying a gift voucher to
 * an integer-cent checkout charge.
 */
export function evaluateGiftVoucherApplication(params: {
  voucher: Pick<
    GiftVoucherRecord,
    "code" | "status" | "remaining_amount_cents" | "currency"
  > | null;
  chargeNowCents: number;
  currency?: string;
}): VoucherApplicationResult {
  const chargeNow = Math.max(0, Math.round(params.chargeNowCents || 0));
  const expectedCurrency = (params.currency || "CAD").toUpperCase();

  if (!params.voucher) {
    return {
      valid: false,
      error: "Gift voucher code not found.",
      availableBalanceCents: 0,
      appliedCents: 0,
      remainingCardChargeCents: chargeNow,
      remainingVoucherAfterCents: 0,
      coversFullCharge: false,
    };
  }

  if (params.voucher.status === "void") {
    return {
      valid: false,
      error: "This gift voucher has been voided.",
      availableBalanceCents: 0,
      appliedCents: 0,
      remainingCardChargeCents: chargeNow,
      remainingVoucherAfterCents: 0,
      coversFullCharge: false,
    };
  }

  const remaining = Math.max(
    0,
    Math.round(Number(params.voucher.remaining_amount_cents || 0))
  );

  if (params.voucher.status !== "active" || remaining <= 0) {
    return {
      valid: false,
      error: "This gift voucher has already been fully redeemed.",
      availableBalanceCents: 0,
      appliedCents: 0,
      remainingCardChargeCents: chargeNow,
      remainingVoucherAfterCents: 0,
      coversFullCharge: false,
    };
  }

  if (params.voucher.currency.toUpperCase() !== expectedCurrency) {
    return {
      valid: false,
      error: `This voucher is issued in ${params.voucher.currency.toUpperCase()} and cannot be redeemed for ${expectedCurrency} bookings.`,
      availableBalanceCents: remaining,
      appliedCents: 0,
      remainingCardChargeCents: chargeNow,
      remainingVoucherAfterCents: remaining,
      coversFullCharge: false,
    };
  }

  const appliedCents = Math.min(remaining, chargeNow);
  const remainingCardChargeCents = Math.max(0, chargeNow - appliedCents);
  const remainingVoucherAfterCents = Math.max(0, remaining - appliedCents);

  return {
    valid: true,
    code: params.voucher.code,
    availableBalanceCents: remaining,
    appliedCents,
    remainingCardChargeCents,
    remainingVoucherAfterCents,
    coversFullCharge: chargeNow > 0 && remainingCardChargeCents === 0,
  };
}
