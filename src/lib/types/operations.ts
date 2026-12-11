import { z } from "zod";

export const HOUSEKEEPING_STATUSES = [
  "clean",
  "dirty",
  "in_progress",
  "inspecting",
  "out_of_service",
] as const;

export type HousekeepingStatus = (typeof HOUSEKEEPING_STATUSES)[number];

export const EMAIL_PROVIDERS = ["outbox_only", "resend"] as const;
export type EmailProviderMode = (typeof EMAIL_PROVIDERS)[number];

export const EMAIL_TEMPLATES = [
  "booking_confirmed",
  "booking_cancelled",
  "pre_arrival",
  "cleaner_turnover",
  "housekeeping_digest",
  "waitlist_available",
  "gift_voucher",
  "concierge_message",
  "concierge_scheduled",
  "test",
] as const;

export type EmailTemplateKey = (typeof EMAIL_TEMPLATES)[number];

export interface EmailLogRecord {
  id: string;
  booking_id: string | null;
  template: EmailTemplateKey;
  recipient_email: string;
  subject: string;
  provider: string;
  status: "sent" | "logged" | "failed";
  provider_message_id: string | null;
  error_message: string | null;
  created_at: string;
}

export type OccupancyMovement =
  | "back_to_back_turnover"
  | "arriving_today"
  | "departing_today"
  | "in_house"
  | "vacant";

export interface HousekeepingBoardItem {
  roomId: string;
  roomNumber: string;
  roomName: string;
  category: string;
  floorLabel: string;
  housekeepingStatus: HousekeepingStatus;
  housekeepingNotes: string;
  assignedTo: string;
  assignedCleanerEmail: string;
  lastCleaningAlertAt: string | null;
  updatedAt: string | null;
  movement: OccupancyMovement;
  arrivingGuest: {
    bookingId: string;
    confirmationCode: string;
    guestName: string;
    eta: string;
    specialRequests: string;
    status: string;
    preCheckinCompletedAt?: string | null;
    valetVehiclePlate?: string;
    pillowPreference?: string;
    welcomeBeverage?: string;
    preCheckinNotes?: string;
  } | null;
  departingGuest: {
    bookingId: string;
    confirmationCode: string;
    guestName: string;
    status: string;
  } | null;
  inHouseGuest: {
    bookingId: string;
    confirmationCode: string;
    guestName: string;
    checkOut: string;
    status: string;
  } | null;
  arrivalAtRisk: boolean;
}

export interface HousekeepingBoardSummary {
  totalSuites: number;
  cleanCount: number;
  dirtyCount: number;
  inProgressCount: number;
  inspectingCount: number;
  outOfServiceCount: number;
  arrivalsToday: number;
  departuresToday: number;
  turnoversToday: number;
  arrivalsAtRisk: number;
}

export const UpdateHousekeepingSchema = z.object({
  roomId: z.string().min(1),
  status: z.enum(HOUSEKEEPING_STATUSES),
  assignedTo: z.string().trim().max(80).optional().default(""),
  assignedCleanerEmail: z
    .string()
    .trim()
    .max(160)
    .refine(
      (val) => val === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val),
      { message: "Assigned cleaner email must be a valid email address." }
    )
    .optional()
    .default(""),
  notes: z.string().trim().max(400).optional().default(""),
  notifyCleaner: z.boolean().optional().default(false),
});

export const TriggerBookingEmailSchema = z.object({
  bookingId: z.string().min(1),
  template: z.enum(["booking_confirmed", "pre_arrival"]),
});

export const WAITLIST_STATUSES = [
  "active",
  "notified",
  "expired",
  "unsubscribed",
] as const;

export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];

export interface WaitlistEntryRecord {
  id: string;
  room_id: string;
  room_name?: string;
  guest_name: string;
  guest_email: string;
  check_in: string;
  check_out: string;
  status: WaitlistStatus;
  notified_at: string | null;
  created_at: string;
}

export const CreateWaitlistSchema = z.object({
  roomId: z.string().min(1),
  guestName: z.string().trim().min(2, "Please enter your name.").max(100),
  guestEmail: z
    .string()
    .trim()
    .email("Please enter a valid email address.")
    .max(160),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid check-in date."),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid check-out date."),
});
