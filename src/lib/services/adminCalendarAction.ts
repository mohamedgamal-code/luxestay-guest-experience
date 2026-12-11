"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import {
  calculateInclusiveStayPricing,
  parseAndValidateStayDates,
} from "@/lib/services/pricing";
import { checkSuiteAvailability } from "@/lib/services/availabilityService";
import {
  expireStaleBookingHolds,
  recomputeBookingRollup,
} from "@/lib/services/bookingLedger";
import { canTransitionBookingStatus } from "@/lib/services/calendarUtils";
import {
  BOOKING_LIFECYCLE_STATUSES,
  CreateRoomBlockSchema,
  DIRECT_WEB_SOURCE_ID,
  type BookingLifecycleStatus,
} from "@/lib/types/pms";

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error("Authentication required.");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") {
    throw new Error("Administrator privileges required.");
  }

  return user;
}

function revalidateCalendarViews(roomId?: string) {
  revalidatePath("/admin/calendar");
  revalidatePath("/admin/bookings");
  revalidatePath("/admin/dashboard");
  revalidatePath("/rooms");
  if (roomId) {
    revalidatePath(`/rooms/${roomId}`);
    revalidatePath(`/checkout/${roomId}`);
  }
}

export async function createRoomBlock(input: unknown) {
  try {
    const user = await requireAdmin();
    const parsed = CreateRoomBlockSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid block details.",
      };
    }

    const { room_id, start_date, end_date, block_type, reason } = parsed.data;
    const availability = await checkSuiteAvailability({
      roomId: room_id,
      checkIn: start_date,
      checkOut: end_date,
    });

    if (!availability.available && availability.conflict?.kind === "booking") {
      return {
        success: false,
        error:
          "An active guest reservation overlaps these dates. Check out, move, or cancel the reservation first.",
      };
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("room_blocks")
      .insert({
        room_id,
        start_date,
        end_date,
        block_type,
        reason,
        created_by: user.id,
      })
      .select("*")
      .single();

    if (error || !data) {
      return {
        success: false,
        error: error?.message || "Failed to create blackout block.",
      };
    }

    revalidateCalendarViews(room_id);
    return { success: true, block: data };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to create block.",
    };
  }
}

export async function deleteRoomBlock(blockId: string) {
  try {
    await requireAdmin();
    if (!blockId) {
      return { success: false, error: "Block ID is required." };
    }

    const admin = createAdminClient();
    const { data: existing } = await admin
      .from("room_blocks")
      .select("room_id")
      .eq("id", blockId)
      .maybeSingle();

    const { error } = await admin
      .from("room_blocks")
      .delete()
      .eq("id", blockId);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateCalendarViews(existing?.room_id ? String(existing.room_id) : undefined);
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to remove block.",
    };
  }
}

const TransitionStatusSchema = z.object({
  bookingId: z.string().uuid("Invalid booking ID."),
  nextStatus: z.enum(BOOKING_LIFECYCLE_STATUSES),
  internalNotes: z.string().trim().max(1000).optional(),
});

export async function transitionBookingStatus(input: unknown) {
  try {
    await requireAdmin();
    const parsed = TransitionStatusSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid status transition.",
      };
    }

    const { bookingId, nextStatus, internalNotes } = parsed.data;
    const admin = createAdminClient();

    const { data: booking, error: fetchErr } = await admin
      .from("bookings")
      .select("*")
      .eq("id", bookingId)
      .single();

    if (fetchErr || !booking) {
      return { success: false, error: "Reservation not found." };
    }

    const currentStatus = String(booking.status || "");
    if (!canTransitionBookingStatus(currentStatus, nextStatus)) {
      return {
        success: false,
        error: `Cannot transition reservation from '${currentStatus}' to '${nextStatus}'.`,
      };
    }

    // Reinstating a no_show or stuck cancelling -> confirmed must verify the dates were not re-booked
    if (
      (currentStatus === "no_show" || currentStatus === "cancelling") &&
      nextStatus === "confirmed"
    ) {
      const avail = await checkSuiteAvailability({
        roomId: String(booking.room_id),
        checkIn: String(booking.check_in).slice(0, 10),
        checkOut: String(booking.check_out).slice(0, 10),
        excludeBookingId: bookingId,
      });
      if (!avail.available) {
        return {
          success: false,
          error:
            "Cannot reinstate reservation because another booking or block now occupies these dates.",
        };
      }
    }

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      status: nextStatus as BookingLifecycleStatus,
      updated_at: nowIso,
    };

    if (nextStatus === "checked_in") {
      patch.checked_in_at = nowIso;
      patch.expires_at = null;
    } else if (nextStatus === "checked_out") {
      patch.checked_out_at = nowIso;
    } else if (nextStatus === "no_show") {
      patch.no_show_at = nowIso;
      patch.expires_at = null;
    } else if (nextStatus === "cancelled") {
      patch.cancelled_at = nowIso;
      patch.expires_at = null;
    } else if (nextStatus === "confirmed") {
      patch.expires_at = null;
    }

    if (internalNotes !== undefined) {
      patch.internal_notes = internalNotes;
    }

    const { data: updated, error: updateErr } = await admin
      .from("bookings")
      .update(patch)
      .eq("id", bookingId)
      .select("*")
      .single();

    if (updateErr || !updated) {
      if (updateErr?.code === "23P01") {
        return {
          success: false,
          error:
            "This suite has an overlapping reservation or block on these dates.",
        };
      }
      return {
        success: false,
        error: updateErr?.message || "Failed to update reservation status.",
      };
    }

    if (nextStatus === "checked_out" && booking.room_id) {
      const roomIdStr = String(booking.room_id);
      try {
        await admin
          .from("rooms")
          .update({
            housekeeping_status: "dirty",
            housekeeping_updated_at: nowIso,
          })
          .eq("id", roomIdStr);
      } catch {
        // Ignore if pre-migration DB lacks housekeeping columns
      }
      try {
        const { notifyCleanerRoomNeedsCleaning } = await import(
          "@/lib/services/cleanerNotificationService"
        );
        await notifyCleanerRoomNeedsCleaning({
          roomId: roomIdStr,
          reason: "checkout",
        });
      } catch (alertErr) {
        console.warn("Checkout cleaner notification skipped:", alertErr);
      }
      revalidatePath("/admin/housekeeping");
    }

    if (
      (nextStatus === "no_show" || nextStatus === "cancelled") &&
      booking.room_id &&
      booking.check_in &&
      booking.check_out
    ) {
      try {
        const { notifyNextWaitlistGuestForFreedDates } = await import(
          "@/lib/services/waitlistService"
        );
        await notifyNextWaitlistGuestForFreedDates({
          roomId: String(booking.room_id),
          freedCheckIn: String(booking.check_in).slice(0, 10),
          freedCheckOut: String(booking.check_out).slice(0, 10),
        });
      } catch (wlErr) {
        console.warn("Waitlist transition trigger skipped:", wlErr);
      }
      revalidatePath("/admin/inquiries");
    }

    revalidateCalendarViews(String(booking.room_id));
    return { success: true, booking: updated };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Failed to transition reservation status.",
    };
  }
}

export async function updateBookingInternalNotes(input: {
  bookingId: string;
  internalNotes: string;
}) {
  try {
    await requireAdmin();
    if (!input.bookingId) {
      return { success: false, error: "Booking ID is required." };
    }

    const notes = String(input.internalNotes ?? "").trim().slice(0, 1000);
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("bookings")
      .update({
        internal_notes: notes,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.bookingId)
      .select("id, room_id, internal_notes")
      .single();

    if (error || !data) {
      return {
        success: false,
        error: error?.message || "Failed to save notes.",
      };
    }

    revalidateCalendarViews(String(data.room_id));
    return { success: true, internalNotes: String(data.internal_notes ?? "") };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to save notes.",
    };
  }
}

const ManualBookingSchema = z.object({
  room_id: z.string().uuid("Select a suite."),
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid check-in date required."),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid check-out date required."),
  guest_name: z.string().trim().min(2, "Guest name is required.").max(120),
  guest_email: z.string().trim().email("Valid email address required.").or(z.literal("")).default(""),
  guest_phone: z.string().trim().max(40).default(""),
  booking_source_id: z.string().uuid().optional(),
  business_source_note: z.string().trim().max(120).default(""),
  internal_notes: z.string().trim().max(1000).default(""),
  desk_payment_mode: z
    .enum(["unpaid", "deposit_collected", "paid_in_full"])
    .default("unpaid"),
});

export async function createManualBooking(input: unknown) {
  try {
    await requireAdmin();
    const parsed = ManualBookingSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid reservation payload.",
      };
    }

    const v = parsed.data;
    const dateCheck = parseAndValidateStayDates(v.check_in, v.check_out, {
      allowPastCheckIn: true,
    });
    if (!dateCheck.ok) {
      return { success: false, error: dateCheck.error };
    }

    await expireStaleBookingHolds();

    const admin = createAdminClient();
    const [{ data: room, error: roomErr }, settings, availability] =
      await Promise.all([
        admin.from("rooms").select("*").eq("id", v.room_id).single(),
        getPublicHotelSettings(),
        checkSuiteAvailability({
          roomId: v.room_id,
          checkIn: v.check_in,
          checkOut: v.check_out,
          skipExpireHolds: true,
        }),
      ]);

    if (roomErr || !room) {
      return { success: false, error: "Selected suite not found." };
    }

    if (!availability.available) {
      return {
        success: false,
        error:
          availability.conflictMessage ||
          "Selected dates conflict with an existing reservation or block.",
      };
    }

    const paymentPlan =
      v.desk_payment_mode === "paid_in_full" ? "full" : "deposit";
    const pricing = calculateInclusiveStayPricing({
      nightlyRateDollars: Number(room.price_per_night),
      nights: dateCheck.nights,
      paymentPlan,
      settings,
    });

    const collectedCents =
      v.desk_payment_mode === "paid_in_full"
        ? pricing.totalCents
        : v.desk_payment_mode === "deposit_collected"
          ? pricing.depositCents
          : 0;

    const initialPaymentStatus =
      collectedCents >= pricing.totalCents && pricing.totalCents > 0
        ? "paid"
        : collectedCents > 0
          ? "deposit_paid"
          : "pending";

    const nowIso = new Date().toISOString();

    const { data: booking, error: insertErr } = await admin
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
        amount_paid_cents: collectedCents,
        amount_refunded_cents: 0,
        pricing_breakdown: pricing.stayLineItems,
        payment_plan: paymentPlan,
        payment_status: initialPaymentStatus,
        booking_source_id: v.booking_source_id || DIRECT_WEB_SOURCE_ID,
        business_source_note: v.business_source_note,
        guest_name: v.guest_name,
        guest_email: v.guest_email,
        guest_phone: v.guest_phone,
        internal_notes: v.internal_notes,
        expires_at: null,
      })
      .select("*")
      .single();

    if (insertErr || !booking) {
      if (insertErr?.code === "23P01") {
        return {
          success: false,
          error:
            "This suite was just booked or blocked on overlapping dates. Refresh and choose another date range.",
        };
      }
      return {
        success: false,
        error: insertErr?.message || "Failed to create reservation.",
      };
    }

    if (collectedCents > 0) {
      await admin.from("booking_payments").insert({
        booking_id: booking.id,
        kind: v.desk_payment_mode === "paid_in_full" ? "full" : "deposit",
        method: "property_manual",
        status: "completed",
        currency: pricing.currency,
        amount_cents: collectedCents,
        refunded_cents: 0,
        idempotency_key: crypto.randomUUID(),
        paid_at: nowIso,
      });
    }

    revalidateCalendarViews(room.id);
    return { success: true, booking };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to create reservation.",
    };
  }
}

export async function recordManualDeskPayment(input: {
  bookingId: string;
  amountCents: number;
}) {
  try {
    await requireAdmin();
    const amountCents = Math.round(Number(input.amountCents));
    if (!input.bookingId || !Number.isFinite(amountCents) || amountCents <= 0) {
      return { success: false, error: "Enter a valid positive payment amount." };
    }

    const admin = createAdminClient();
    const { data: booking, error: fetchErr } = await admin
      .from("bookings")
      .select("*")
      .eq("id", input.bookingId)
      .single();

    if (fetchErr || !booking) {
      return { success: false, error: "Reservation not found." };
    }

    const totalCents =
      Number(booking.amount_total_cents || 0) ||
      Math.round(Number(booking.total_price || 0) * 100);
    const remainingCents = Math.max(
      0,
      totalCents - Number(booking.amount_paid_cents || 0)
    );
    if (remainingCents <= 0) {
      return { success: false, error: "This reservation is already paid in full." };
    }

    const appliedCents = Math.min(amountCents, remainingCents);
    const nowIso = new Date().toISOString();

    const { error: payErr } = await admin.from("booking_payments").insert({
      booking_id: booking.id,
      kind: Number(booking.amount_paid_cents || 0) > 0 ? "balance" : "deposit",
      method: "property_manual",
      status: "completed",
      currency: String(booking.currency || "CAD"),
      amount_cents: appliedCents,
      refunded_cents: 0,
      idempotency_key: crypto.randomUUID(),
      paid_at: nowIso,
    });

    if (payErr) {
      return { success: false, error: payErr.message };
    }

    const updated = await recomputeBookingRollup(booking.id);
    revalidateCalendarViews(String(booking.room_id));
    return { success: true, appliedCents, booking: updated };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to record desk payment.",
    };
  }
}
