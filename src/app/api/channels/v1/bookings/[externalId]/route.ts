import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import {
  calculateInclusiveStayPricing,
  parseAndValidateStayDates,
} from "@/lib/services/pricing";
import { checkSuiteAvailability } from "@/lib/services/availabilityService";
import {
  logChannelEvent,
  verifyChannelApiBearer,
} from "@/lib/services/channelService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PatchOtaBookingSchema = z.object({
  status: z.enum(["confirmed", "cancelled", "no_show"]).optional(),
  check_in: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  check_out: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  cancellation_reason: z.string().trim().max(240).optional(),
  internal_notes: z.string().trim().max(1000).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ externalId: string }> }
) {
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

    const { externalId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = PatchOtaBookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || "Invalid OTA update payload.",
        },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: booking, error: fetchErr } = await admin
      .from("bookings")
      .select("*")
      .eq("external_reservation_id", externalId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return NextResponse.json(
        { error: "External reservation not found." },
        { status: 404 }
      );
    }

    const v = parsed.data;
    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = { updated_at: nowIso };

    if (v.internal_notes !== undefined) {
      patch.internal_notes = v.internal_notes;
    }

    if (v.status === "cancelled") {
      patch.status = "cancelled";
      patch.cancelled_at = nowIso;
      patch.cancellation_reason =
        v.cancellation_reason || "Cancelled via Channel Manager API";
    } else if (v.status === "no_show") {
      patch.status = "no_show";
      patch.no_show_at = nowIso;
    } else if (v.status === "confirmed") {
      patch.status = "confirmed";
    }

    // Handle date modification
    if (v.check_in || v.check_out) {
      const nextIn = v.check_in ?? String(booking.check_in).slice(0, 10);
      const nextOut = v.check_out ?? String(booking.check_out).slice(0, 10);
      const dateCheck = parseAndValidateStayDates(nextIn, nextOut, {
        allowPastCheckIn: true,
      });
      if (!dateCheck.ok) {
        return NextResponse.json({ error: dateCheck.error }, { status: 400 });
      }

      const avail = await checkSuiteAvailability({
        roomId: String(booking.room_id),
        checkIn: nextIn,
        checkOut: nextOut,
        excludeBookingId: String(booking.id),
        ignoreChannelConnectionId: booking.external_channel_id
          ? String(booking.external_channel_id)
          : null,
      });

      if (!avail.available) {
        return NextResponse.json(
          {
            error:
              avail.conflictMessage ||
              "Updated stay dates conflict with another booking or block.",
          },
          { status: 409 }
        );
      }

      const [{ data: room }, settings] = await Promise.all([
        admin
          .from("rooms")
          .select("price_per_night")
          .eq("id", booking.room_id)
          .single(),
        getPublicHotelSettings(),
      ]);

      const pricing = calculateInclusiveStayPricing({
        nightlyRateDollars: Number(room?.price_per_night ?? 0),
        nights: dateCheck.nights,
        paymentPlan: "full",
        settings,
      });

      patch.check_in = nextIn;
      patch.check_out = nextOut;
      patch.nights = pricing.nights;
      patch.total_price = Number((pricing.totalCents / 100).toFixed(2));
      patch.subtotal_cents = pricing.subtotalCents;
      patch.tax_cents = pricing.taxCents;
      patch.fee_cents = pricing.feeCents;
      patch.amount_total_cents = pricing.totalCents;
      patch.deposit_required_cents = pricing.depositCents;
      patch.pricing_breakdown = pricing.stayLineItems;
    }

    const { data: updated, error: updateErr } = await admin
      .from("bookings")
      .update(patch)
      .eq("id", booking.id)
      .select("*")
      .single();

    if (updateErr || !updated) {
      if (updateErr?.code === "23P01") {
        return NextResponse.json(
          { error: "Updated dates conflict with another booking or block." },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: updateErr?.message || "Failed to update OTA reservation." },
        { status: 500 }
      );
    }

    await logChannelEvent({
      channelConnectionId: booking.external_channel_id
        ? String(booking.external_channel_id)
        : null,
      direction: "api",
      status: "success",
      eventsProcessed: 1,
      message: `Updated OTA booking ${externalId} (status: ${String(updated.status)}).`,
    });

    return NextResponse.json({ booking: updated });
  } catch (err) {
    console.error("Channel API patch booking error:", err);
    return NextResponse.json(
      { error: "Failed to update OTA booking." },
      { status: 500 }
    );
  }
}
