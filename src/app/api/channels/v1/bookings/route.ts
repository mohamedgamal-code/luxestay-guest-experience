import { NextResponse, type NextRequest } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import {
  calculateInclusiveStayPricing,
  parseAndValidateStayDates,
} from "@/lib/services/pricing";
import { checkSuiteAvailability } from "@/lib/services/availabilityService";
import { expireStaleBookingHolds } from "@/lib/services/bookingLedger";
import {
  logChannelEvent,
  verifyChannelApiBearer,
} from "@/lib/services/channelService";
import { DIRECT_WEB_SOURCE_ID } from "@/lib/types/pms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IngestOtaBookingSchema = z.object({
  room_id: z.string().uuid("Valid room_id UUID is required."),
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "check_in must be YYYY-MM-DD."),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "check_out must be YYYY-MM-DD."),
  external_reservation_id: z.string().trim().min(1).max(128),
  external_channel_id: z.string().uuid().optional().nullable(),
  source_code: z.string().trim().min(2).max(40).default("booking_com"),
  guest_name: z.string().trim().min(1).max(120),
  guest_email: z.string().trim().email().or(z.literal("")).default(""),
  guest_phone: z.string().trim().max(40).default(""),
  business_source_note: z.string().trim().max(120).default(""),
  internal_notes: z.string().trim().max(1000).default(""),
  prepaid_amount_cents: z.number().int().min(0).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const authorized = await verifyChannelApiBearer(
      request.headers.get("authorization")
    );
    if (!authorized) {
      return NextResponse.json(
        { error: "Unauthorized. Provide a valid Bearer Channel Manager API key." },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const status = searchParams.get("status");
    const sourceCode = searchParams.get("source");

    const admin = createAdminClient();
    let query = admin
      .from("bookings")
      .select("*, rooms(name), booking_sources(code, name)")
      .order("check_in", { ascending: true });

    if (from) query = query.gte("check_out", from);
    if (to) query = query.lte("check_in", to);
    if (status) query = query.eq("status", status);

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const rows = ((data ?? []) as Array<Record<string, unknown>>).filter((b) => {
      if (!sourceCode) return true;
      const src = b.booking_sources as { code?: string } | null | undefined;
      return src?.code === sourceCode;
    });

    return NextResponse.json({
      count: rows.length,
      bookings: rows.map((b) => ({
        id: b.id,
        room_id: b.room_id,
        room_name: (b.rooms as { name?: string } | null)?.name ?? null,
        check_in: String(b.check_in).slice(0, 10),
        check_out: String(b.check_out).slice(0, 10),
        nights: b.nights,
        status: b.status,
        payment_status: b.payment_status,
        currency: b.currency,
        amount_total_cents: b.amount_total_cents,
        amount_paid_cents: b.amount_paid_cents,
        external_channel_id: b.external_channel_id ?? null,
        external_reservation_id: b.external_reservation_id ?? null,
        source:
          (b.booking_sources as { code?: string; name?: string } | null) ?? null,
        guest_name: b.guest_name ?? "",
        created_at: b.created_at,
      })),
    });
  } catch (err) {
    console.error("Channel API list bookings error:", err);
    return NextResponse.json(
      { error: "Failed to list bookings." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const authorized = await verifyChannelApiBearer(
      request.headers.get("authorization")
    );
    if (!authorized) {
      return NextResponse.json(
        { error: "Unauthorized. Provide a valid Bearer Channel Manager API key." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = IngestOtaBookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message || "Invalid OTA booking payload.",
        },
        { status: 400 }
      );
    }

    const v = parsed.data;
    const dateCheck = parseAndValidateStayDates(v.check_in, v.check_out, {
      allowPastCheckIn: true,
    });
    if (!dateCheck.ok) {
      return NextResponse.json({ error: dateCheck.error }, { status: 400 });
    }

    await expireStaleBookingHolds();
    const admin = createAdminClient();

    // Idempotent check by external_reservation_id
    const { data: existing } = await admin
      .from("bookings")
      .select("id, status, check_in, check_out")
      .eq("external_reservation_id", v.external_reservation_id)
      .maybeSingle();

    if (existing) {
      return NextResponse.json(
        {
          idempotent: true,
          booking: existing,
        },
        { status: 200 }
      );
    }

    const [{ data: room, error: roomErr }, { data: sourceRow }, settings] =
      await Promise.all([
        admin.from("rooms").select("*").eq("id", v.room_id).single(),
        admin
          .from("booking_sources")
          .select("id, code, name")
          .eq("code", v.source_code)
          .maybeSingle(),
        getPublicHotelSettings(),
      ]);

    if (roomErr || !room) {
      return NextResponse.json({ error: "Suite not found." }, { status: 404 });
    }

    const availability = await checkSuiteAvailability({
      roomId: room.id,
      checkIn: v.check_in,
      checkOut: v.check_out,
      ignoreChannelConnectionId: v.external_channel_id ?? null,
      skipExpireHolds: true,
    });

    if (!availability.available) {
      await logChannelEvent({
        channelConnectionId: v.external_channel_id ?? null,
        direction: "api",
        status: "warning",
        message: `Rejected OTA reservation ${v.external_reservation_id}: ${availability.conflictMessage}`,
      });
      return NextResponse.json(
        {
          error:
            availability.conflictMessage ||
            "Suite is unavailable for requested dates.",
        },
        { status: 409 }
      );
    }

    const pricing = calculateInclusiveStayPricing({
      nightlyRateDollars: Number(room.price_per_night),
      nights: dateCheck.nights,
      paymentPlan: "full",
      settings,
    });

    const paidCents = Math.min(
      pricing.totalCents,
      Math.max(0, v.prepaid_amount_cents ?? 0)
    );
    const paymentStatus =
      paidCents >= pricing.totalCents && pricing.totalCents > 0
        ? "paid"
        : paidCents > 0
          ? "deposit_paid"
          : "pending";

    const { data: booking, error: insErr } = await admin
      .from("bookings")
      .insert({
        room_id: room.id,
        user_id: null,
        check_in: v.check_in,
        check_out: v.check_out,
        total_price: Number((pricing.totalCents / 100).toFixed(2)),
        status: "confirmed",
        currency: pricing.currency,
        nights: pricing.nights,
        nightly_rate_cents: pricing.nightlyRateCents,
        subtotal_cents: pricing.subtotalCents,
        tax_cents: pricing.taxCents,
        fee_cents: pricing.feeCents,
        amount_total_cents: pricing.totalCents,
        deposit_required_cents: pricing.depositCents,
        amount_paid_cents: paidCents,
        amount_refunded_cents: 0,
        pricing_breakdown: pricing.stayLineItems,
        payment_plan: "full",
        payment_status: paymentStatus,
        booking_source_id: sourceRow?.id ?? DIRECT_WEB_SOURCE_ID,
        business_source_note:
          v.business_source_note || `OTA Ref: ${v.external_reservation_id}`,
        external_channel_id: v.external_channel_id ?? null,
        external_reservation_id: v.external_reservation_id,
        guest_name: v.guest_name,
        guest_email: v.guest_email,
        guest_phone: v.guest_phone,
        internal_notes: v.internal_notes,
        expires_at: null,
      })
      .select("*")
      .single();

    if (insErr || !booking) {
      if (insErr?.code === "23P01") {
        return NextResponse.json(
          { error: "Suite is unavailable for requested dates." },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: insErr?.message || "Failed to ingest OTA booking." },
        { status: 500 }
      );
    }

    if (paidCents > 0) {
      await admin.from("booking_payments").insert({
        booking_id: booking.id,
        kind: paidCents >= pricing.totalCents ? "full" : "deposit",
        method: "property_manual",
        status: "completed",
        currency: pricing.currency,
        amount_cents: paidCents,
        refunded_cents: 0,
        idempotency_key: crypto.randomUUID(),
        paid_at: new Date().toISOString(),
      });
    }

    await logChannelEvent({
      channelConnectionId: v.external_channel_id ?? null,
      direction: "api",
      status: "success",
      eventsProcessed: 1,
      message: `Ingested OTA booking ${v.external_reservation_id} (${v.source_code}) for ${v.check_in} -> ${v.check_out}.`,
    });

    return NextResponse.json({ booking }, { status: 201 });
  } catch (err) {
    console.error("Channel API ingest booking error:", err);
    return NextResponse.json(
      { error: "Failed to ingest OTA booking." },
      { status: 500 }
    );
  }
}
