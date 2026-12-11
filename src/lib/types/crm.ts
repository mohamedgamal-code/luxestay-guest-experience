import { z } from "zod";

export const VIP_TIERS = ["standard", "returning", "vip"] as const;
export type VipTier = (typeof VIP_TIERS)[number];

export interface GuestProfileRecord {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  vip_tier: VipTier;
  preferences_notes: string;
  created_at?: string;
  updated_at?: string;
}

export interface GuestBookingBrief {
  bookingId: string;
  confirmationCode: string;
  roomName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  status: string;
  netPaidCents: number;
  currency: string;
}

export interface GuestCrmProfile {
  email: string;
  profileId: string | null;
  fullName: string;
  phone: string;
  vipTier: VipTier;
  isExplicitTier: boolean;
  preferencesNotes: string;
  completedStays: number;
  upcomingStays: number;
  cancelledStays: number;
  totalNights: number;
  /** Lifetime net spend = SUM(MAX(0, amount_paid_cents - amount_refunded_cents)) */
  lifetimeNetSpendCents: number;
  favoriteSuite: string | null;
  lastStayDate: string | null;
  nextStayDate: string | null;
  recentBookings: GuestBookingBrief[];
}

export const UpsertGuestProfileSchema = z.object({
  email: z.string().trim().email("Please enter a valid guest email.").max(160),
  full_name: z.string().trim().max(120).optional().default(""),
  phone: z.string().trim().max(40).optional().default(""),
  vip_tier: z.enum(VIP_TIERS).default("standard"),
  preferences_notes: z.string().trim().max(1000).optional().default(""),
});

export type UpsertGuestProfileInput = z.infer<typeof UpsertGuestProfileSchema>;
