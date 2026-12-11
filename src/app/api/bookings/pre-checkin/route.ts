import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { verifyGuestBookingToken } from "@/lib/guestToken";
import { checkRateLimit } from "@/lib/security";
import { PreArrivalCheckInSchema } from "@/lib/services/preCheckinUtils";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      "unknown";
    const rl = checkRateLimit({
      key: `pre-checkin:${ip}`,
      maxRequests: 10,
      windowMs: 10 * 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Please try again in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = PreArrivalCheckInSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Please complete all required pre-arrival fields.",
        },
        { status: 400 }
      );
    }

    const {
      bookingId,
      guestToken,
      estimatedArrivalTime,
      valetVehiclePlate,
      pillowPreference,
      welcomeBeverage,
      preCheckinNotes,
    } = parsed.data;

    const admin = createAdminClient();
    const { data: booking } = await admin
      .from("bookings")
      .select("id, user_id, guest_email, status")
      .eq("id", bookingId)
      .maybeSingle();

    if (!booking) {
      return NextResponse.json(
        { error: "Reservation not found." },
        { status: 404 }
      );
    }

    // Authorize: HMAC guest token OR signed-in owner OR admin
    let authorized = verifyGuestBookingToken({
      token: guestToken,
      bookingId: String(booking.id),
      guestEmail: booking.guest_email ? String(booking.guest_email) : null,
    });

    if (!authorized) {
      try {
        const supabase = await createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          if (booking.user_id && String(booking.user_id) === user.id) {
            authorized = true;
          } else {
            const { data: profile } = await supabase
              .from("profiles")
              .select("role")
              .eq("id", user.id)
              .maybeSingle();
            if (profile?.role === "admin") authorized = true;
          }
        }
      } catch {
        authorized = false;
      }
    }

    if (!authorized) {
      return NextResponse.json(
        { error: "You are not authorized to complete pre-check-in for this stay." },
        { status: 403 }
      );
    }

    if (String(booking.status) !== "confirmed") {
      return NextResponse.json(
        {
          error:
            "Digital pre-arrival check-in is only available for confirmed upcoming stays.",
        },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      pre_checkin_completed_at: nowIso,
      house_rules_accepted_at: nowIso,
      valet_vehicle_plate: valetVehiclePlate,
      pillow_preference: pillowPreference,
      welcome_beverage: welcomeBeverage,
      pre_checkin_notes: preCheckinNotes,
      updated_at: nowIso,
    };
    if (estimatedArrivalTime) {
      patch.estimated_arrival_time = estimatedArrivalTime;
    }

    const { error: updateErr } = await admin
      .from("bookings")
      .update(patch)
      .eq("id", booking.id);

    if (updateErr) {
      console.error("Pre-arrival check-in update error:", updateErr.message);
      return NextResponse.json(
        { error: "Could not save pre-arrival preferences. Please try again." },
        { status: 500 }
      );
    }

    revalidatePath("/admin/housekeeping");
    revalidatePath("/admin/bookings");
    revalidatePath("/profile");

    return NextResponse.json({
      success: true,
      completedAt: nowIso,
    });
  } catch (err) {
    console.error("Pre-arrival check-in route error:", err);
    return NextResponse.json(
      { error: "Unable to save pre-arrival check-in right now." },
      { status: 500 }
    );
  }
}
