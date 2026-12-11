import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/utils/supabase/admin";
import { checkRateLimit } from "@/lib/security";
import { signGuestBookingToken } from "@/lib/guestToken";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { calculateRefundEligibility } from "@/lib/services/pricing";
import {
  bookingMatchesGuestLookup,
  fallbackConfirmationCode,
  normalizeGuestEmail,
} from "@/lib/services/guestBookingUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LookupSchema = z.object({
  confirmationCode: z
    .string()
    .trim()
    .min(6, "Enter your confirmation code (e.g. PS-7K4M92).")
    .max(64),
  email: z
    .string()
    .trim()
    .email("Enter the email address used for your reservation.")
    .max(160),
});

function getClientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = LookupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Please enter both your confirmation code and email address.",
        },
        { status: 400 }
      );
    }

    const { confirmationCode, email } = parsed.data;
    const normalizedEmail = normalizeGuestEmail(email);
    const ip = getClientIp(request);

    const rl = checkRateLimit({
      key: `guest-lookup:${ip}:${normalizedEmail}`,
      maxRequests: 12,
      windowMs: 5 * 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Too many lookup attempts. Please wait ${rl.retryAfterSeconds}s and try again.`,
        },
        { status: 429 }
      );
    }

    const admin = createAdminClient();
    const cleanedCode = confirmationCode
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "");
    const canonicalCode = cleanedCode.startsWith("PS-")
      ? cleanedCode
      : cleanedCode.length === 6
        ? `PS-${cleanedCode}`
        : cleanedCode;

    const selectCols = "*, rooms(id, name, slug, category, image_url)";
    const [byCodeRes, settings] = await Promise.all([
      admin
        .from("bookings")
        .select(selectCols)
        .eq("confirmation_code", canonicalCode)
        .maybeSingle(),
      getPublicHotelSettings(),
    ]);

    if (byCodeRes.error) {
      console.error("Booking lookup by code error:", byCodeRes.error.message);
      return NextResponse.json(
        { error: "Unable to look up reservation right now." },
        { status: 500 }
      );
    }

    const candidates: Array<Record<string, unknown>> = [];
    if (byCodeRes.data) {
      candidates.push(byCodeRes.data as Record<string, unknown>);
    } else {
      // Fallback: email-scoped indexed lookup (handles legacy bookings without confirmation_code)
      const { data: byEmailRows, error: byEmailErr } = await admin
        .from("bookings")
        .select(selectCols)
        .eq("guest_email", normalizedEmail)
        .order("created_at", { ascending: false })
        .limit(50);

      if (byEmailErr) {
        console.error("Booking lookup by email error:", byEmailErr.message);
        return NextResponse.json(
          { error: "Unable to look up reservation right now." },
          { status: 500 }
        );
      }
      for (const row of (byEmailRows ?? []) as Array<Record<string, unknown>>) {
        candidates.push(row);
      }
    }

    let match: Record<string, unknown> | undefined;
    for (const candidate of candidates) {
      let storedEmail = String(candidate.guest_email || "");
      if (!storedEmail && candidate.user_id) {
        try {
          const { data: userRes } = await admin.auth.admin.getUserById(
            String(candidate.user_id)
          );
          if (userRes?.user?.email) {
            storedEmail = normalizeGuestEmail(userRes.user.email);
          }
        } catch {
          storedEmail = "";
        }
      }

      if (
        bookingMatchesGuestLookup({
          bookingId: String(candidate.id),
          confirmationCode: candidate.confirmation_code
            ? String(candidate.confirmation_code)
            : null,
          bookingEmail: storedEmail,
          inputCode: confirmationCode,
          inputEmail: normalizedEmail,
        })
      ) {
        match = candidate;
        break;
      }
    }

    if (!match) {
      return NextResponse.json(
        {
          error:
            "No reservation found matching that confirmation code and email address.",
        },
        { status: 404 }
      );
    }

    const bookingId = String(match.id);
    const resolvedEmail =
      normalizeGuestEmail(String(match.guest_email || "")) || normalizedEmail;

    // Backfill guest_email on legacy user-only booking if blank so signed guest token matches
    if (!match.guest_email && resolvedEmail) {
      await admin
        .from("bookings")
        .update({ guest_email: resolvedEmail })
        .eq("id", bookingId);
    }

    const [{ data: payments }, { data: refunds }] = await Promise.all([
      admin
        .from("booking_payments")
        .select(
          "id, kind, method, status, currency, amount_cents, refunded_cents, receipt_url, card_brand, card_last_4, paid_at, created_at"
        )
        .eq("booking_id", bookingId)
        .order("created_at", { ascending: false }),
      admin
        .from("booking_refunds")
        .select("id, currency, amount_cents, status, reason, created_at")
        .eq("booking_id", bookingId)
        .order("created_at", { ascending: false }),
    ]);

    const guestToken = signGuestBookingToken({
      bookingId,
      guestEmail: resolvedEmail,
    });

    const totalCents =
      Number(match.amount_total_cents || 0) ||
      Math.round(Number(match.total_price || 0) * 100);
    const paidCents = Number(match.amount_paid_cents || 0);
    const refundedCents = Number(match.amount_refunded_cents || 0);
    const remainingBalanceCents = Math.max(0, totalCents - paidCents);

    const refundEligibility = calculateRefundEligibility(
      {
        check_in: String(match.check_in),
        nightly_rate_cents: Number(match.nightly_rate_cents || 0),
        deposit_required_cents: Number(match.deposit_required_cents || 0),
        amount_paid_cents: paidCents,
        amount_refunded_cents: refundedCents,
      },
      settings
    );

    const roomObj = match.rooms as
      | {
          id?: string;
          name?: string;
          slug?: string;
          category?: string;
          image_url?: string;
        }
      | null
      | undefined;

    return NextResponse.json({
      success: true,
      guestToken,
      booking: {
        id: bookingId,
        confirmation_code:
          String(match.confirmation_code || "") ||
          fallbackConfirmationCode(bookingId),
        guest_name: String(match.guest_name || ""),
        guest_email: resolvedEmail,
        guest_phone: String(match.guest_phone || ""),
        guest_count_adults: Number(match.guest_count_adults ?? 2),
        guest_count_children: Number(match.guest_count_children ?? 0),
        estimated_arrival_time: String(match.estimated_arrival_time || ""),
        special_requests: String(match.special_requests || ""),
        pre_checkin_completed_at: match.pre_checkin_completed_at
          ? String(match.pre_checkin_completed_at)
          : null,
        valet_vehicle_plate: String(match.valet_vehicle_plate || ""),
        pillow_preference: String(match.pillow_preference || ""),
        welcome_beverage: String(match.welcome_beverage || ""),
        pre_checkin_notes: String(match.pre_checkin_notes || ""),
        check_in: String(match.check_in).slice(0, 10),
        check_out: String(match.check_out).slice(0, 10),
        nights: Number(match.nights || 1),
        status: String(match.status || "confirmed"),
        payment_status: String(match.payment_status || "pending"),
        currency: String(match.currency || settings.currency || "CAD"),
        amount_total_cents: totalCents,
        amount_paid_cents: paidCents,
        amount_refunded_cents: refundedCents,
        remaining_balance_cents: remainingBalanceCents,
        pricing_breakdown: Array.isArray(match.pricing_breakdown)
          ? match.pricing_breakdown
          : [],
        room: {
          id: roomObj?.id || String(match.room_id || ""),
          name: roomObj?.name || "Heritage Suite",
          slug: roomObj?.slug || undefined,
          category: roomObj?.category || "Heritage Suite",
          image_url: roomObj?.image_url || "",
        },
      },
      payments: payments ?? [],
      refunds: refunds ?? [],
      refundEligibility,
      policy: {
        hotelName: settings.hotel_name,
        contactPhone: settings.contact_phone,
        contactEmail: settings.contact_email,
        contactAddress: settings.contact_address,
        checkinHour: settings.checkin_hour,
        checkoutHour: settings.checkout_hour,
        freeCancellationHours: settings.free_cancellation_hours,
        enableGuestBalanceLinks: settings.enable_guest_balance_links,
      },
    });
  } catch (err) {
    console.error("Guest booking lookup error:", err);
    return NextResponse.json(
      { error: "Unable to look up reservation right now." },
      { status: 500 }
    );
  }
}
