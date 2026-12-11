import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { checkRateLimit } from "@/lib/security";
import { CreateWaitlistSchema } from "@/lib/types/operations";
import { parseAndValidateStayDates } from "@/lib/services/pricing";
import { normalizeWaitlistEmail } from "@/lib/services/waitlistUtils";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      "unknown";
    const rl = checkRateLimit({
      key: `waitlist-join:${ip}`,
      maxRequests: 6,
      windowMs: 10 * 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Too many waitlist requests. Please try again in ${rl.retryAfterSeconds}s.`,
        },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = CreateWaitlistSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message || "Please enter valid waitlist details.",
        },
        { status: 400 }
      );
    }

    const { roomId, guestName, guestEmail, checkIn, checkOut } = parsed.data;
    const normalizedEmail = normalizeWaitlistEmail(guestEmail);

    const admin = createAdminClient();
    const { data: room } = await admin
      .from("rooms")
      .select("id, name, max_nights")
      .eq("id", roomId)
      .maybeSingle();

    if (!room) {
      return NextResponse.json({ error: "Suite not found." }, { status: 404 });
    }

    const maxNights = Math.max(1, Number(room.max_nights ?? 60) || 60);
    const dateCheck = parseAndValidateStayDates(checkIn, checkOut, maxNights);
    if (!dateCheck.ok) {
      return NextResponse.json({ error: dateCheck.error }, { status: 400 });
    }

    // Check existing active entry (works consistently across both Postgres and Local Dev Mode)
    const { data: existing } = await admin
      .from("availability_waitlist")
      .select("id")
      .eq("room_id", roomId)
      .eq("guest_email", normalizedEmail)
      .eq("check_in", checkIn)
      .eq("check_out", checkOut)
      .eq("status", "active")
      .maybeSingle();

    if (existing) {
      return NextResponse.json({
        success: true,
        alreadySubscribed: true,
        id: existing.id,
      });
    }

    const { data: created, error } = await admin
      .from("availability_waitlist")
      .insert({
        room_id: roomId,
        guest_name: guestName,
        guest_email: normalizedEmail,
        check_in: checkIn,
        check_out: checkOut,
        status: "active",
        notified_at: null,
        created_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json({
          success: true,
          alreadySubscribed: true,
        });
      }
      console.error("Waitlist insert error:", error.message);
      return NextResponse.json(
        { error: "Could not join the waitlist right now. Please try again." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      alreadySubscribed: false,
      id: created?.id,
    });
  } catch (err) {
    console.error("Waitlist API route error:", err);
    return NextResponse.json(
      { error: "Could not join the waitlist right now. Please try again." },
      { status: 500 }
    );
  }
}
