import { NextResponse, type NextRequest } from "next/server";
import type { Square } from "square";
import { checkRateLimit } from "@/lib/security";
import { isLocalDevMode } from "@/lib/localDevMode";
import { formatSquareError, getActiveSquareContext } from "@/lib/square";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { PurchaseGiftVoucherSchema } from "@/lib/types/vouchers";
import { createAndDeliverGiftVoucher } from "@/lib/services/voucherService";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      "unknown";
    const rl = checkRateLimit({
      key: `gift-voucher-purchase:${ip}`,
      maxRequests: 8,
      windowMs: 10 * 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Too many requests. Please wait ${rl.retryAfterSeconds}s.`,
        },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = PurchaseGiftVoucherSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Please complete all required gift voucher fields.",
        },
        { status: 400 }
      );
    }

    const {
      amountCents,
      purchaserName,
      purchaserEmail,
      recipientName,
      recipientEmail,
      personalMessage,
      sourceId,
      verificationToken,
      idempotencyKey,
    } = parsed.data;

    const settings = await getPublicHotelSettings();
    const currency = (settings.currency || "CAD").toUpperCase();
    let squarePaymentId: string | null = null;

    if (isLocalDevMode() && sourceId.startsWith("local-dev-")) {
      squarePaymentId = `local_sq_voucher_${idempotencyKey.slice(0, 12)}`;
    } else {
      const { client: squareClient, config } = await getActiveSquareContext();
      const paymentRes = await squareClient.payments.create({
        idempotencyKey,
        sourceId,
        locationId: config.locationId,
        autocomplete: true,
        amountMoney: {
          amount: BigInt(amountCents),
          currency: currency as Square.Currency,
        },
        verificationToken: verificationToken || undefined,
        buyerEmailAddress: purchaserEmail,
        note: `${settings.hotel_name} Digital Gift Voucher for ${recipientName}`.slice(
          0,
          490
        ),
      });

      const sqPayment = paymentRes.payment;
      if (!sqPayment || sqPayment.status !== "COMPLETED") {
        return NextResponse.json(
          { error: "Square did not complete the gift voucher payment." },
          { status: 402 }
        );
      }
      squarePaymentId = sqPayment.id ?? null;
    }

    const { voucher, emailStatus } = await createAndDeliverGiftVoucher({
      amountCents,
      currency,
      purchaserName,
      purchaserEmail,
      recipientName,
      recipientEmail,
      personalMessage,
      squarePaymentId,
      sendEmail: true,
    });

    return NextResponse.json({
      success: true,
      voucher: {
        id: voucher.id,
        code: voucher.code,
        amountCents: voucher.initial_amount_cents,
        currency: voucher.currency,
        recipientName: voucher.recipient_name,
        recipientEmail: voucher.recipient_email,
      },
      emailStatus,
    });
  } catch (err) {
    console.error("Gift voucher purchase error:", err);
    const formatted = formatSquareError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.statusCode }
    );
  }
}
