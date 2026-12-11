import { NextResponse, type NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/security";
import { ValidateGiftVoucherSchema } from "@/lib/types/vouchers";
import { lookupGiftVoucherByCode } from "@/lib/services/voucherService";
import { evaluateGiftVoucherApplication } from "@/lib/services/voucherUtils";
import { getPublicHotelSettings } from "@/lib/services/settingsService";

export const runtime = "nodejs";

/**
 * Rate-limited public voucher balance & eligibility lookup.
 * Returns zero purchaser/recipient PII — only code, balance, and applied amount.
 */
export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      "unknown";
    const rl = checkRateLimit({
      key: `gift-voucher-validate:${ip}`,
      maxRequests: 12,
      windowMs: 10 * 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Too many voucher checks. Please try again in ${rl.retryAfterSeconds}s.`,
        },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = ValidateGiftVoucherSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please enter a valid gift voucher code." },
        { status: 400 }
      );
    }

    const [voucher, settings] = await Promise.all([
      lookupGiftVoucherByCode(parsed.data.code),
      getPublicHotelSettings(),
    ]);

    const evaluation = evaluateGiftVoucherApplication({
      voucher,
      chargeNowCents: parsed.data.chargeNowCents ?? 0,
      currency: settings.currency || "CAD",
    });

    if (!evaluation.valid) {
      return NextResponse.json(
        { valid: false, error: evaluation.error || "Invalid gift voucher." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      valid: true,
      code: evaluation.code,
      currency: voucher?.currency ?? settings.currency ?? "CAD",
      availableBalanceCents: evaluation.availableBalanceCents,
      appliedCents: evaluation.appliedCents,
      remainingCardChargeCents: evaluation.remainingCardChargeCents,
      remainingVoucherAfterCents: evaluation.remainingVoucherAfterCents,
      coversFullCharge: evaluation.coversFullCharge,
    });
  } catch (err) {
    console.error("Gift voucher validate error:", err);
    return NextResponse.json(
      { error: "Could not validate gift voucher right now." },
      { status: 500 }
    );
  }
}
