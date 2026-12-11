import type {
  GuestBookingBrief,
  GuestCrmProfile,
  GuestProfileRecord,
  VipTier,
} from "../types/crm.ts";

export interface RawCrmBooking {
  id: string;
  confirmation_code?: string | null;
  guest_name?: string | null;
  guest_email?: string | null;
  guest_phone?: string | null;
  room_name?: string | null;
  check_in: string;
  check_out: string;
  nights?: number | null;
  status: string;
  amount_paid_cents?: number | null;
  amount_refunded_cents?: number | null;
  currency?: string | null;
}

const VIP_TIER_RANK: Record<VipTier, number> = {
  vip: 0,
  returning: 1,
  standard: 2,
};

export function normalizeCrmEmail(email: string | null | undefined): string {
  if (!email) return "";
  const cleaned = email.trim().toLowerCase();
  return cleaned.includes("@") ? cleaned : "";
}

/**
 * Pure CRM aggregator grouping bookings & persisted guest_profiles by
 * normalized email. Computes strictly NET lifetime spend (paid - refunded)
 * rather than gross charges.
 */
export function aggregateGuestCrmProfiles(params: {
  bookings: RawCrmBooking[];
  profiles: GuestProfileRecord[];
  todayStr: string;
}): GuestCrmProfile[] {
  const { bookings, profiles, todayStr } = params;
  const today = todayStr.slice(0, 10);

  const profileByEmail = new Map<string, GuestProfileRecord>();
  for (const p of profiles) {
    const key = normalizeCrmEmail(p.email);
    if (key) profileByEmail.set(key, p);
  }

  const bookingsByEmail = new Map<string, RawCrmBooking[]>();
  for (const b of bookings) {
    const key = normalizeCrmEmail(b.guest_email);
    if (!key) continue;
    const list = bookingsByEmail.get(key) ?? [];
    list.push(b);
    bookingsByEmail.set(key, list);
  }

  const allEmails = new Set<string>([
    ...profileByEmail.keys(),
    ...bookingsByEmail.keys(),
  ]);

  const result: GuestCrmProfile[] = [];

  for (const email of allEmails) {
    const stored = profileByEmail.get(email) ?? null;
    const guestBookings = (bookingsByEmail.get(email) ?? []).sort((a, b) =>
      String(b.check_in).localeCompare(String(a.check_in))
    );

    let completedStays = 0;
    let upcomingStays = 0;
    let cancelledStays = 0;
    let totalNights = 0;
    let lifetimeNetSpendCents = 0;
    let lastStayDate: string | null = null;
    let nextStayDate: string | null = null;

    let inferredName = "";
    let inferredPhone = "";
    const suiteCounts = new Map<string, number>();
    const recentBookings: GuestBookingBrief[] = [];

    for (const b of guestBookings) {
      if (!inferredName && b.guest_name?.trim()) {
        inferredName = b.guest_name.trim();
      }
      if (!inferredPhone && b.guest_phone?.trim()) {
        inferredPhone = b.guest_phone.trim();
      }

      const status = String(b.status || "");
      const checkIn = String(b.check_in || "").slice(0, 10);
      const checkOut = String(b.check_out || "").slice(0, 10);
      const nights = Math.max(1, Number(b.nights ?? 1) || 1);
      const paid = Math.max(0, Number(b.amount_paid_cents ?? 0) || 0);
      const refunded = Math.max(0, Number(b.amount_refunded_cents ?? 0) || 0);
      const netPaidCents = Math.max(0, paid - refunded);
      const roomName = (b.room_name || "Heritage Suite").trim();

      lifetimeNetSpendCents += netPaidCents;

      if (status === "cancelled" || status === "no_show") {
        cancelledStays += 1;
      } else if (
        status === "checked_out" ||
        ((status === "confirmed" || status === "checked_in") &&
          checkOut <= today)
      ) {
        completedStays += 1;
        totalNights += nights;
        suiteCounts.set(roomName, (suiteCounts.get(roomName) ?? 0) + 1);
        if (!lastStayDate || checkIn > lastStayDate) {
          lastStayDate = checkIn;
        }
      } else if (status === "confirmed" || status === "checked_in") {
        upcomingStays += 1;
        totalNights += nights;
        suiteCounts.set(roomName, (suiteCounts.get(roomName) ?? 0) + 1);
        if (!nextStayDate || checkIn < nextStayDate) {
          nextStayDate = checkIn;
        }
      }

      if (recentBookings.length < 10) {
        recentBookings.push({
          bookingId: String(b.id),
          confirmationCode:
            b.confirmation_code || `PS-${String(b.id).slice(0, 6).toUpperCase()}`,
          roomName,
          checkIn,
          checkOut,
          nights,
          status,
          netPaidCents,
          currency: String(b.currency || "CAD").toUpperCase(),
        });
      }
    }

    let favoriteSuite: string | null = null;
    let maxSuiteCount = 0;
    for (const [suite, count] of suiteCounts.entries()) {
      if (count > maxSuiteCount) {
        maxSuiteCount = count;
        favoriteSuite = suite;
      }
    }

    const totalActiveStays = completedStays + upcomingStays;
    const autoTier: VipTier =
      lifetimeNetSpendCents >= 250000 || completedStays >= 3
        ? "vip"
        : totalActiveStays >= 2
          ? "returning"
          : "standard";

    const vipTier: VipTier = stored ? stored.vip_tier : autoTier;

    result.push({
      email,
      profileId: stored?.id ?? null,
      fullName: stored?.full_name?.trim() || inferredName || email,
      phone: stored?.phone?.trim() || inferredPhone,
      vipTier,
      isExplicitTier: Boolean(stored),
      preferencesNotes: stored?.preferences_notes ?? "",
      completedStays,
      upcomingStays,
      cancelledStays,
      totalNights,
      lifetimeNetSpendCents,
      favoriteSuite,
      lastStayDate,
      nextStayDate,
      recentBookings,
    });
  }

  result.sort((a, b) => {
    const tierDiff = VIP_TIER_RANK[a.vipTier] - VIP_TIER_RANK[b.vipTier];
    if (tierDiff !== 0) return tierDiff;
    if (b.lifetimeNetSpendCents !== a.lifetimeNetSpendCents) {
      return b.lifetimeNetSpendCents - a.lifetimeNetSpendCents;
    }
    return b.completedStays + b.upcomingStays - (a.completedStays + a.upcomingStays);
  });

  return result;
}
