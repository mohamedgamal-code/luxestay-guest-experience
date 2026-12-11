import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { expireStaleBookingHolds } from "@/lib/services/bookingLedger";
import AdminReportsClient from "@/components/admin/AdminReportsClient";
import type {
  ReportBookingInput,
  ReportRoomInput,
} from "@/lib/services/reportsUtils";
import type { PricingLineItem } from "@/lib/types/payments";
import {
  DEFAULT_BOOKING_SOURCES,
  DIRECT_WEB_SOURCE_ID,
  type BookingSourceRecord,
  type RoomBlockRecord,
} from "@/lib/types/pms";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/reports");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  await expireStaleBookingHolds();

  const admin = createAdminClient();
  const [roomsRes, bookingsRes, blocksRes, sourcesRes, usersRes, settings] =
    await Promise.all([
      admin.from("rooms").select("id, name, category, price_per_night"),
      admin
        .from("bookings")
        .select("*, rooms(name)")
        .order("check_in", { ascending: false }),
      admin.from("room_blocks").select("*"),
      admin
        .from("booking_sources")
        .select("*")
        .order("name", { ascending: true }),
      admin.auth.admin.listUsers({ perPage: 500 }),
      getPublicHotelSettings(),
    ]);

  const emailMap = new Map<string, string>();
  const nameMap = new Map<string, string>();
  for (const u of usersRes.data?.users ?? []) {
    if (u.id && u.email) emailMap.set(u.id, u.email);
    const fullName =
      typeof u.user_metadata?.full_name === "string"
        ? u.user_metadata.full_name
        : "";
    if (u.id && fullName) nameMap.set(u.id, fullName);
  }

  const rooms: ReportRoomInput[] = (
    (roomsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    category: String(r.category ?? "Luxury"),
    price_per_night: Number(r.price_per_night ?? 0),
  }));

  const roomNameMap = new Map(rooms.map((r) => [r.id, r.name]));

  const sources: BookingSourceRecord[] =
    !sourcesRes.error && sourcesRes.data && sourcesRes.data.length > 0
      ? (sourcesRes.data as BookingSourceRecord[])
      : DEFAULT_BOOKING_SOURCES;

  const bookings: ReportBookingInput[] = (
    (bookingsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((b) => {
    const userId = b.user_id ? String(b.user_id) : "";
    const guestEmail =
      String(b.guest_email || "") ||
      (userId ? emailMap.get(userId) || "" : "");
    const guestName =
      String(b.guest_name || "") ||
      (userId ? nameMap.get(userId) || "" : "") ||
      (guestEmail ? guestEmail.split("@")[0] : "Guest");

    const totalCents =
      Number(b.amount_total_cents || 0) ||
      Math.round(Number(b.total_price || 0) * 100);

    return {
      id: String(b.id),
      room_id: String(b.room_id),
      room_name:
        (b.rooms as { name?: string } | null)?.name ||
        roomNameMap.get(String(b.room_id)) ||
        "Suite",
      guest_name: guestName,
      guest_email: guestEmail,
      check_in: String(b.check_in).slice(0, 10),
      check_out: String(b.check_out).slice(0, 10),
      nights: Number(b.nights || 1),
      status: String(b.status || "confirmed"),
      payment_status: String(b.payment_status || "pending"),
      currency: String(b.currency || settings.currency || "CAD"),
      subtotal_cents: Number(b.subtotal_cents || 0),
      tax_cents: Number(b.tax_cents || 0),
      fee_cents: Number(b.fee_cents || 0),
      amount_total_cents: totalCents,
      amount_paid_cents: Number(b.amount_paid_cents || 0),
      amount_refunded_cents: Number(b.amount_refunded_cents || 0),
      pricing_breakdown: Array.isArray(b.pricing_breakdown)
        ? (b.pricing_breakdown as PricingLineItem[])
        : [],
      booking_source_id: b.booking_source_id
        ? String(b.booking_source_id)
        : DIRECT_WEB_SOURCE_ID,
      business_source_note: String(b.business_source_note || ""),
      created_at: String(b.created_at || ""),
    };
  });

  const blocks: RoomBlockRecord[] = blocksRes.error
    ? []
    : ((blocksRes.data ?? []) as RoomBlockRecord[]);

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <AdminReportsClient
      rooms={rooms}
      bookings={bookings}
      blocks={blocks}
      initialSources={sources}
      currency={settings.currency || "CAD"}
      todayIso={todayIso}
    />
  );
}
