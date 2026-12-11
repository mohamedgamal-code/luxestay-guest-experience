import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { computeDailyHousekeepingBoard } from "@/lib/services/housekeepingUtils";
import AdminHousekeepingClient from "@/components/admin/AdminHousekeepingClient";
import type { EmailLogRecord, EmailTemplateKey } from "@/lib/types/operations";

export const dynamic = "force-dynamic";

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

export default async function AdminHousekeepingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/housekeeping");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  const admin = createAdminClient();
  const [roomsRes, bookingsRes, logsRes, settings] = await Promise.all([
    admin.from("rooms").select("*").order("room_number", { ascending: true }),
    admin
      .from("bookings")
      .select(
        "id, room_id, confirmation_code, guest_name, guest_email, estimated_arrival_time, special_requests, pre_checkin_completed_at, valet_vehicle_plate, pillow_preference, welcome_beverage, pre_checkin_notes, check_in, check_out, status"
      )
      .in("status", ["confirmed", "checked_in"]),
    admin
      .from("email_logs")
      .select(
        "id, booking_id, template, recipient_email, subject, provider, status, provider_message_id, error_message, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(20),
    getPublicHotelSettings(),
  ]);

  const todayStr = getTodayInTimezone(settings.timezone || "America/Vancouver");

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
    pre_checkin_completed_at: b.pre_checkin_completed_at
      ? String(b.pre_checkin_completed_at)
      : null,
    valet_vehicle_plate: b.valet_vehicle_plate
      ? String(b.valet_vehicle_plate)
      : null,
    pillow_preference: b.pillow_preference ? String(b.pillow_preference) : null,
    welcome_beverage: b.welcome_beverage ? String(b.welcome_beverage) : null,
    pre_checkin_notes: b.pre_checkin_notes ? String(b.pre_checkin_notes) : null,
    check_in: String(b.check_in),
    check_out: String(b.check_out),
    status: String(b.status),
  }));

  const { items, summary } = computeDailyHousekeepingBoard({
    rooms,
    bookings,
    todayStr,
  });

  const emailLogs: EmailLogRecord[] = logsRes.error
    ? []
    : ((logsRes.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
        id: String(row.id),
        booking_id: row.booking_id ? String(row.booking_id) : null,
        template: String(row.template ?? "test") as EmailTemplateKey,
        recipient_email: String(row.recipient_email ?? ""),
        subject: String(row.subject ?? ""),
        provider: String(row.provider ?? "outbox"),
        status: (row.status === "sent" || row.status === "failed"
          ? row.status
          : "logged") as "sent" | "logged" | "failed",
        provider_message_id: row.provider_message_id
          ? String(row.provider_message_id)
          : null,
        error_message: row.error_message ? String(row.error_message) : null,
        created_at: String(row.created_at ?? ""),
      }));

  return (
    <AdminHousekeepingClient
      todayStr={todayStr}
      timezone={settings.timezone || "America/Vancouver"}
      initialItems={items}
      initialSummary={summary}
      initialEmailLogs={emailLogs}
      emailProvider={settings.email_provider}
      housekeepingNotifyEmails={settings.housekeeping_notify_emails}
    />
  );
}
