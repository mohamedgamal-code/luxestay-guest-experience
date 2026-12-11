import "server-only";

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_HOTEL_SETTINGS } from "@/lib/types/payments";
import {
  ACTIVE_OCCUPANCY_STATUS_SET,
  DEFAULT_BOOKING_SOURCES,
  DIRECT_WEB_SOURCE_ID,
} from "@/lib/types/pms";
import { LOCAL_USERS } from "@/lib/localDevMode";
import { DEFAULT_MESSAGE_TEMPLATES } from "@/lib/services/messagingUtils";

interface LocalDbSchema {
  profiles: Array<Record<string, unknown>>;
  rooms: Array<Record<string, unknown>>;
  room_images: Array<Record<string, unknown>>;
  hotel_settings: Array<Record<string, unknown>>;
  bookings: Array<Record<string, unknown>>;
  booking_payments: Array<Record<string, unknown>>;
  booking_refunds: Array<Record<string, unknown>>;
  square_webhook_events: Array<Record<string, unknown>>;
  booking_sources: Array<Record<string, unknown>>;
  room_blocks: Array<Record<string, unknown>>;
  room_connections: Array<Record<string, unknown>>;
  channel_connections: Array<Record<string, unknown>>;
  channel_sync_logs: Array<Record<string, unknown>>;
  rate_rules: Array<Record<string, unknown>>;
  promo_codes: Array<Record<string, unknown>>;
  stay_addons: Array<Record<string, unknown>>;
  email_logs: Array<Record<string, unknown>>;
  guest_inquiries: Array<Record<string, unknown>>;
  suite_reviews: Array<Record<string, unknown>>;
  availability_waitlist: Array<Record<string, unknown>>;
  gift_vouchers: Array<Record<string, unknown>>;
  gift_voucher_redemptions: Array<Record<string, unknown>>;
  guest_profiles: Array<Record<string, unknown>>;
  booking_groups: Array<Record<string, unknown>>;
  booking_messages: Array<Record<string, unknown>>;
  message_templates: Array<Record<string, unknown>>;
}

type TableName = keyof LocalDbSchema;

const DATA_DIR = path.join(process.cwd(), ".local-data");
const DB_FILE = path.join(DATA_DIR, "db.json");
const VAULT_FILE = path.join(DATA_DIR, "vault.json");
const UPLOADS_DIR = path.join(process.cwd(), "public", "uploads");

function createInitialDb(): LocalDbSchema {
  const now = new Date().toISOString();
  const room1 = "11111111-1111-4111-8111-111111111101";
  const room2 = "11111111-1111-4111-8111-111111111102";
  const room3 = "11111111-1111-4111-8111-111111111103";

  return {
    profiles: [
      {
        id: LOCAL_USERS.admin.id,
        role: "admin",
        full_name: LOCAL_USERS.admin.user_metadata.full_name,
        avatar_url: null,
        created_at: now,
      },
      {
        id: LOCAL_USERS.guest.id,
        role: "user",
        full_name: LOCAL_USERS.guest.user_metadata.full_name,
        avatar_url: null,
        created_at: now,
      },
    ],
    rooms: [
      {
        id: room1,
        slug: "the-laurentian-penthouse",
        room_number: "PH-01",
        name: "The Laurentian Penthouse",
        short_description:
          "Top-floor corner penthouse with panoramic Coal Harbour & North Shore Mountain terrace.",
        description:
          "Expansive top-floor sanctuary overlooking Coal Harbour and the North Shore Mountains, featuring a private wraparound terrace, gas fireplace, heated Calacatta marble floors, deep soaking tub, and dedicated concierge service.",
        price_per_night: 540,
        category: "Luxury",
        status: "active",
        capacity: 4,
        max_adults: 4,
        max_children: 2,
        size_sqft: 1280,
        bathrooms: 2.0,
        floor_label: "Penthouse Floor",
        view_type: "Ocean & Mountain View",
        bed_configuration: [
          { type: "king", count: 1 },
          { type: "sofa_bed", count: 1 },
        ],
        amenities: [
          "italian_linens",
          "blackout_drapes",
          "climate_control",
          "fireplace",
          "soundproofing",
          "soaking_tub",
          "rain_shower",
          "heated_floors",
          "robes_slippers",
          "gigabit_wifi",
          "smart_tv",
          "workspace",
          "in_room_safe",
          "espresso_bar",
          "curated_minibar",
          "room_service",
          "private_terrace",
          "floor_to_ceiling_windows",
        ],
        highlights: [
          "Private wraparound terrace with North Shore views",
          "Heated Calacatta marble bathroom & deep soaking tub",
          "Curated Okanagan Valley wine bar & espresso station",
        ],
        pet_friendly: true,
        accessible: false,
        smoking_allowed: false,
        min_nights: 1,
        max_nights: 30,
        sort_order: 1,
        image_url:
          "https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=1400&q=80",
        is_featured: true,
        created_at: now,
        updated_at: now,
      },
      {
        id: room2,
        slug: "harbour-view-king-suite",
        room_number: "804",
        name: "Harbour View King Suite",
        short_description:
          "Sunlit waterfront corner suite with floor-to-ceiling windows and spa soaking tub.",
        description:
          "Sunlit corner suite above Burrard Inlet featuring a bespoke king bed dressed in Frette Italian linens, freestanding soaking tub, artisan Vancouver espresso bar, and tranquil waterfront vistas.",
        price_per_night: 320,
        category: "Suite",
        status: "active",
        capacity: 2,
        max_adults: 2,
        max_children: 1,
        size_sqft: 640,
        bathrooms: 1.5,
        floor_label: "Floor 8",
        view_type: "Harbour View",
        bed_configuration: [{ type: "king", count: 1 }],
        amenities: [
          "italian_linens",
          "blackout_drapes",
          "climate_control",
          "soundproofing",
          "soaking_tub",
          "rain_shower",
          "robes_slippers",
          "gigabit_wifi",
          "smart_tv",
          "workspace",
          "in_room_safe",
          "espresso_bar",
          "curated_minibar",
          "floor_to_ceiling_windows",
        ],
        highlights: [
          "Corner floor-to-ceiling Burrard Inlet vistas",
          "Freestanding deep soaking tub & rain shower",
          "Locally roasted Vancouver espresso bar",
        ],
        pet_friendly: true,
        accessible: true,
        smoking_allowed: false,
        min_nights: 1,
        max_nights: 60,
        sort_order: 2,
        image_url:
          "https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1400&q=80",
        is_featured: true,
        created_at: now,
        updated_at: now,
      },
      {
        id: room3,
        slug: "heritage-garden-loft",
        room_number: "302",
        name: "Heritage Garden Loft",
        short_description:
          "Architectural courtyard loft with custom Pacific Northwest oak millwork.",
        description:
          "Warm architectural loft overlooking our cedar-lined private courtyard garden, designed with custom Pacific Northwest white-oak millwork, spa-inspired rain shower, and quiet workspace.",
        price_per_night: 245,
        category: "Standard",
        status: "active",
        capacity: 2,
        max_adults: 2,
        max_children: 0,
        size_sqft: 495,
        bathrooms: 1.0,
        floor_label: "Floor 3",
        view_type: "Courtyard Garden",
        bed_configuration: [{ type: "queen", count: 1 }],
        amenities: [
          "italian_linens",
          "blackout_drapes",
          "climate_control",
          "rain_shower",
          "robes_slippers",
          "gigabit_wifi",
          "smart_tv",
          "workspace",
          "in_room_safe",
          "espresso_bar",
          "roll_in_shower",
        ],
        highlights: [
          "Quiet cedar courtyard garden views",
          "Custom Pacific Northwest white-oak millwork",
          "Step-free accessible rain shower & wide doorways",
        ],
        pet_friendly: false,
        accessible: true,
        smoking_allowed: false,
        min_nights: 1,
        max_nights: 60,
        sort_order: 3,
        image_url:
          "https://images.unsplash.com/photo-1618773928121-c32242e63f39?auto=format&fit=crop&w=1400&q=80",
        is_featured: true,
        created_at: now,
        updated_at: now,
      },
    ],
    room_images: [
      // Laurentian Penthouse gallery
      {
        id: "33333333-3333-4333-8333-333333333101",
        room_id: room1,
        url: "https://images.unsplash.com/photo-1631049307264-da0ec9d70304?auto=format&fit=crop&w=1400&q=80",
        storage_path: "",
        alt_text: "The Laurentian Penthouse primary bedroom",
        caption: "Primary king bedroom with bespoke walnut headboard",
        category: "bedroom",
        is_cover: true,
        sort_order: 0,
        created_at: now,
      },
      {
        id: "33333333-3333-4333-8333-333333333102",
        room_id: room1,
        url: "https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&w=1400&q=80",
        storage_path: "",
        alt_text: "The Laurentian Penthouse living lounge",
        caption: "Sun-filled living lounge with seating area",
        category: "living",
        is_cover: false,
        sort_order: 1,
        created_at: now,
      },
      {
        id: "33333333-3333-4333-8333-333333333103",
        room_id: room1,
        url: "https://images.unsplash.com/photo-1552321554-5fefe8c9ef14?auto=format&fit=crop&w=1400&q=80",
        storage_path: "",
        alt_text: "The Laurentian Penthouse marble spa bath",
        caption: "Heated marble bathroom with freestanding soaking tub",
        category: "bathroom",
        is_cover: false,
        sort_order: 2,
        created_at: now,
      },
      {
        id: "33333333-3333-4333-8333-333333333104",
        room_id: room1,
        url: "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=1400&q=80",
        storage_path: "",
        alt_text: "The Laurentian Penthouse terrace view",
        caption: "Private upper-floor lounge and panoramic windows",
        category: "view",
        is_cover: false,
        sort_order: 3,
        created_at: now,
      },
      // Harbour View King Suite gallery
      {
        id: "33333333-3333-4333-8333-333333333201",
        room_id: room2,
        url: "https://images.unsplash.com/photo-1590490360182-c33d57733427?auto=format&fit=crop&w=1400&q=80",
        storage_path: "",
        alt_text: "Harbour View King Suite bedroom",
        caption: "Corner king suite dressed in Frette Italian linens",
        category: "bedroom",
        is_cover: true,
        sort_order: 0,
        created_at: now,
      },
      {
        id: "33333333-3333-4333-8333-333333333202",
        room_id: room2,
        url: "https://images.unsplash.com/photo-1584622650111-993a426fbf0a?auto=format&fit=crop&w=1400&q=80",
        storage_path: "",
        alt_text: "Harbour View King Suite bathroom",
        caption: "Spa-inspired bathroom with deep soaking tub",
        category: "bathroom",
        is_cover: false,
        sort_order: 1,
        created_at: now,
      },
      {
        id: "33333333-3333-4333-8333-333333333203",
        room_id: room2,
        url: "https://images.unsplash.com/photo-1578683010236-d716f9a3f461?auto=format&fit=crop&w=1400&q=80",
        storage_path: "",
        alt_text: "Harbour View King Suite seating nook",
        caption: "Morning coffee nook with waterfront light",
        category: "living",
        is_cover: false,
        sort_order: 2,
        created_at: now,
      },
      // Heritage Garden Loft gallery
      {
        id: "33333333-3333-4333-8333-333333333301",
        room_id: room3,
        url: "https://images.unsplash.com/photo-1618773928121-c32242e63f39?auto=format&fit=crop&w=1400&q=80",
        storage_path: "",
        alt_text: "Heritage Garden Loft bedroom",
        caption: "Warm Pacific Northwest oak millwork and queen bed",
        category: "bedroom",
        is_cover: true,
        sort_order: 0,
        created_at: now,
      },
      {
        id: "33333333-3333-4333-8333-333333333302",
        room_id: room3,
        url: "https://images.unsplash.com/photo-1507652313519-d4e9174996dd?auto=format&fit=crop&w=1400&q=80",
        storage_path: "",
        alt_text: "Heritage Garden Loft bath",
        caption: "Step-free spa bathroom with rain shower",
        category: "bathroom",
        is_cover: false,
        sort_order: 1,
        created_at: now,
      },
      {
        id: "33333333-3333-4333-8333-333333333303",
        room_id: room3,
        url: "https://images.unsplash.com/photo-1596394516093-501ba68a0ba6?auto=format&fit=crop&w=1400&q=80",
        storage_path: "",
        alt_text: "Heritage Garden Loft desk and details",
        caption: "Quiet courtyard study desk and espresso station",
        category: "amenity",
        is_cover: false,
        sort_order: 2,
        created_at: now,
      },
    ],
    hotel_settings: [
      {
        id: 1,
        ...DEFAULT_HOTEL_SETTINGS,
        updated_at: now,
        updated_by: LOCAL_USERS.admin.id,
      },
    ],
    bookings: [],
    booking_payments: [],
    booking_refunds: [],
    square_webhook_events: [],
    booking_sources: DEFAULT_BOOKING_SOURCES.map((s) => ({
      ...s,
      created_at: now,
    })),
    room_blocks: [],
    room_connections: [
      {
        room_id: room1,
        connected_room_id: room2,
        connection_note: "Connecting interior door",
      },
      {
        room_id: room2,
        connected_room_id: room1,
        connection_note: "Connecting interior door",
      },
    ],
    booking_groups: [],
    booking_messages: [],
    message_templates: DEFAULT_MESSAGE_TEMPLATES.map((t) => ({
      ...t,
      created_at: now,
      updated_at: now,
    })),
    channel_connections: [],
    channel_sync_logs: [],
    rate_rules: [
      {
        id: "44444444-4444-4444-8444-444444444401",
        name: "Weekend Rate (Fri–Sat +15%)",
        room_id: null,
        rule_type: "weekend",
        adjustment_type: "percent",
        adjustment_value: 15,
        start_date: null,
        end_date: null,
        days_of_week: [5, 6],
        min_nights: 1,
        priority: 10,
        is_active: true,
        created_at: now,
      },
      {
        id: "44444444-4444-4444-8444-444444444402",
        name: "Extended Stay 4+ Nights (-10%)",
        room_id: null,
        rule_type: "los_discount",
        adjustment_type: "percent",
        adjustment_value: 10,
        start_date: null,
        end_date: null,
        days_of_week: [],
        min_nights: 4,
        priority: 5,
        is_active: true,
        created_at: now,
      },
    ],
    promo_codes: [
      {
        id: "55555555-5555-4555-8555-555555555501",
        code: "DIRECT10",
        description: "10% off direct Pender & Silk bookings",
        discount_type: "percent",
        discount_value: 10,
        min_nights: 1,
        valid_from: null,
        valid_to: null,
        max_uses: null,
        times_used: 0,
        is_active: true,
        created_at: now,
      },
      {
        id: "55555555-5555-4555-8555-555555555502",
        code: "PENDER50",
        description: "CA$50 off stays of 2 or more nights",
        discount_type: "fixed_cents",
        discount_value: 5000,
        min_nights: 2,
        valid_from: null,
        valid_to: null,
        max_uses: 100,
        times_used: 0,
        is_active: true,
        created_at: now,
      },
    ],
    stay_addons: [
      {
        id: "66666666-6666-4666-8666-666666666601",
        name: "YVR Private Electric Sedan Transfer",
        description: "Chauffeured pickup from Vancouver International Airport to 142 East Pender.",
        price_cents: 9500,
        pricing_mode: "per_stay",
        is_active: true,
        sort_order: 1,
        created_at: now,
      },
      {
        id: "66666666-6666-4666-8666-666666666602",
        name: "Late Check-Out (2:00 PM)",
        description: "Unhurried final morning with guaranteed 14:00 suite departure.",
        price_cents: 4500,
        pricing_mode: "per_stay",
        is_active: true,
        sort_order: 2,
        created_at: now,
      },
      {
        id: "66666666-6666-4666-8666-666666666603",
        name: "BC Wine & Gongfu Tea Welcome",
        description: "Chilled Okanagan Valley pinot gris & single-origin Wuyi oolong service on arrival.",
        price_cents: 6500,
        pricing_mode: "per_stay",
        is_active: true,
        sort_order: 3,
        created_at: now,
      },
      {
        id: "66666666-6666-4666-8666-666666666604",
        name: "Overnight Valet Parking",
        description: "Secured underground valet parking with EV charging access.",
        price_cents: 3800,
        pricing_mode: "per_night",
        is_active: true,
        sort_order: 4,
        created_at: now,
      },
    ],
    email_logs: [],
    guest_inquiries: [],
    availability_waitlist: [],
    gift_vouchers: [
      {
        id: "88888888-8888-4888-8888-888888888801",
        code: "GIFT-PS-SAMPLE",
        initial_amount_cents: 25000,
        remaining_amount_cents: 25000,
        currency: "CAD",
        purchaser_name: "Pender & Silk Concierge",
        purchaser_email: "concierge@penderandsilk.ca",
        recipient_name: "Local Test Guest",
        recipient_email: "guest@penderandsilk.local",
        personal_message: "Welcome to 142 East Pender Street.",
        square_payment_id: null,
        status: "active",
        created_at: now,
        updated_at: now,
      },
    ],
    gift_voucher_redemptions: [],
    guest_profiles: [],
    suite_reviews: [
      {
        id: "77777777-7777-4777-8777-777777777701",
        room_id: room1,
        booking_id: null,
        guest_name: "Claire Tremblay",
        guest_location: "Montréal, QC",
        rating: 5,
        title: "Unforgettable terrace mornings above Coal Harbour",
        comment:
          "The Douglas fir beams, heated Calacatta marble bathroom, and quiet mountain sunrise from the wraparound terrace felt like a private architectural sanctuary. Steps from Treasure Green Tea and Keefer Street.",
        stay_date: "2026-10",
        is_verified: true,
        is_published: true,
        owner_reply:
          "Thank you, Claire — we loved hosting you at The Laurentian Penthouse and look forward to welcoming you back on your next Vancouver visit.",
        owner_replied_at: now,
        created_at: now,
      },
      {
        id: "77777777-7777-4777-8777-777777777702",
        room_id: room2,
        booking_id: null,
        guest_name: "Marcus & Elena Vance",
        guest_location: "Seattle, WA",
        rating: 5,
        title: "Serene, walkable, and genuinely boutique",
        comment:
          "We loved the deep soaking tub after exploring Dr. Sun Yat-Sen Garden two minutes away. Zero hidden resort fees, effortless self-service check-in, and the best espresso setup we have seen in a hotel room.",
        stay_date: "2026-11",
        is_verified: true,
        is_published: true,
        owner_reply: "",
        owner_replied_at: null,
        created_at: now,
      },
      {
        id: "77777777-7777-4777-8777-777777777703",
        room_id: room3,
        booking_id: null,
        guest_name: "Devon Patel",
        guest_location: "Toronto, ON",
        rating: 5,
        title: "Quiet heritage charm right on East Pender",
        comment:
          "Remarkably peaceful inside despite being in the heart of historic Chinatown. The cedar sauna after a rainy walk and late-night dim sum downstairs made the trip.",
        stay_date: "2026-11",
        is_verified: true,
        is_published: true,
        owner_reply: "",
        owner_replied_at: null,
        created_at: now,
      },
    ],
  };
}

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function readDb(): LocalDbSchema {
  ensureDirs();
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialDb();
    fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalDbSchema>;
    const defaults = createInitialDb();
    const rooms = parsed.rooms ?? defaults.rooms;
    const defaultImageRoomIds = new Set(defaults.room_images.map((i) => i.room_id));
    const roomImages =
      parsed.room_images && parsed.room_images.length > 0
        ? parsed.room_images
        : rooms.some((r) => defaultImageRoomIds.has(String(r.id)))
          ? defaults.room_images.filter((img) =>
              rooms.some((r) => String(r.id) === String(img.room_id))
            )
          : [];

    return {
      profiles: parsed.profiles ?? defaults.profiles,
      rooms,
      room_images: roomImages,
      hotel_settings: parsed.hotel_settings ?? defaults.hotel_settings,
      bookings: parsed.bookings ?? [],
      booking_payments: parsed.booking_payments ?? [],
      booking_refunds: parsed.booking_refunds ?? [],
      square_webhook_events: parsed.square_webhook_events ?? [],
      booking_sources:
        parsed.booking_sources && parsed.booking_sources.length > 0
          ? parsed.booking_sources
          : defaults.booking_sources,
      room_blocks: parsed.room_blocks ?? [],
      room_connections: parsed.room_connections ?? [],
      channel_connections: parsed.channel_connections ?? [],
      channel_sync_logs: parsed.channel_sync_logs ?? [],
      rate_rules: parsed.rate_rules ?? defaults.rate_rules,
      promo_codes: parsed.promo_codes ?? defaults.promo_codes,
      stay_addons: parsed.stay_addons ?? defaults.stay_addons,
      email_logs: parsed.email_logs ?? [],
      guest_inquiries: parsed.guest_inquiries ?? [],
      suite_reviews: parsed.suite_reviews ?? defaults.suite_reviews,
      availability_waitlist: parsed.availability_waitlist ?? [],
      gift_vouchers: parsed.gift_vouchers ?? defaults.gift_vouchers,
      gift_voucher_redemptions: parsed.gift_voucher_redemptions ?? [],
      guest_profiles: parsed.guest_profiles ?? [],
      booking_groups: parsed.booking_groups ?? [],
      booking_messages: parsed.booking_messages ?? [],
      message_templates:
        parsed.message_templates && parsed.message_templates.length > 0
          ? parsed.message_templates
          : defaults.message_templates,
    };
  } catch {
    return createInitialDb();
  }
}

function writeDb(db: LocalDbSchema) {
  ensureDirs();
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
}

function readVault(): Record<string, string> {
  ensureDirs();
  if (!fs.existsSync(VAULT_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(VAULT_FILE, "utf8")) as Record<
      string,
      string
    >;
  } catch {
    return {};
  }
}

function writeVault(vault: Record<string, string>) {
  ensureDirs();
  fs.writeFileSync(VAULT_FILE, JSON.stringify(vault, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
}

type FilterFn = (row: Record<string, unknown>) => boolean;

class LocalQueryBuilder {
  private table: TableName;
  private operation: "select" | "insert" | "update" | "upsert" | "delete" =
    "select";
  private selectSpec = "*";
  private selectOpts: { count?: string; head?: boolean } = {};
  private payload: unknown = null;
  private upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } = {};
  private filters: FilterFn[] = [];
  private orderCol: string | null = null;
  private orderAsc = true;
  private limitCount: number | null = null;
  private singleMode: "none" | "single" | "maybeSingle" = "none";

  constructor(table: TableName) {
    this.table = table;
  }

  select(columns = "*", opts: { count?: string; head?: boolean } = {}) {
    if (this.operation === "select") {
      this.selectSpec = columns;
      this.selectOpts = opts;
    } else {
      this.selectSpec = columns;
    }
    return this;
  }

  insert(values: Record<string, unknown> | Array<Record<string, unknown>>) {
    this.operation = "insert";
    this.payload = Array.isArray(values) ? values : [values];
    return this;
  }

  update(values: Record<string, unknown>) {
    this.operation = "update";
    this.payload = values;
    return this;
  }

  upsert(
    values: Record<string, unknown> | Array<Record<string, unknown>>,
    opts: { onConflict?: string; ignoreDuplicates?: boolean } = {}
  ) {
    this.operation = "upsert";
    this.payload = Array.isArray(values) ? values : [values];
    this.upsertOpts = opts;
    return this;
  }

  delete() {
    this.operation = "delete";
    return this;
  }

  eq(col: string, val: unknown) {
    this.filters.push((row) => row[col] === val);
    return this;
  }

  in(col: string, vals: unknown[]) {
    this.filters.push((row) => vals.includes(row[col]));
    return this;
  }

  gte(col: string, val: unknown) {
    this.filters.push((row) => String(row[col] ?? "") >= String(val ?? ""));
    return this;
  }

  lt(col: string, val: unknown) {
    this.filters.push((row) => String(row[col] ?? "") < String(val ?? ""));
    return this;
  }

  not(col: string, op: string, val: unknown) {
    if (op === "is" && val === null) {
      this.filters.push(
        (row) => row[col] !== null && row[col] !== undefined && row[col] !== ""
      );
    } else if (op === "eq") {
      this.filters.push((row) => row[col] !== val);
    }
    return this;
  }

  order(col: string, opts: { ascending?: boolean } = {}) {
    this.orderCol = col;
    this.orderAsc = opts.ascending ?? true;
    return this;
  }

  limit(n: number) {
    this.limitCount = n;
    return this;
  }

  single() {
    this.singleMode = "single";
    return this;
  }

  maybeSingle() {
    this.singleMode = "maybeSingle";
    return this;
  }

  private hydrateRelations(
    rows: Array<Record<string, unknown>>,
    db: LocalDbSchema
  ): Array<Record<string, unknown>> {
    if (
      this.table === "room_blocks" ||
      this.table === "channel_connections"
    ) {
      const includeRooms = /\brooms\s*\(/.test(this.selectSpec);
      if (!includeRooms) return rows.map((r) => ({ ...r }));
      return rows.map((row) => ({
        ...row,
        rooms: db.rooms.find((r) => r.id === row.room_id) ?? null,
      }));
    }

    if (this.table !== "bookings") return rows.map((r) => ({ ...r }));

    const includeRooms = /\brooms\s*\(/.test(this.selectSpec);
    const includePayments = /\bbooking_payments\s*\(/.test(this.selectSpec);
    const includeRefunds = /\bbooking_refunds\s*\(/.test(this.selectSpec);
    const includeSources = /\bbooking_sources\s*\(/.test(this.selectSpec);

    return rows.map((row) => {
      const copy: Record<string, unknown> = { ...row };
      if (includeRooms) {
        copy.rooms =
          db.rooms.find((r) => r.id === row.room_id) ?? null;
      }
      if (includePayments) {
        copy.booking_payments = db.booking_payments.filter(
          (p) => p.booking_id === row.id
        );
      }
      if (includeRefunds) {
        copy.booking_refunds = db.booking_refunds.filter(
          (r) => r.booking_id === row.id
        );
      }
      if (includeSources) {
        const sourceId = row.booking_source_id ?? DIRECT_WEB_SOURCE_ID;
        copy.booking_sources =
          db.booking_sources.find((s) => s.id === sourceId) ?? null;
      }
      return copy;
    });
  }

  private hasBookingOrBlockOverlap(
    candidate: Record<string, unknown>,
    db: LocalDbSchema,
    excludeBookingId?: unknown
  ): { code: string; message: string } | null {
    if (!ACTIVE_OCCUPANCY_STATUS_SET.has(String(candidate.status ?? ""))) {
      return null;
    }

    const checkIn = String(candidate.check_in ?? "").slice(0, 10);
    const checkOut = String(candidate.check_out ?? "").slice(0, 10);
    if (!checkIn || !checkOut || checkOut <= checkIn) {
      return {
        code: "23514",
        message: "bookings_valid_dates check constraint violation",
      };
    }

    const bookingOverlap = db.bookings.some((b) => {
      if (excludeBookingId !== undefined && b.id === excludeBookingId) {
        return false;
      }
      if (b.room_id !== candidate.room_id) return false;
      if (!ACTIVE_OCCUPANCY_STATUS_SET.has(String(b.status ?? ""))) {
        return false;
      }
      const bIn = String(b.check_in).slice(0, 10);
      const bOut = String(b.check_out).slice(0, 10);
      return checkIn < bOut && checkOut > bIn;
    });

    if (bookingOverlap) {
      return {
        code: "23P01",
        message: "bookings_no_room_overlap exclusion violation",
      };
    }

    const blockOverlap = db.room_blocks.some((rb) => {
      if (rb.room_id !== candidate.room_id) return false;
      if (
        candidate.external_channel_id &&
        rb.channel_connection_id === candidate.external_channel_id
      ) {
        return false;
      }
      const s = String(rb.start_date).slice(0, 10);
      const e = String(rb.end_date).slice(0, 10);
      return s < checkOut && e > checkIn;
    });

    if (blockOverlap) {
      return {
        code: "23P01",
        message: "room_block_overlap: suite is blocked for selected dates",
      };
    }

    return null;
  }

  private applyFiltersAndOrder(rows: Array<Record<string, unknown>>) {
    let result = rows.filter((row) => this.filters.every((fn) => fn(row)));
    if (this.orderCol) {
      const col = this.orderCol;
      const asc = this.orderAsc;
      result = [...result].sort((a, b) => {
        const av = String(a[col] ?? "");
        const bv = String(b[col] ?? "");
        return asc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    if (this.limitCount !== null) {
      result = result.slice(0, this.limitCount);
    }
    return result;
  }

  private formatReturn(
    rows: Array<Record<string, unknown>>,
    totalCount?: number
  ) {
    if (this.selectOpts.head) {
      return { data: null, error: null, count: totalCount ?? rows.length };
    }
    if (this.singleMode === "single") {
      if (rows.length === 0) {
        return {
          data: null,
          error: { message: "No rows found", code: "PGRST116" },
        };
      }
      return { data: rows[0], error: null };
    }
    if (this.singleMode === "maybeSingle") {
      return { data: rows[0] ?? null, error: null };
    }
    return { data: rows, error: null, count: totalCount ?? rows.length };
  }

  private execute() {
    const db = readDb();
    const list = db[this.table];

    if (this.operation === "select") {
      const matched = this.applyFiltersAndOrder(list);
      const hydrated = this.hydrateRelations(matched, db);
      return this.formatReturn(hydrated, matched.length);
    }

    if (this.operation === "insert") {
      const incoming = this.payload as Array<Record<string, unknown>>;
      const inserted: Array<Record<string, unknown>> = [];

      for (const item of incoming) {
        const now = new Date().toISOString();
        const skipAutoId =
          this.table === "square_webhook_events" ||
          this.table === "room_connections";
        const record: Record<string, unknown> = {
          id: skipAutoId ? undefined : (item.id ?? crypto.randomUUID()),
          created_at: item.created_at ?? now,
          updated_at: item.updated_at ?? now,
          ...item,
        };
        if (record.id === undefined) delete record.id;

        if (this.table === "bookings") {
          if (!record.booking_source_id) {
            record.booking_source_id = DIRECT_WEB_SOURCE_ID;
          }
          const overlapErr = this.hasBookingOrBlockOverlap(record, db);
          if (overlapErr) {
            return { data: null, error: overlapErr };
          }
          if (record.external_channel_id && record.external_reservation_id) {
            const dupExt = list.some(
              (b) =>
                b.external_channel_id === record.external_channel_id &&
                b.external_reservation_id === record.external_reservation_id
            );
            if (dupExt) {
              return {
                data: null,
                error: {
                  code: "23505",
                  message: "Duplicate external_reservation_id for channel",
                },
              };
            }
          }
        }

        if (this.table === "room_blocks") {
          const s = String(record.start_date ?? "").slice(0, 10);
          const e = String(record.end_date ?? "").slice(0, 10);
          if (!s || !e || e <= s) {
            return {
              data: null,
              error: {
                code: "23514",
                message: "room_blocks_valid_dates check constraint violation",
              },
            };
          }
          if (record.channel_connection_id && record.external_uid) {
            const dupUid = list.some(
              (rb) =>
                rb.channel_connection_id === record.channel_connection_id &&
                rb.external_uid === record.external_uid
            );
            if (dupUid) {
              return {
                data: null,
                error: {
                  code: "23505",
                  message: "Duplicate channel external_uid block",
                },
              };
            }
          }
        }

        if (this.table === "booking_sources" && record.code) {
          const dupCode = list.some((s) => s.code === record.code);
          if (dupCode) {
            return {
              data: null,
              error: { code: "23505", message: "Duplicate booking source code" },
            };
          }
        }

        if (this.table === "room_connections") {
          if (record.room_id === record.connected_room_id) {
            return {
              data: null,
              error: {
                code: "23514",
                message: "A suite cannot be connected to itself",
              },
            };
          }
          const dupConn = list.some(
            (c) =>
              c.room_id === record.room_id &&
              c.connected_room_id === record.connected_room_id
          );
          if (dupConn) {
            return {
              data: null,
              error: { code: "23505", message: "Room connection already exists" },
            };
          }
        }

        // Enforce idempotency_key uniqueness on payments/refunds
        if (
          (this.table === "booking_payments" ||
            this.table === "booking_refunds") &&
          record.idempotency_key
        ) {
          const dup = list.some(
            (r) => r.idempotency_key === record.idempotency_key
          );
          if (dup) {
            return {
              data: null,
              error: { code: "23505", message: "Duplicate idempotency_key" },
            };
          }
        }

        list.push(record);
        inserted.push(record);
      }

      writeDb(db);
      return this.formatReturn(this.hydrateRelations(inserted, db));
    }

    if (this.operation === "upsert") {
      const incoming = this.payload as Array<Record<string, unknown>>;
      const conflictCol =
        this.upsertOpts.onConflict ||
        (this.table === "square_webhook_events" ? "event_id" : "id");
      const conflictCols = conflictCol.split(",").map((c) => c.trim());
      const affected: Array<Record<string, unknown>> = [];

      for (const item of incoming) {
        const idx = list.findIndex((r) =>
          conflictCols.every(
            (col) => item[col] !== undefined && r[col] === item[col]
          )
        );
        if (idx >= 0) {
          if (this.upsertOpts.ignoreDuplicates) {
            continue;
          }
          list[idx] = { ...list[idx], ...item };
          affected.push(list[idx]);
        } else {
          const now = new Date().toISOString();
          const skipAutoId =
            this.table === "square_webhook_events" ||
            this.table === "room_connections";
          const record: Record<string, unknown> = {
            id: skipAutoId ? undefined : (item.id ?? crypto.randomUUID()),
            created_at: now,
            ...item,
          };
          if (record.id === undefined) delete record.id;
          list.push(record);
          affected.push(record);
        }
      }

      writeDb(db);
      return this.formatReturn(this.hydrateRelations(affected, db));
    }

    if (this.operation === "update") {
      const patch = this.payload as Record<string, unknown>;
      const updated: Array<Record<string, unknown>> = [];
      for (let i = 0; i < list.length; i++) {
        if (this.filters.every((fn) => fn(list[i]))) {
          // Filter out undefined values to mimic SQL patch semantics
          const cleanPatch: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(patch)) {
            if (v !== undefined) cleanPatch[k] = v;
          }
          const nextRow = { ...list[i], ...cleanPatch };
          if (this.table === "bookings") {
            const overlapErr = this.hasBookingOrBlockOverlap(
              nextRow,
              db,
              list[i].id
            );
            if (overlapErr) {
              return { data: null, error: overlapErr };
            }
          }
          list[i] = nextRow;
          updated.push(list[i]);
        }
      }
      writeDb(db);
      return this.formatReturn(this.hydrateRelations(updated, db));
    }

    if (this.operation === "delete") {
      const remaining: Array<Record<string, unknown>> = [];
      const removed: Array<Record<string, unknown>> = [];
      for (const row of list) {
        if (this.filters.every((fn) => fn(row))) {
          removed.push(row);
        } else {
          remaining.push(row);
        }
      }
      db[this.table] = remaining;
      writeDb(db);
      return this.formatReturn(removed);
    }

    return { data: null, error: null };
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?:
      | ((value: ReturnType<LocalQueryBuilder["execute"]>) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    try {
      const res = this.execute();
      return Promise.resolve(res).then(onfulfilled, onrejected);
    } catch (err) {
      return Promise.reject(err).then(onfulfilled, onrejected);
    }
  }
}

export function createLocalSupabaseAdapter(options?: {
  sessionRole?: "admin" | "guest" | null;
  onSignOut?: () => void;
}): SupabaseClient {
  const sessionRole = options?.sessionRole ?? null;
  const activeUser =
    sessionRole === "admin"
      ? LOCAL_USERS.admin
      : sessionRole === "guest"
        ? LOCAL_USERS.guest
        : null;

  const adapter = {
    from(table: string) {
      return new LocalQueryBuilder(table as TableName);
    },
    async rpc(fnName: string, args: Record<string, unknown> = {}) {
      if (fnName === "read_hotel_secret") {
        const vault = readVault();
        const key = String(args.p_name ?? "");
        return { data: vault[key] ?? null, error: null };
      }
      if (fnName === "upsert_hotel_secret") {
        const vault = readVault();
        const key = String(args.p_name ?? "");
        const secret = String(args.p_secret ?? "");
        vault[key] = secret;
        writeVault(vault);
        return { data: crypto.randomUUID(), error: null };
      }
      if (fnName === "expire_stale_booking_holds") {
        const db = readDb();
        const nowIso = new Date().toISOString();
        let affected = 0;
        for (const b of db.bookings) {
          if (
            b.status === "pending_payment" &&
            b.expires_at &&
            String(b.expires_at) < nowIso
          ) {
            b.status = "expired";
            if (b.payment_status === "pending") b.payment_status = "failed";
            b.updated_at = nowIso;
            affected++;
          }
        }
        if (affected > 0) writeDb(db);
        return { data: affected, error: null };
      }
      return { data: null, error: { message: `Unknown local RPC: ${fnName}` } };
    },
    storage: {
      from(_bucket: string) {
        void _bucket;
        return {
          async upload(filePath: string, data: ArrayBuffer | Buffer) {
            try {
              if (!fs.existsSync(UPLOADS_DIR)) {
                fs.mkdirSync(UPLOADS_DIR, { recursive: true });
              }
              const filename = path.basename(filePath);
              const dest = path.join(UPLOADS_DIR, filename);
              const buf =
                data instanceof ArrayBuffer
                  ? Buffer.from(data)
                  : Buffer.from(data);
              fs.writeFileSync(dest, buf);
              return { data: { path: filePath }, error: null };
            } catch (err) {
              return {
                data: null,
                error: {
                  message:
                    err instanceof Error ? err.message : "Local upload failed",
                },
              };
            }
          },
          getPublicUrl(filePath: string) {
            const filename = path.basename(filePath);
            return { data: { publicUrl: `/uploads/${filename}` } };
          },
          async remove(paths: string[]) {
            for (const p of paths) {
              const filename = path.basename(p);
              if (!filename) continue;
              const dest = path.join(UPLOADS_DIR, filename);
              try {
                if (fs.existsSync(dest)) fs.unlinkSync(dest);
              } catch {
                // Best-effort local cleanup
              }
            }
            return { data: [], error: null };
          },
        };
      },
    },
    auth: {
      async getUser() {
        return { data: { user: activeUser }, error: null };
      },
      async signOut() {
        options?.onSignOut?.();
        return { error: null };
      },
      admin: {
        async listUsers() {
          return {
            data: { users: [LOCAL_USERS.admin, LOCAL_USERS.guest] },
            error: null,
          };
        },
      },
    },
  };

  return adapter as unknown as SupabaseClient;
}
