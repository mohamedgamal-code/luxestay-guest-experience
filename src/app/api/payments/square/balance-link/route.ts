import { NextResponse, type NextRequest } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  buildSquareOrderInput,
  formatSquareError,
  getActiveSquareContext,
} from "@/lib/square";
import { checkRateLimit, getTrustedOrigin } from "@/lib/security";
import { verifyGuestBookingToken } from "@/lib/guestToken";
import { splitInclusiveTotalCents } from "@/lib/services/pricing";

export const runtime = "nodejs";

const BalanceLinkSchema = z.object({
  bookingId: z.string().min(1),
  guestToken: z.string().min(1).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = BalanceLinkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid booking ID." },
        { status: 400 }
      );
    }

    const { bookingId, guestToken } = parsed.data;

    let user: { id: string; email?: string | null } | null = null;
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      if (data?.user) {
        user = { id: data.user.id, email: data.user.email ?? null };
      }
    } catch {
      user = null;
    }

    if (!user && !guestToken) {
      return NextResponse.json(
        { error: "Authentication or a verified guest booking link is required." },
        { status: 401 }
      );
    }

    const clientIp =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      "unknown";
    const rl = checkRateLimit({
      key: user
        ? `sq-balance-link:${user.id}`
        : `sq-balance-link:guest:${clientIp}:${bookingId}`,
      maxRequests: 10,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Please retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const admin = createAdminClient();
    const [profileRes, bookingRes] = await Promise.all([
      user
        ? admin.from("profiles").select("role").eq("id", user.id).maybeSingle()
        : Promise.resolve({ data: null }),
      admin
        .from("bookings")
        .select("*, rooms(name)")
        .eq("id", bookingId)
        .maybeSingle(),
    ]);

    const booking = bookingRes.data;
    const isAdmin = profileRes.data?.role === "admin";
    if (!booking) {
      return NextResponse.json(
        { error: "Reservation not found." },
        { status: 404 }
      );
    }

    const isSessionOwner = Boolean(user && booking.user_id && booking.user_id === user.id);
    const isValidGuest = verifyGuestBookingToken({
      token: guestToken,
      bookingId: String(booking.id),
      guestEmail: booking.guest_email ? String(booking.guest_email) : null,
    });

    if (!isSessionOwner && !isAdmin && !isValidGuest) {
      return NextResponse.json(
        { error: "You do not have permission to pay this reservation." },
        { status: 403 }
      );
    }

    if (booking.status !== "confirmed") {
      return NextResponse.json(
        { error: "Balance links can only be created for confirmed stays." },
        { status: 400 }
      );
    }

    const { client: squareClient, config } = await getActiveSquareContext();
    if (!isAdmin && !config.settings.enable_guest_balance_links) {
      return NextResponse.json(
        { error: "Online balance payments are currently disabled." },
        { status: 400 }
      );
    }

    const totalCents =
      Number(booking.amount_total_cents || 0) ||
      Math.round(Number(booking.total_price || 0) * 100);
    const netPaidCents = Math.max(
      0,
      Number(booking.amount_paid_cents || 0) -
        Number(booking.amount_refunded_cents || 0)
    );
    const remainingBalanceCents = Math.max(0, totalCents - netPaidCents);

    if (remainingBalanceCents <= 0) {
      return NextResponse.json(
        { error: "This reservation is already paid in full." },
        { status: 400 }
      );
    }

    // Reuse an existing pending balance payment link for the exact remaining amount if present
    const { data: existingPending } = await admin
      .from("booking_payments")
      .select("id, square_payment_link_url, amount_cents")
      .eq("booking_id", booking.id)
      .eq("kind", "balance")
      .eq("status", "pending")
      .eq("amount_cents", remainingBalanceCents)
      .not("square_payment_link_url", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingPending?.square_payment_link_url) {
      return NextResponse.json({
        success: true,
        url: existingPending.square_payment_link_url,
        paymentId: existingPending.id,
        remainingBalanceCents,
      });
    }

    const idempotencyKey = crypto.randomUUID();
    const currency = booking.currency || config.settings.currency || "CAD";
    const roomName =
      (booking.rooms as { name?: string } | null)?.name || "Heritage Suite";

    const balanceSplit = splitInclusiveTotalCents(
      remainingBalanceCents,
      config.settings.tax_and_fee_items,
      "Remaining Stay Balance"
    );

    const { data: paymentRow, error: rowError } = await admin
      .from("booking_payments")
      .insert({
        booking_id: booking.id,
        kind: "balance",
        method: "square_checkout_link",
        status: "pending",
        currency,
        amount_cents: remainingBalanceCents,
        idempotency_key: idempotencyKey,
      })
      .select("*")
      .single();

    if (rowError || !paymentRow) {
      throw new Error(rowError?.message || "Could not record balance payment link.");
    }

    const refLabel =
      booking.confirmation_code || booking.id.slice(0, 8).toUpperCase();

    const orderInput = buildSquareOrderInput({
      locationId: config.locationId,
      referenceId: booking.id,
      currency,
      roomName,
      checkIn: String(booking.check_in).slice(0, 10),
      checkOut: String(booking.check_out).slice(0, 10),
      lineItems: balanceSplit.lineItems,
      note: `Remaining Balance — ${refLabel}`,
    });

    const origin = getTrustedOrigin(request, config.webhookUrl);
    const tokenQs = guestToken ? `&token=${encodeURIComponent(guestToken)}` : "";
    const redirectUrl = `${origin}/checkout/confirmation?bookingId=${booking.id}&kind=balance${tokenQs}`;

    const buyerEmail =
      (booking.guest_email ? String(booking.guest_email) : "") ||
      user?.email ||
      undefined;

    const linkRes = await squareClient.checkout.paymentLinks.create({
      idempotencyKey,
      description: `Remaining Balance — ${roomName} (${String(booking.check_in).slice(0, 10)} to ${String(booking.check_out).slice(0, 10)})`,
      order: orderInput,
      checkoutOptions: {
        redirectUrl,
        askForShippingAddress: false,
        acceptedPaymentMethods: {
          applePay: config.settings.enable_apple_pay,
          googlePay: config.settings.enable_google_pay,
        },
      },
      prePopulatedData: {
        buyerEmail,
      },
    });

    const paymentLink = linkRes.paymentLink;
    if (!paymentLink?.url || !paymentLink?.id) {
      throw new Error("Square did not return a balance checkout link.");
    }

    await admin
      .from("booking_payments")
      .update({
        square_payment_link_id: paymentLink.id,
        square_payment_link_url: paymentLink.url,
        square_order_id: paymentLink.orderId ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", paymentRow.id);

    return NextResponse.json({
      success: true,
      url: paymentLink.url,
      paymentId: paymentRow.id,
      remainingBalanceCents,
    });
  } catch (err) {
    const formatted = formatSquareError(err);
    console.error("Square balance-link error:", formatted, err);
    return NextResponse.json(
      { error: formatted.message, code: formatted.code },
      { status: formatted.statusCode }
    );
  }
}
