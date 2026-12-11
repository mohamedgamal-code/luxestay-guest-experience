import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import AdminBookingsClient, {
  type AdminBookingItem,
} from "@/components/admin/AdminBookingsClient";
import type {
  BookingPaymentRecord,
  BookingRefundRecord,
} from "@/lib/types/payments";

export const dynamic = "force-dynamic";

export default async function AdminBookingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/bookings");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  const admin = createAdminClient();
  const [{ data: bookings }, { data: usersList }] = await Promise.all([
    admin
      .from("bookings")
      .select(
        "*, rooms(name), booking_sources(name, color_hex), booking_payments(*), booking_refunds(*)"
      )
      .order("created_at", { ascending: false }),
    admin.auth.admin.listUsers({ perPage: 500 }),
  ]);

  const emailMap = new Map<string, string>();
  const nameMap = new Map<string, string>();
  for (const u of usersList?.users ?? []) {
    if (u.id && u.email) emailMap.set(u.id, u.email);
    const fullName =
      typeof u.user_metadata?.full_name === "string"
        ? u.user_metadata.full_name
        : "";
    if (u.id && fullName) nameMap.set(u.id, fullName);
  }

  const items: AdminBookingItem[] = (bookings ?? []).map(
    (b: Record<string, unknown>) => {
      const totalCents =
        Number(b.amount_total_cents || 0) ||
        Math.round(Number(b.total_price || 0) * 100);
      const room = b.rooms as { name?: string } | null | undefined;
      const source = b.booking_sources as
        | { name?: string; color_hex?: string }
        | null
        | undefined;
      const userId = b.user_id ? String(b.user_id) : "";
      const guestEmail =
        String(b.guest_email || "") ||
        (userId ? emailMap.get(userId) || userId.slice(0, 8) : "Walk-in / Desk");
      const guestName =
        String(b.guest_name || "") ||
        (userId ? nameMap.get(userId) || "" : "") ||
        guestEmail;
      return {
        id: String(b.id),
        confirmation_code: b.confirmation_code
          ? String(b.confirmation_code)
          : undefined,
        user_id: userId,
        guest_name: guestName,
        guest_email: guestEmail,
        guest_phone: b.guest_phone ? String(b.guest_phone) : "",
        estimated_arrival_time: b.estimated_arrival_time
          ? String(b.estimated_arrival_time)
          : "",
        special_requests: b.special_requests ? String(b.special_requests) : "",
        pre_checkin_completed_at: b.pre_checkin_completed_at
          ? String(b.pre_checkin_completed_at)
          : null,
        valet_vehicle_plate: b.valet_vehicle_plate
          ? String(b.valet_vehicle_plate)
          : "",
        pillow_preference: b.pillow_preference
          ? String(b.pillow_preference)
          : "",
        welcome_beverage: b.welcome_beverage ? String(b.welcome_beverage) : "",
        pre_checkin_notes: b.pre_checkin_notes
          ? String(b.pre_checkin_notes)
          : "",
        source_name: source?.name || "Direct Website",
        source_color: source?.color_hex || "#d97706",
        room_name: room?.name || "Heritage Suite",
        check_in: String(b.check_in),
        check_out: String(b.check_out),
        nights: Number(b.nights || 1),
        status: String(b.status || "confirmed"),
        payment_status: String(b.payment_status || "pending"),
        currency: String(b.currency || "CAD"),
        amount_total_cents: totalCents,
        amount_paid_cents: Number(b.amount_paid_cents || 0),
        amount_refunded_cents: Number(b.amount_refunded_cents || 0),
        created_at: String(b.created_at || ""),
        payments: (b.booking_payments ?? []) as BookingPaymentRecord[],
        refunds: (b.booking_refunds ?? []) as BookingRefundRecord[],
      };
    }
  );

  return <AdminBookingsClient initialBookings={items} />;
}
