import { z } from "zod";

/**
 * Extended booking lifecycle statuses (QloApps 1.8.0 parity + Square hold/refund states).
 */
export const BOOKING_LIFECYCLE_STATUSES = [
  "pending_payment",
  "confirmed",
  "checked_in",
  "checked_out",
  "no_show",
  "cancelling",
  "cancelled",
  "expired",
  "failed",
] as const;

export type BookingLifecycleStatus =
  (typeof BOOKING_LIFECYCLE_STATUSES)[number];

/**
 * Statuses that actively block suite inventory from overlapping reservations.
 */
export const ACTIVE_OCCUPANCY_STATUSES = [
  "confirmed",
  "pending_payment",
  "checked_in",
] as const;

export type ActiveOccupancyStatus = (typeof ACTIVE_OCCUPANCY_STATUSES)[number];

export const ACTIVE_OCCUPANCY_STATUS_SET = new Set<string>(
  ACTIVE_OCCUPANCY_STATUSES
);

/**
 * Booking source categories for Source & Business Source Attribution.
 */
export const BOOKING_SOURCE_CATEGORIES = [
  "direct",
  "walk_in",
  "phone",
  "corporate",
  "travel_agent",
  "ota",
  "metasearch",
] as const;

export type BookingSourceCategory = (typeof BOOKING_SOURCE_CATEGORIES)[number];

export interface BookingSourceRecord {
  id: string;
  code: string;
  name: string;
  category: BookingSourceCategory;
  commission_rate: number;
  color_hex: string;
  is_active: boolean;
  created_at?: string;
}

export const CreateBookingSourceSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(
      /^[a-z0-9_]+$/,
      "Code must be lowercase letters, numbers, or underscores."
    ),
  name: z.string().trim().min(2).max(80),
  category: z.enum(BOOKING_SOURCE_CATEGORIES),
  commission_rate: z.number().min(0).max(0.5).default(0),
  color_hex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a 6-digit hex code.")
    .default("#0f172a"),
  is_active: z.boolean().default(true),
});

/**
 * Stable UUIDs for pre-seeded booking sources so SQL migrations and Local Dev Mode match 1:1.
 */
export const DEFAULT_BOOKING_SOURCES: BookingSourceRecord[] = [
  {
    id: "22222222-2222-4222-8222-222222222201",
    code: "direct_web",
    name: "Direct Website",
    category: "direct",
    commission_rate: 0,
    color_hex: "#d97706",
    is_active: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222202",
    code: "walk_in",
    name: "Walk-In",
    category: "walk_in",
    commission_rate: 0,
    color_hex: "#059669",
    is_active: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222203",
    code: "phone",
    name: "Phone Reservation",
    category: "phone",
    commission_rate: 0,
    color_hex: "#0284c7",
    is_active: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222204",
    code: "corporate",
    name: "Corporate Account",
    category: "corporate",
    commission_rate: 0,
    color_hex: "#4f46e5",
    is_active: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222205",
    code: "travel_agent",
    name: "Travel Agent",
    category: "travel_agent",
    commission_rate: 0.1,
    color_hex: "#7c3aed",
    is_active: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222206",
    code: "google_hotels",
    name: "Google Hotels",
    category: "metasearch",
    commission_rate: 0,
    color_hex: "#2563eb",
    is_active: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222207",
    code: "booking_com",
    name: "Booking.com",
    category: "ota",
    commission_rate: 0.15,
    color_hex: "#1d4ed8",
    is_active: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222208",
    code: "airbnb",
    name: "Airbnb",
    category: "ota",
    commission_rate: 0.14,
    color_hex: "#e11d48",
    is_active: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222209",
    code: "expedia",
    name: "Expedia",
    category: "ota",
    commission_rate: 0.18,
    color_hex: "#ca8a04",
    is_active: true,
  },
  {
    id: "22222222-2222-4222-8222-222222222210",
    code: "vrbo",
    name: "VRBO",
    category: "ota",
    commission_rate: 0.12,
    color_hex: "#0d9488",
    is_active: true,
  },
];

export const DIRECT_WEB_SOURCE_ID = DEFAULT_BOOKING_SOURCES[0].id;

/**
 * Independent room blackout / maintenance / OTA sync date blocks.
 */
export const ROOM_BLOCK_TYPES = [
  "maintenance",
  "owner_hold",
  "renovation",
  "ota_sync",
] as const;

export type RoomBlockType = (typeof ROOM_BLOCK_TYPES)[number];

export interface RoomBlockRecord {
  id: string;
  room_id: string;
  start_date: string;
  end_date: string;
  block_type: RoomBlockType;
  reason: string;
  channel_connection_id: string | null;
  external_uid: string | null;
  created_by: string | null;
  created_at: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const CreateRoomBlockSchema = z
  .object({
    room_id: z.string().uuid("Valid suite ID is required."),
    start_date: z.string().regex(ISO_DATE_RE, "Start date must be YYYY-MM-DD."),
    end_date: z.string().regex(ISO_DATE_RE, "End date must be YYYY-MM-DD."),
    block_type: z.enum(ROOM_BLOCK_TYPES).default("maintenance"),
    reason: z.string().trim().max(240).default(""),
  })
  .refine((v) => v.end_date > v.start_date, {
    message: "End date must be after start date.",
    path: ["end_date"],
  });

/**
 * Bidirectional connected / adjoining suite link.
 */
export interface RoomConnectionRecord {
  room_id: string;
  connected_room_id: string;
  connection_note: string;
  created_at?: string;
}

/**
 * Channel Manager & OTA Connections.
 */
export const CHANNEL_PROVIDERS = [
  "airbnb",
  "booking_com",
  "expedia",
  "vrbo",
  "google_hotels",
  "custom_ical",
  "channel_api",
] as const;

export type ChannelProvider = (typeof CHANNEL_PROVIDERS)[number];

export interface ChannelConnectionRecord {
  id: string;
  room_id: string | null;
  provider: ChannelProvider;
  display_name: string;
  ical_import_url: string;
  export_token_hash: string;
  is_enabled: boolean;
  last_synced_at: string | null;
  last_sync_status: "idle" | "success" | "warning" | "error";
  last_sync_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChannelSyncLogRecord {
  id: string;
  channel_connection_id: string | null;
  direction: "import" | "export" | "webhook" | "api";
  status: "success" | "warning" | "error";
  events_processed: number;
  blocks_created: number;
  blocks_removed: number;
  message: string;
  created_at: string;
}

/**
 * Unified blocked date range returned by availabilityService for checkout & calendar views.
 * Uses half-open [checkIn, checkOut) semantics so same-day turnover is always allowed.
 */
export interface BlockedDateRange {
  id: string;
  checkIn: string;
  checkOut: string;
  kind: "booking" | RoomBlockType;
  status?: string;
  reason?: string;
}
