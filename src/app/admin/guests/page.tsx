import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import {
  aggregateGuestCrmProfiles,
  type RawCrmBooking,
} from "@/lib/services/guestCrmUtils";
import AdminGuestsClient from "@/components/admin/AdminGuestsClient";
import type { GuestProfileRecord, VipTier } from "@/lib/types/crm";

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

export default async function AdminGuestsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/guests");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  const admin = createAdminClient();
  const [bookingsRes, profilesRes, settings] = await Promise.all([
    admin
      .from("bookings")
      .select(
        "id, confirmation_code, guest_name, guest_email, guest_phone, check_in, check_out, nights, status, amount_paid_cents, amount_refunded_cents, currency, rooms(name)"
      )
      .order("check_in", { ascending: false })
      .limit(2000),
    admin.from("guest_profiles").select("*").limit(1000),
    getPublicHotelSettings(),
  ]);

  const rawBookings: RawCrmBooking[] = (
    (bookingsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((b) => {
    const roomObj = b.rooms as { name?: string } | null | undefined;
    return {
      id: String(b.id),
      confirmation_code: b.confirmation_code
        ? String(b.confirmation_code)
        : null,
      guest_name: b.guest_name ? String(b.guest_name) : null,
      guest_email: b.guest_email ? String(b.guest_email) : null,
      guest_phone: b.guest_phone ? String(b.guest_phone) : null,
      room_name: roomObj?.name || "Heritage Suite",
      check_in: String(b.check_in ?? ""),
      check_out: String(b.check_out ?? ""),
      nights: Number(b.nights ?? 1) || 1,
      status: String(b.status ?? "confirmed"),
      amount_paid_cents: Number(b.amount_paid_cents ?? 0) || 0,
      amount_refunded_cents: Number(b.amount_refunded_cents ?? 0) || 0,
      currency: String(b.currency ?? settings.currency ?? "CAD"),
    };
  });

  const storedProfiles: GuestProfileRecord[] = profilesRes.error
    ? []
    : ((profilesRes.data ?? []) as Array<Record<string, unknown>>).map((p) => ({
        id: String(p.id),
        email: String(p.email ?? "").toLowerCase(),
        full_name: String(p.full_name ?? ""),
        phone: String(p.phone ?? ""),
        vip_tier: (p.vip_tier === "vip" || p.vip_tier === "returning"
          ? p.vip_tier
          : "standard") as VipTier,
        preferences_notes: String(p.preferences_notes ?? ""),
        created_at: p.created_at ? String(p.created_at) : undefined,
        updated_at: p.updated_at ? String(p.updated_at) : undefined,
      }));

  const todayStr = getTodayInTimezone(settings.timezone || "America/Vancouver");
  const guests = aggregateGuestCrmProfiles({
    bookings: rawBookings,
    profiles: storedProfiles,
    todayStr,
  });

  return (
    <AdminGuestsClient
      initialGuests={guests}
      currency={settings.currency || "CAD"}
    />
  );
}
