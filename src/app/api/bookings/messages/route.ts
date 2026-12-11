import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { verifyGuestBookingToken } from "@/lib/guestToken";
import { checkRateLimit } from "@/lib/security";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { dispatchTransactionalEmail } from "@/lib/services/emailService";
import {
  buildConciergeMessageEmail,
  type BookingMessageRecord,
} from "@/lib/services/messagingUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PostMessageSchema = z.object({
  bookingId: z.string().min(1),
  guestToken: z.string().optional(),
  body: z.string().trim().min(1, "Please enter a message.").max(2000),
});

function resolveSiteOrigin(): string {
  const envOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (envOrigin) return envOrigin.replace(/\/$/, "");
  return "http://localhost:3000";
}

function getClientIp(request: NextRequest): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

async function authorizeBookingAccess(params: {
  booking: Record<string, unknown>;
  guestToken?: string | null;
}): Promise<{
  authorized: boolean;
  isAdmin: boolean;
  senderName: string;
}> {
  if (
    verifyGuestBookingToken({
      token: params.guestToken ?? undefined,
      bookingId: String(params.booking.id),
      guestEmail: params.booking.guest_email
        ? String(params.booking.guest_email)
        : null,
    })
  ) {
    return {
      authorized: true,
      isAdmin: false,
      senderName: String(params.booking.guest_name || "Guest"),
    };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { authorized: false, isAdmin: false, senderName: "" };

    if (params.booking.user_id && String(params.booking.user_id) === user.id) {
      return {
        authorized: true,
        isAdmin: false,
        senderName: String(
          params.booking.guest_name ||
            user.user_metadata?.full_name ||
            user.email ||
            "Guest"
        ),
      };
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role, full_name")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.role === "admin") {
      return {
        authorized: true,
        isAdmin: true,
        senderName: String(profile.full_name || "Concierge Desk"),
      };
    }
  } catch {
    // Unauthorized
  }

  return { authorized: false, isAdmin: false, senderName: "" };
}

function normalizeMessage(raw: Record<string, unknown>): BookingMessageRecord {
  const role =
    raw.sender_role === "staff" || raw.sender_role === "system"
      ? raw.sender_role
      : "guest";
  return {
    id: String(raw.id),
    booking_id: String(raw.booking_id),
    sender_role: role,
    sender_name: String(raw.sender_name ?? ""),
    body: String(raw.body ?? ""),
    template_slug: raw.template_slug ? String(raw.template_slug) : null,
    read_at: raw.read_at ? String(raw.read_at) : null,
    created_at: String(raw.created_at ?? ""),
  };
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const bookingId = (searchParams.get("bookingId") || "").trim();
    const guestToken = (searchParams.get("token") || "").trim() || undefined;

    if (!bookingId) {
      return NextResponse.json(
        { error: "Missing bookingId parameter." },
        { status: 400 }
      );
    }

    const clientIp = getClientIp(request);
    const rl = checkRateLimit({
      key: `booking-messages-get:${clientIp}:${bookingId}`,
      maxRequests: 60,
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Please wait ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const admin = createAdminClient();
    const { data: booking } = await admin
      .from("bookings")
      .select("id, user_id, guest_name, guest_email")
      .eq("id", bookingId)
      .maybeSingle();

    if (!booking) {
      return NextResponse.json(
        { error: "Reservation not found." },
        { status: 404 }
      );
    }

    const auth = await authorizeBookingAccess({
      booking: booking as Record<string, unknown>,
      guestToken,
    });
    if (!auth.authorized) {
      return NextResponse.json(
        { error: "You are not authorized to view these messages." },
        { status: 403 }
      );
    }

    const { data: rows, error } = await admin
      .from("booking_messages")
      .select("*")
      .eq("booking_id", bookingId)
      .order("created_at", { ascending: true })
      .limit(200);

    if (error) {
      console.error("Load booking messages error:", error.message);
      return NextResponse.json(
        { error: "Unable to load messages right now." },
        { status: 500 }
      );
    }

    const messages = ((rows ?? []) as Array<Record<string, unknown>>).map(
      normalizeMessage
    );

    // Mark opposite-party unread messages as read
    const unreadIds = messages
      .filter((m) =>
        auth.isAdmin
          ? m.sender_role === "guest" && !m.read_at
          : m.sender_role !== "guest" && !m.read_at
      )
      .map((m) => m.id);

    if (unreadIds.length > 0) {
      await admin
        .from("booking_messages")
        .update({ read_at: new Date().toISOString() })
        .in("id", unreadIds);
    }

    return NextResponse.json({
      success: true,
      messages,
    });
  } catch (err) {
    console.error("GET /api/bookings/messages error:", err);
    return NextResponse.json(
      { error: "Unable to load messages right now." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json();
    const parsed = PostMessageSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid message payload." },
        { status: 400 }
      );
    }

    const { bookingId, guestToken, body } = parsed.data;
    const clientIp = getClientIp(request);
    const rl = checkRateLimit({
      key: `booking-messages-post:${clientIp}:${bookingId}`,
      maxRequests: 20,
      windowMs: 5 * 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many messages sent. Please wait ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const admin = createAdminClient();
    const { data: booking } = await admin
      .from("bookings")
      .select("id, user_id, confirmation_code, guest_name, guest_email, rooms(name)")
      .eq("id", bookingId)
      .maybeSingle();

    if (!booking) {
      return NextResponse.json(
        { error: "Reservation not found." },
        { status: 404 }
      );
    }

    const auth = await authorizeBookingAccess({
      booking: booking as Record<string, unknown>,
      guestToken,
    });
    if (!auth.authorized) {
      return NextResponse.json(
        { error: "You are not authorized to message this reservation." },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const { data: inserted, error: insertErr } = await admin
      .from("booking_messages")
      .insert({
        booking_id: bookingId,
        sender_role: auth.isAdmin ? "staff" : "guest",
        sender_name: auth.senderName,
        body,
        template_slug: null,
        read_at: null,
        created_at: nowIso,
      })
      .select("*")
      .single();

    if (insertErr || !inserted) {
      console.error("Insert booking message error:", insertErr?.message);
      return NextResponse.json(
        { error: "Could not send message. Please try again." },
        { status: 500 }
      );
    }

    // When staff replies, notify the guest via email with a link back to /manage-booking
    if (auth.isAdmin && booking.guest_email) {
      try {
        const settings = await getPublicHotelSettings();
        const roomName =
          (booking.rooms as { name?: string } | null)?.name || "Your Suite";
        const code = String(booking.confirmation_code || booking.id.slice(0, 8));
        const origin = resolveSiteOrigin();
        const manageUrl = `${origin}/manage-booking?code=${encodeURIComponent(code)}&email=${encodeURIComponent(String(booking.guest_email))}`;
        const rendered = buildConciergeMessageEmail({
          hotelName: settings.hotel_name,
          hotelAddress: settings.contact_address,
          hotelPhone: settings.contact_phone,
          hotelEmail: settings.contact_email,
          guestName: String(booking.guest_name || "Guest"),
          roomName,
          confirmationCode: code,
          senderName: auth.senderName,
          messageBody: body,
          manageBookingUrl: manageUrl,
        });
        await dispatchTransactionalEmail({
          template: "concierge_message",
          recipientEmail: String(booking.guest_email),
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
        });
      } catch (emailErr) {
        console.warn("Concierge reply email skipped:", emailErr);
      }
    }

    revalidatePath("/admin/inquiries");

    return NextResponse.json({
      success: true,
      message: normalizeMessage(inserted as Record<string, unknown>),
    });
  } catch (err) {
    console.error("POST /api/bookings/messages error:", err);
    return NextResponse.json(
      { error: "Unable to send message right now." },
      { status: 500 }
    );
  }
}
