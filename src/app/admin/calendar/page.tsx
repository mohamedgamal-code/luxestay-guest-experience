import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { expireStaleBookingHolds } from "@/lib/services/bookingLedger";
import BookingCalendarClient, {
  type CalendarBookingItem,
  type CalendarRoomItem,
} from "@/components/admin/BookingCalendarClient";
import {
  DEFAULT_BOOKING_SOURCES,
  DIRECT_WEB_SOURCE_ID,
  type BookingSourceRecord,
  type RoomBlockRecord,
} from "@/lib/types/pms";

export const dynamic = "force-dynamic";

export default async function AdminCalendarPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/calendar");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  await expireStaleBookingHolds();

  const admin = createAdminClient();
  const [
    roomsRes,
    bookingsRes,
    blocksRes,
    connectionsRes,
    sourcesRes,
    usersRes,
    settings,
  ] = await Promise.all([
    admin.from("rooms").select("*").order("created_at", { ascending: false }),
    admin
      .from("bookings")
      .select("*, rooms(name), booking_sources(*)")
      .order("check_in", { ascending: true }),
    admin
      .from("room_blocks")
      .select("*")
      .order("start_date", { ascending: true }),
    admin
      .from("room_connections")
      .select("room_id, connected_room_id, connection_note"),
    admin
      .from("booking_sources")
      .select("*")
      .order("name", { ascending: true }),
    admin.auth.admin.listUsers({ perPage: 500 }),
    getPublicHotelSettings(),
  ]);

  const userEmailMap = new Map<string, string>();
  const userNameMap = new Map<string, string>();
  for (const u of usersRes.data?.users ?? []) {
    if (u.id && u.email) userEmailMap.set(u.id, u.email);
    const fullName =
      typeof u.user_metadata?.full_name === "string"
        ? u.user_metadata.full_name
        : "";
    if (u.id && fullName) userNameMap.set(u.id, fullName);
  }

  const sources: BookingSourceRecord[] =
    !sourcesRes.error && sourcesRes.data && sourcesRes.data.length > 0
      ? (sourcesRes.data as BookingSourceRecord[])
      : DEFAULT_BOOKING_SOURCES;
  const sourceMap = new Map(sources.map((s) => [s.id, s]));

  const roomRows = (roomsRes.data ?? []) as Array<Record<string, unknown>>;
  const roomNameMap = new Map(
    roomRows.map((r) => [String(r.id), String(r.name)])
  );

  const connectionsByRoom = new Map<string, string[]>();
  if (!connectionsRes.error) {
    for (const c of connectionsRes.data ?? []) {
      const fromId = String(c.room_id);
      const targetName = roomNameMap.get(String(c.connected_room_id));
      if (!targetName) continue;
      const arr = connectionsByRoom.get(fromId) ?? [];
      arr.push(targetName);
      connectionsByRoom.set(fromId, arr);
    }
  }

  const rooms: CalendarRoomItem[] = roomRows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    category: String(r.category ?? "Luxury"),
    price_per_night: Number(r.price_per_night ?? 0),
    connected_room_names: connectionsByRoom.get(String(r.id)) ?? [],
  }));

  const bookings: CalendarBookingItem[] = (
    (bookingsRes.data ?? []) as Array<Record<string, unknown>>
  )
    .filter((b) => {
      const st = String(b.status ?? "");
      return st !== "expired" && st !== "failed";
    })
    .map((b) => {
      const userId = b.user_id ? String(b.user_id) : null;
      const sourceId = b.booking_source_id
        ? String(b.booking_source_id)
        : DIRECT_WEB_SOURCE_ID;
      const source =
        (b.booking_sources as BookingSourceRecord | null | undefined) ??
        sourceMap.get(sourceId) ??
        DEFAULT_BOOKING_SOURCES[0];
      const totalCents =
        Number(b.amount_total_cents || 0) ||
        Math.round(Number(b.total_price || 0) * 100);
      const guestEmail =
        String(b.guest_email || "") ||
        (userId ? userEmailMap.get(userId) || "" : "");
      const guestName =
        String(b.guest_name || "") ||
        (userId ? userNameMap.get(userId) || "" : "") ||
        (guestEmail ? guestEmail.split("@")[0] : "Guest");

      return {
        id: String(b.id),
        room_id: String(b.room_id),
        room_name:
          (b.rooms as { name?: string } | null)?.name ||
          roomNameMap.get(String(b.room_id)) ||
          "Suite",
        check_in: String(b.check_in).slice(0, 10),
        check_out: String(b.check_out).slice(0, 10),
        nights: Number(b.nights || 1),
        status: String(b.status || "confirmed"),
        payment_status: String(b.payment_status || "pending"),
        currency: String(b.currency || settings.currency || "CAD"),
        amount_total_cents: totalCents,
        amount_paid_cents: Number(b.amount_paid_cents || 0),
        amount_refunded_cents: Number(b.amount_refunded_cents || 0),
        deposit_required_cents: Number(b.deposit_required_cents || 0),
        guest_name: guestName,
        guest_email: guestEmail,
        guest_phone: String(b.guest_phone || ""),
        internal_notes: String(b.internal_notes || ""),
        business_source_note: String(b.business_source_note || ""),
        source_name: source.name,
        source_color: source.color_hex,
        checked_in_at: b.checked_in_at ? String(b.checked_in_at) : null,
        checked_out_at: b.checked_out_at ? String(b.checked_out_at) : null,
        no_show_at: b.no_show_at ? String(b.no_show_at) : null,
      };
    });

  const blocks: RoomBlockRecord[] = blocksRes.error
    ? []
    : ((blocksRes.data ?? []) as RoomBlockRecord[]);

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <BookingCalendarClient
      initialRooms={rooms}
      initialBookings={bookings}
      initialBlocks={blocks}
      sources={sources}
      settings={settings}
      todayIso={todayIso}
    />
  );
}
