"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { dispatchTransactionalEmail } from "@/lib/services/emailService";
import {
  buildConciergeMessageEmail,
  type BookingMessageRecord,
} from "@/lib/services/messagingUtils";

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Authentication required.");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, full_name")
    .eq("id", user.id)
    .single();
  if (profile?.role !== "admin") throw new Error("Administrator privileges required.");
  return {
    user,
    staffName: String(profile.full_name || "Concierge Desk"),
  };
}

const SendAdminMessageSchema = z.object({
  bookingId: z.string().min(1),
  body: z.string().trim().min(1, "Reply cannot be empty.").max(2000),
});

export async function sendAdminBookingMessage(input: unknown): Promise<{
  success: boolean;
  message?: BookingMessageRecord;
  error?: string;
}> {
  try {
    const { staffName } = await requireAdmin();
    const parsed = SendAdminMessageSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid message.",
      };
    }

    const { bookingId, body } = parsed.data;
    const admin = createAdminClient();
    const { data: booking } = await admin
      .from("bookings")
      .select("id, confirmation_code, guest_name, guest_email, rooms(name)")
      .eq("id", bookingId)
      .maybeSingle();

    if (!booking) {
      return { success: false, error: "Reservation not found." };
    }

    const nowIso = new Date().toISOString();
    const { data: inserted, error } = await admin
      .from("booking_messages")
      .insert({
        booking_id: bookingId,
        sender_role: "staff",
        sender_name: staffName,
        body,
        template_slug: null,
        read_at: null,
        created_at: nowIso,
      })
      .select("*")
      .single();

    if (error || !inserted) {
      return {
        success: false,
        error: error?.message || "Could not send concierge reply.",
      };
    }

    // Mark any prior guest messages in this thread as read
    await admin
      .from("booking_messages")
      .update({ read_at: nowIso })
      .eq("booking_id", bookingId)
      .eq("sender_role", "guest")
      .is("read_at", null);

    // Notify guest by email
    if (booking.guest_email) {
      try {
        const settings = await getPublicHotelSettings();
        const roomName =
          (booking.rooms as { name?: string } | null)?.name || "Your Suite";
        const code = String(booking.confirmation_code || booking.id.slice(0, 8));
        const origin =
          process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, "") ||
          "http://localhost:3000";
        const manageUrl = `${origin}/manage-booking?code=${encodeURIComponent(code)}&email=${encodeURIComponent(String(booking.guest_email))}`;
        const rendered = buildConciergeMessageEmail({
          hotelName: settings.hotel_name,
          hotelAddress: settings.contact_address,
          hotelPhone: settings.contact_phone,
          hotelEmail: settings.contact_email,
          guestName: String(booking.guest_name || "Guest"),
          roomName,
          confirmationCode: code,
          senderName: staffName,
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
        console.warn("Admin message email notification skipped:", emailErr);
      }
    }

    revalidatePath("/admin/inquiries");
    return {
      success: true,
      message: {
        id: String(inserted.id),
        booking_id: String(inserted.booking_id),
        sender_role: "staff",
        sender_name: String(inserted.sender_name ?? staffName),
        body: String(inserted.body ?? body),
        template_slug: null,
        read_at: null,
        created_at: String(inserted.created_at ?? nowIso),
      },
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to send reply.",
    };
  }
}

export async function markBookingThreadRead(bookingId: string) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    await admin
      .from("booking_messages")
      .update({ read_at: new Date().toISOString() })
      .eq("booking_id", bookingId)
      .eq("sender_role", "guest")
      .is("read_at", null);
    revalidatePath("/admin/inquiries");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Could not mark read.",
    };
  }
}
