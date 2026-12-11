import "server-only";

import { createAdminClient } from "@/utils/supabase/admin";
import { signCleanerReadyToken } from "@/lib/guestToken";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { dispatchTransactionalEmail } from "@/lib/services/emailService";
import {
  buildCleanerTurnoverEmail,
  buildDailyHousekeepingDigestEmail,
  type DailyHousekeepingDigestItem,
} from "@/lib/services/emailUtils";
import {
  computeDailyHousekeepingBoard,
  isWithinAlertCooldown,
  parseCleanerEmailList,
  resolveCleanerRecipients,
} from "@/lib/services/housekeepingUtils";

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
 * Automatically dispatches a minimal-PII turnover alert to assigned cleaner(s)
 * when a suite needs cleaning (e.g., on checkout, bulk departure, or manual flag).
 */
export async function notifyCleanerRoomNeedsCleaning(params: {
  roomId: string;
  reason: "checkout" | "manual" | "bulk_departure";
  ignoreToggle?: boolean;
  ignoreCooldown?: boolean;
}): Promise<{
  success: boolean;
  skipped?: boolean;
  reason?: string;
  recipientCount?: number;
  status?: "sent" | "logged" | "failed";
}> {
  const settings = await getPublicHotelSettings();

  if (
    !params.ignoreToggle &&
    params.reason === "checkout" &&
    !settings.housekeeping_notify_on_checkout
  ) {
    return {
      success: true,
      skipped: true,
      reason: "Auto-notify on checkout is disabled in settings.",
    };
  }

  const admin = createAdminClient();
  const todayStr = getTodayInTimezone(settings.timezone || "America/Vancouver");

  const [{ data: room, error: roomErr }, { data: upcomingBookings }] =
    await Promise.all([
      admin.from("rooms").select("*").eq("id", params.roomId).maybeSingle(),
      admin
        .from("bookings")
        .select(
          "id, check_in, estimated_arrival_time, special_requests, guest_count_adults, guest_count_children, status"
        )
        .eq("room_id", params.roomId)
        .in("status", ["confirmed", "checked_in"])
        .gte("check_in", todayStr)
        .order("check_in", { ascending: true })
        .limit(3),
    ]);

  if (roomErr || !room) {
    return { success: false, reason: "Suite not found." };
  }

  const recipients = resolveCleanerRecipients(
    room.assigned_cleaner_email ? String(room.assigned_cleaner_email) : null,
    settings.housekeeping_notify_emails
  );

  if (recipients.length === 0) {
    return {
      success: true,
      skipped: true,
      reason:
        "No cleaner email configured (set one in Admin Settings or on the suite card).",
    };
  }

  if (
    !params.ignoreCooldown &&
    isWithinAlertCooldown(
      room.last_cleaning_alert_at ? String(room.last_cleaning_alert_at) : null,
      15
    )
  ) {
    return {
      success: true,
      skipped: true,
      reason: "Cleaner was already alerted for this suite within the last 15 minutes.",
    };
  }

  const nextArrival =
    ((upcomingBookings ?? []) as Array<Record<string, unknown>>).find(
      (b) => String(b.status) === "confirmed"
    ) ?? null;

  const nextCheckIn = nextArrival
    ? String(nextArrival.check_in).slice(0, 10)
    : null;
  const isBackToBack = nextCheckIn === todayStr;
  const nextGuestCount = nextArrival
    ? Number(nextArrival.guest_count_adults || 0) +
      Number(nextArrival.guest_count_children || 0)
    : null;

  const origin = resolveBaseOrigin(
    settings.square_environment === "production"
      ? settings.square_production_webhook_url
      : settings.square_sandbox_webhook_url
  );
  const readyToken = signCleanerReadyToken({ roomId: String(room.id) });
  const cleanerReadyUrl = `${origin}/cleaner/ready?roomId=${encodeURIComponent(String(room.id))}&token=${encodeURIComponent(readyToken)}`;
  const boardUrl = `${origin}/admin/housekeeping`;

  const rendered = buildCleanerTurnoverEmail({
    hotelName: settings.hotel_name,
    hotelAddress: settings.contact_address,
    hotelPhone: settings.contact_phone,
    hotelEmail: settings.contact_email,
    roomName: String(room.name ?? "Suite"),
    roomNumber: room.room_number ? String(room.room_number) : undefined,
    floorLabel: room.floor_label ? String(room.floor_label) : undefined,
    reason: params.reason,
    isBackToBack,
    nextArrivalDate: nextCheckIn,
    nextArrivalEta: nextArrival?.estimated_arrival_time
      ? String(nextArrival.estimated_arrival_time)
      : null,
    nextGuestCount: nextGuestCount && nextGuestCount > 0 ? nextGuestCount : null,
    checkinHour: settings.checkin_hour,
    housekeepingNotes: room.housekeeping_notes
      ? String(room.housekeeping_notes)
      : undefined,
    guestPrepNotes: nextArrival?.special_requests
      ? String(nextArrival.special_requests)
      : undefined,
    assignedTo: room.housekeeping_assigned_to
      ? String(room.housekeeping_assigned_to)
      : undefined,
    cleanerReadyUrl,
    boardUrl,
  });

  let lastStatus: "sent" | "logged" | "failed" = "logged";
  let anySuccess = false;
  const dispatchResults = await Promise.allSettled(
    recipients.map((recipientEmail) =>
      dispatchTransactionalEmail({
        template: "cleaner_turnover",
        recipientEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      })
    )
  );
  for (const r of dispatchResults) {
    if (r.status === "fulfilled") {
      if (r.value.success) anySuccess = true;
      lastStatus = r.value.status;
    } else {
      lastStatus = "failed";
    }
  }

  if (anySuccess) {
    try {
      await admin
        .from("rooms")
        .update({ last_cleaning_alert_at: new Date().toISOString() })
        .eq("id", String(room.id));
    } catch {
      // Ignore if pre-migration DB lacks last_cleaning_alert_at
    }
  }

  return {
    success: anySuccess,
    recipientCount: recipients.length,
    status: lastStatus,
  };
}

/**
 * Dispatches the daily morning housekeeping turnover digest summarizing all
 * dirty suites, same-day turnovers, and departures.
 */
export async function sendDailyHousekeepingDigest(options?: {
  ignoreToggle?: boolean;
}): Promise<{
  success: boolean;
  skipped?: boolean;
  reason?: string;
  suiteCount?: number;
  recipientCount?: number;
  status?: "sent" | "logged" | "failed";
}> {
  const settings = await getPublicHotelSettings();

  if (!options?.ignoreToggle && !settings.housekeeping_daily_digest_enabled) {
    return {
      success: true,
      skipped: true,
      reason: "Daily housekeeping digest is disabled in settings.",
    };
  }

  const recipients = parseCleanerEmailList(settings.housekeeping_notify_emails);
  if (recipients.length === 0) {
    return {
      success: true,
      skipped: true,
      reason: "No cleaner notification email addresses configured in settings.",
    };
  }

  const admin = createAdminClient();
  const todayStr = getTodayInTimezone(settings.timezone || "America/Vancouver");

  const [roomsRes, bookingsRes] = await Promise.all([
    admin.from("rooms").select("*").order("room_number", { ascending: true }),
    admin
      .from("bookings")
      .select(
        "id, room_id, confirmation_code, guest_name, guest_email, estimated_arrival_time, special_requests, check_in, check_out, status"
      )
      .in("status", ["confirmed", "checked_in"]),
  ]);

  const rooms = ((roomsRes.data ?? []) as Array<Record<string, unknown>>).map(
    (r) => ({
      id: String(r.id),
      room_number: r.room_number ? String(r.room_number) : "",
      name: String(r.name ?? "Suite"),
      category: r.category ? String(r.category) : "Suite",
      floor_label: r.floor_label ? String(r.floor_label) : "",
      housekeeping_status: r.housekeeping_status
        ? String(r.housekeeping_status)
        : "clean",
      housekeeping_notes: r.housekeeping_notes
        ? String(r.housekeeping_notes)
        : "",
      housekeeping_assigned_to: r.housekeeping_assigned_to
        ? String(r.housekeeping_assigned_to)
        : "",
      assigned_cleaner_email: r.assigned_cleaner_email
        ? String(r.assigned_cleaner_email)
        : "",
      last_cleaning_alert_at: r.last_cleaning_alert_at
        ? String(r.last_cleaning_alert_at)
        : null,
      housekeeping_updated_at: r.housekeeping_updated_at
        ? String(r.housekeeping_updated_at)
        : null,
    })
  );

  const bookings = (
    (bookingsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((b) => ({
    id: String(b.id),
    room_id: String(b.room_id),
    confirmation_code: b.confirmation_code
      ? String(b.confirmation_code)
      : null,
    guest_name: b.guest_name ? String(b.guest_name) : null,
    guest_email: b.guest_email ? String(b.guest_email) : null,
    estimated_arrival_time: b.estimated_arrival_time
      ? String(b.estimated_arrival_time)
      : null,
    special_requests: b.special_requests ? String(b.special_requests) : null,
    check_in: String(b.check_in),
    check_out: String(b.check_out),
    status: String(b.status),
  }));

  const { items, summary } = computeDailyHousekeepingBoard({
    rooms,
    bookings,
    todayStr,
  });

  const actionable = items.filter(
    (item) =>
      item.housekeepingStatus === "dirty" ||
      item.housekeepingStatus === "in_progress" ||
      item.movement === "back_to_back_turnover" ||
      item.movement === "departing_today" ||
      item.arrivalAtRisk
  );

  if (actionable.length === 0) {
    return {
      success: true,
      skipped: true,
      suiteCount: 0,
      reason: "All suites are clean with no departures or turnovers scheduled today.",
    };
  }

  const origin = resolveBaseOrigin(
    settings.square_environment === "production"
      ? settings.square_production_webhook_url
      : settings.square_sandbox_webhook_url
  );
  const boardUrl = `${origin}/admin/housekeeping`;

  const movementLabels: Record<string, string> = {
    back_to_back_turnover: "URGENT Back-to-Back",
    arriving_today: "Arriving Today",
    departing_today: "Departing Today",
    in_house: "In-House",
    vacant: "Dirty / Vacant",
  };

  const digestItems: DailyHousekeepingDigestItem[] = actionable.map((item) => {
    const readyToken = signCleanerReadyToken({ roomId: item.roomId });
    const combinedNotes = [
      item.housekeepingNotes,
      item.arrivingGuest?.specialRequests
        ? `Prep: ${item.arrivingGuest.specialRequests}`
        : "",
    ]
      .filter(Boolean)
      .join(" · ");

    return {
      roomNumber: item.roomNumber,
      roomName: item.roomName,
      floorLabel: item.floorLabel,
      status: item.housekeepingStatus.replace(/_/g, " "),
      movementLabel: movementLabels[item.movement] ?? "Turnover",
      isUrgent: item.movement === "back_to_back_turnover" || item.arrivalAtRisk,
      nextEta: item.arrivingGuest?.eta || undefined,
      notes: combinedNotes || undefined,
      cleanerReadyUrl: `${origin}/cleaner/ready?roomId=${encodeURIComponent(item.roomId)}&token=${encodeURIComponent(readyToken)}`,
    };
  });

  const rendered = buildDailyHousekeepingDigestEmail({
    hotelName: settings.hotel_name,
    hotelAddress: settings.contact_address,
    hotelPhone: settings.contact_phone,
    hotelEmail: settings.contact_email,
    todayStr,
    dirtyCount: summary.dirtyCount + summary.inProgressCount,
    turnoversToday: summary.turnoversToday,
    departuresToday: summary.departuresToday,
    arrivalsAtRisk: summary.arrivalsAtRisk,
    items: digestItems,
    boardUrl,
  });

  let lastStatus: "sent" | "logged" | "failed" = "logged";
  let anySuccess = false;
  const dispatchResults = await Promise.allSettled(
    recipients.map((recipientEmail) =>
      dispatchTransactionalEmail({
        template: "housekeeping_digest",
        recipientEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      })
    )
  );
  for (const r of dispatchResults) {
    if (r.status === "fulfilled") {
      if (r.value.success) anySuccess = true;
      lastStatus = r.value.status;
    } else {
      lastStatus = "failed";
    }
  }

  return {
    success: anySuccess,
    suiteCount: actionable.length,
    recipientCount: recipients.length,
    status: lastStatus,
  };
}
