import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { verifyGuestBookingToken } from "@/lib/guestToken";
import { checkRateLimit } from "@/lib/security";
import { isVerifiedStayReview } from "@/lib/services/reviewUtils";
import {
  CreateSuiteReviewSchema,
  type SuiteReviewRecord,
} from "@/lib/types/reviews";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizeReview(raw: Record<string, unknown>): SuiteReviewRecord {
  return {
    id: String(raw.id),
    room_id: String(raw.room_id),
    booking_id: raw.booking_id ? String(raw.booking_id) : null,
    guest_name: String(raw.guest_name ?? "Verified Guest"),
    guest_location: String(raw.guest_location ?? ""),
    rating: Math.min(5, Math.max(1, Number(raw.rating ?? 5) || 5)),
    title: String(raw.title ?? ""),
    comment: String(raw.comment ?? ""),
    stay_date: String(raw.stay_date ?? ""),
    is_verified: Boolean(raw.is_verified ?? false),
    is_published: Boolean(raw.is_published ?? true),
    owner_reply: String(raw.owner_reply ?? ""),
    owner_replied_at: raw.owner_replied_at
      ? String(raw.owner_replied_at)
      : null,
    created_at: String(raw.created_at ?? ""),
  };
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const roomId = (searchParams.get("roomId") || "").trim();

    const admin = createAdminClient();
    let query = admin
      .from("suite_reviews")
      .select("*")
      .eq("is_published", true)
      .order("created_at", { ascending: false });

    if (roomId) {
      query = query.eq("room_id", roomId);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { reviews: [], averageRating: 0, reviewCount: 0 },
        {
          headers: {
            "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
          },
        }
      );
    }

    const reviews = ((data ?? []) as Array<Record<string, unknown>>).map(
      normalizeReview
    );
    const reviewCount = reviews.length;
    const averageRating =
      reviewCount > 0
        ? Number(
            (
              reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount
            ).toFixed(2)
          )
        : 0;

    return NextResponse.json(
      { reviews, averageRating, reviewCount },
      {
        headers: {
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120",
        },
      }
    );
  } catch {
    return NextResponse.json({ reviews: [], averageRating: 0, reviewCount: 0 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      "unknown";
    const rl = checkRateLimit({
      key: `suite-review:${ip}`,
      maxRequests: 5,
      windowMs: 10 * 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Please wait ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = CreateSuiteReviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid review details." },
        { status: 400 }
      );
    }

    const {
      bookingId,
      guestToken,
      guestName,
      guestLocation,
      rating,
      title,
      comment,
    } = parsed.data;

    const admin = createAdminClient();
    const { data: booking } = await admin
      .from("bookings")
      .select("*")
      .eq("id", bookingId)
      .maybeSingle();

    if (!booking) {
      return NextResponse.json(
        { error: "Reservation not found." },
        { status: 404 }
      );
    }

    // Authorize: verified guest token OR signed-in booking owner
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
        if (user && booking.user_id && String(booking.user_id) === user.id) {
          authorized = true;
        }
      } catch {
        authorized = false;
      }
    }

    if (!authorized) {
      return NextResponse.json(
        { error: "Please verify your reservation before submitting a review." },
        { status: 403 }
      );
    }

    const bookingStatus = String(booking.status || "");
    if (!["confirmed", "checked_in", "checked_out"].includes(bookingStatus)) {
      return NextResponse.json(
        {
          error:
            "Reviews can only be submitted for active or completed stays.",
        },
        { status: 400 }
      );
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const checkInIso = String(booking.check_in || "").slice(0, 10);
    const stayHasBegun =
      bookingStatus === "checked_out" ||
      bookingStatus === "checked_in" ||
      (bookingStatus === "confirmed" && Boolean(checkInIso) && todayIso >= checkInIso);

    if (!stayHasBegun) {
      return NextResponse.json(
        {
          error:
            "Verified reviews open on or after your check-in date once your stay has begun.",
        },
        { status: 400 }
      );
    }

    // Enforce 1 review per booking
    const { data: existing } = await admin
      .from("suite_reviews")
      .select("id")
      .eq("booking_id", bookingId)
      .maybeSingle();

    if (existing) {
      return NextResponse.json(
        { error: "A review has already been submitted for this stay." },
        { status: 409 }
      );
    }

    const resolvedName =
      guestName?.trim() ||
      String(booking.guest_name || "").trim() ||
      "Verified Guest";
    const stayDate = String(booking.check_in || "").slice(0, 7);

    const { data: created, error } = await admin
      .from("suite_reviews")
      .insert({
        room_id: booking.room_id,
        booking_id: booking.id,
        guest_name: resolvedName,
        guest_location: guestLocation,
        rating,
        title,
        comment,
        stay_date: stayDate,
        is_verified: isVerifiedStayReview(bookingStatus),
        is_published: true,
        owner_reply: "",
        owner_replied_at: null,
        created_at: new Date().toISOString(),
      })
      .select("*")
      .single();

    if (error || !created) {
      console.error("Suite review insert error:", error?.message);
      return NextResponse.json(
        { error: "Could not save your review. Please try again shortly." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      review: normalizeReview(created as Record<string, unknown>),
    });
  } catch (err) {
    console.error("Suite review route error:", err);
    return NextResponse.json(
      { error: "Failed to submit review. Please try again shortly." },
      { status: 500 }
    );
  }
}
