import "server-only";

import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { checkSuiteAvailability } from "@/lib/services/availabilityService";
import { dispatchTransactionalEmail } from "@/lib/services/emailService";
import { buildWaitlistAvailableEmail } from "@/lib/services/emailUtils";
import {
  selectOrderedWaitlistCandidates,
  type RawWaitlistEntry,
} from "@/lib/services/waitlistUtils";

function resolveBaseOrigin(webhookUrl?: string): string {
  const envOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (envOrigin) return envOrigin.replace(/\/$/, "");
  if (webhookUrl) {
    try {
      return new URL(webhookUrl).origin;
    } catch {
      // ignore invalid URL
    }
  }
  return "http://localhost:3000";
}

function getTodayInTimezone(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * When a booking is cancelled or marked no-show, checks active waitlist entries
 * for that suite in strict FIFO order, verifies full-range availability, and
 * notifies ONE eligible guest at a time (atomically claiming the waitlist row)
 * to avoid checkout stampedes.
 */
export async function notifyNextWaitlistGuestForFreedDates(params: {
  roomId: string;
  freedCheckIn: string;
  freedCheckOut: string;
}): Promise<{
  notified: boolean;
  waitlistId?: string;
  recipientEmail?: string;
  status?: "sent" | "logged" | "failed";
}> {
  const admin = createAdminClient();
  const [settings, roomRes, waitlistRes] = await Promise.all([
    getPublicHotelSettings(),
    admin.from("rooms").select("id, name").eq("id", params.roomId).maybeSingle(),
    admin
      .from("availability_waitlist")
      .select("*")
      .eq("room_id", params.roomId)
      .eq("status", "active")
      .order("created_at", { ascending: true }),
  ]);

  if (roomRes.error || !roomRes.data || waitlistRes.error) {
    return { notified: false };
  }

  const todayStr = getTodayInTimezone(settings.timezone || "America/Vancouver");
  const candidates = selectOrderedWaitlistCandidates({
    entries: (waitlistRes.data ?? []) as RawWaitlistEntry[],
    roomId: params.roomId,
    freedCheckIn: params.freedCheckIn,
    freedCheckOut: params.freedCheckOut,
    todayStr,
  });

  if (candidates.length === 0) {
    return { notified: false };
  }

  const origin = resolveBaseOrigin(
    settings.square_environment === "production"
      ? settings.square_production_webhook_url
      : settings.square_sandbox_webhook_url
  );
  const suiteName = String(roomRes.data.name ?? "Boutique Suite");

  for (const candidate of candidates) {
    const checkIn = String(candidate.check_in).slice(0, 10);
    const checkOut = String(candidate.check_out).slice(0, 10);

    const avail = await checkSuiteAvailability({
      roomId: params.roomId,
      checkIn,
      checkOut,
    });
    if (!avail.available) continue;

    // Atomically claim the active waitlist entry so concurrent cancellations never double-notify
    const nowIso = new Date().toISOString();
    const { data: claimed } = await admin
      .from("availability_waitlist")
      .update({
        status: "notified",
        notified_at: nowIso,
      })
      .eq("id", candidate.id)
      .eq("status", "active")
      .select("id")
      .maybeSingle();

    if (!claimed) continue;

    const checkoutUrl = `${origin}/checkout/${encodeURIComponent(params.roomId)}?checkIn=${encodeURIComponent(checkIn)}&checkOut=${encodeURIComponent(checkOut)}`;
    const rendered = buildWaitlistAvailableEmail({
      hotelName: settings.hotel_name,
      hotelAddress: settings.contact_address,
      hotelPhone: settings.contact_phone,
      hotelEmail: settings.contact_email,
      guestName: String(candidate.guest_name || "Guest"),
      suiteName,
      checkIn,
      checkOut,
      checkoutUrl,
    });

    const dispatchRes = await dispatchTransactionalEmail({
      template: "waitlist_available",
      recipientEmail: String(candidate.guest_email),
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    return {
      notified: true,
      waitlistId: String(candidate.id),
      recipientEmail: String(candidate.guest_email),
      status: dispatchRes.status,
    };
  }

  return { notified: false };
}

/**
 * Manually sends a waitlist availability alert for a specific waitlist entry
 * (triggered by an admin from /admin/inquiries).
 */
export async function sendManualWaitlistAlert(waitlistId: string): Promise<{
  success: boolean;
  error?: string;
  status?: "sent" | "logged" | "failed";
}> {
  const admin = createAdminClient();
  const { data: entry, error } = await admin
    .from("availability_waitlist")
    .select("*")
    .eq("id", waitlistId)
    .maybeSingle();

  if (error || !entry) {
    return { success: false, error: "Waitlist entry not found." };
  }

  const [{ data: room }, settings] = await Promise.all([
    admin.from("rooms").select("id, name").eq("id", entry.room_id).maybeSingle(),
    getPublicHotelSettings(),
  ]);

  if (!room) {
    return { success: false, error: "Suite not found." };
  }

  const checkIn = String(entry.check_in).slice(0, 10);
  const checkOut = String(entry.check_out).slice(0, 10);
  const origin = resolveBaseOrigin(
    settings.square_environment === "production"
      ? settings.square_production_webhook_url
      : settings.square_sandbox_webhook_url
  );
  const checkoutUrl = `${origin}/checkout/${encodeURIComponent(String(entry.room_id))}?checkIn=${encodeURIComponent(checkIn)}&checkOut=${encodeURIComponent(checkOut)}`;

  const rendered = buildWaitlistAvailableEmail({
    hotelName: settings.hotel_name,
    hotelAddress: settings.contact_address,
    hotelPhone: settings.contact_phone,
    hotelEmail: settings.contact_email,
    guestName: String(entry.guest_name || "Guest"),
    suiteName: String(room.name ?? "Boutique Suite"),
    checkIn,
    checkOut,
    checkoutUrl,
  });

  const dispatchRes = await dispatchTransactionalEmail({
    template: "waitlist_available",
    recipientEmail: String(entry.guest_email),
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
  });

  if (dispatchRes.success) {
    await admin
      .from("availability_waitlist")
      .update({
        status: "notified",
        notified_at: new Date().toISOString(),
      })
      .eq("id", waitlistId);
  }

  return {
    success: dispatchRes.success,
    status: dispatchRes.status,
    error: dispatchRes.error,
  };
}
