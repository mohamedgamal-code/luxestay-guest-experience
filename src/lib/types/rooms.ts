import { z } from "zod";

export const BED_TYPES = [
  "king",
  "queen",
  "double",
  "twin",
  "sofa_bed",
  "crib",
] as const;

export type BedType = (typeof BED_TYPES)[number];

export const BED_TYPE_LABELS: Record<BedType, string> = {
  king: "King Bed",
  queen: "Queen Bed",
  double: "Double Bed",
  twin: "Twin Bed",
  sofa_bed: "Sofa Bed",
  crib: "Crib",
};

export const BedConfigItemSchema = z.object({
  type: z.enum(BED_TYPES),
  count: z.coerce.number().int().min(1).max(6),
});

export type BedConfigItem = z.infer<typeof BedConfigItemSchema>;

export const ROOM_STATUSES = ["active", "draft", "out_of_service"] as const;
export type RoomStatus = (typeof ROOM_STATUSES)[number];

export const ROOM_STATUS_LABELS: Record<RoomStatus, string> = {
  active: "Active (Bookable)",
  draft: "Draft (Hidden)",
  out_of_service: "Out of Service",
};

export const ROOM_IMAGE_CATEGORIES = [
  "bedroom",
  "bathroom",
  "living",
  "view",
  "balcony",
  "amenity",
  "floorplan",
  "exterior",
] as const;

export type RoomImageCategory = (typeof ROOM_IMAGE_CATEGORIES)[number];

export const ROOM_IMAGE_CATEGORY_LABELS: Record<RoomImageCategory, string> = {
  bedroom: "Bedroom",
  bathroom: "Bathroom",
  living: "Living Area",
  view: "Suite View",
  balcony: "Balcony / Terrace",
  amenity: "Amenities",
  floorplan: "Floorplan",
  exterior: "Exterior",
};

export const VIEW_TYPE_OPTIONS = [
  "Harbour View",
  "Mountain View",
  "Ocean & Mountain View",
  "City Skyline",
  "Courtyard Garden",
  "Park View",
] as const;

export type AmenityGroup =
  | "Sleep & Comfort"
  | "Bath & Spa"
  | "Technology"
  | "Food & Drink"
  | "Outdoor & Views"
  | "Accessibility & Family";

export interface AmenityDefinition {
  key: string;
  label: string;
  group: AmenityGroup;
  icon:
    | "wifi"
    | "tv"
    | "wind"
    | "coffee"
    | "bath"
    | "sparkles"
    | "utensils"
    | "sun"
    | "shield"
    | "accessibility"
    | "paw"
    | "bed"
    | "flame"
    | "laptop";
  otaCode: string;
}

export const AMENITY_GROUPS: AmenityGroup[] = [
  "Sleep & Comfort",
  "Bath & Spa",
  "Technology",
  "Food & Drink",
  "Outdoor & Views",
  "Accessibility & Family",
];

/**
 * Canonical hospitality amenity catalog with icon keys and OTA/Google Hotel codes.
 */
export const AMENITY_CATALOG: AmenityDefinition[] = [
  // Sleep & Comfort
  {
    key: "italian_linens",
    label: "Frette Italian Linens",
    group: "Sleep & Comfort",
    icon: "bed",
    otaCode: "PREMIUM_BEDDING",
  },
  {
    key: "blackout_drapes",
    label: "Motorized Blackout Drapes",
    group: "Sleep & Comfort",
    icon: "bed",
    otaCode: "BLACKOUT_CURTAINS",
  },
  {
    key: "climate_control",
    label: "Individual Climate & Pure Air",
    group: "Sleep & Comfort",
    icon: "wind",
    otaCode: "AIR_CONDITIONING",
  },
  {
    key: "fireplace",
    label: "Gas Fireplace",
    group: "Sleep & Comfort",
    icon: "flame",
    otaCode: "FIREPLACE",
  },
  {
    key: "soundproofing",
    label: "Acoustic Soundproofing",
    group: "Sleep & Comfort",
    icon: "shield",
    otaCode: "SOUNDPROOFING",
  },

  // Bath & Spa
  {
    key: "soaking_tub",
    label: "Deep Soaking Tub",
    group: "Bath & Spa",
    icon: "bath",
    otaCode: "BATHTUB",
  },
  {
    key: "rain_shower",
    label: "Walk-In Rain Shower",
    group: "Bath & Spa",
    icon: "sparkles",
    otaCode: "RAINFALL_SHOWER",
  },
  {
    key: "heated_floors",
    label: "Heated Marble Floors",
    group: "Bath & Spa",
    icon: "flame",
    otaCode: "HEATED_FLOORS",
  },
  {
    key: "robes_slippers",
    label: "Plush Robes & Slippers",
    group: "Bath & Spa",
    icon: "sparkles",
    otaCode: "BATHROBES",
  },

  // Technology
  {
    key: "gigabit_wifi",
    label: "Complimentary Gigabit Wi-Fi",
    group: "Technology",
    icon: "wifi",
    otaCode: "FREE_WIFI",
  },
  {
    key: "smart_tv",
    label: '65" 4K Cinema Display & Cast',
    group: "Technology",
    icon: "tv",
    otaCode: "SMART_TV",
  },
  {
    key: "workspace",
    label: "Dedicated Ergonomic Desk",
    group: "Technology",
    icon: "laptop",
    otaCode: "WORK_DESK",
  },
  {
    key: "in_room_safe",
    label: "Laptop-Size Digital Safe",
    group: "Technology",
    icon: "shield",
    otaCode: "IN_ROOM_SAFE",
  },

  // Food & Drink
  {
    key: "espresso_bar",
    label: "Artisan Espresso & Tea Bar",
    group: "Food & Drink",
    icon: "coffee",
    otaCode: "COFFEE_MAKER",
  },
  {
    key: "curated_minibar",
    label: "Curated BC Wine & Minibar",
    group: "Food & Drink",
    icon: "utensils",
    otaCode: "MINIBAR",
  },
  {
    key: "room_service",
    label: "24-Hour In-Suite Dining",
    group: "Food & Drink",
    icon: "utensils",
    otaCode: "ROOM_SERVICE",
  },
  {
    key: "kitchenette",
    label: "Wet Bar & Mini Fridge",
    group: "Food & Drink",
    icon: "utensils",
    otaCode: "REFRIGERATOR",
  },

  // Outdoor & Views
  {
    key: "private_terrace",
    label: "Private Balcony / Terrace",
    group: "Outdoor & Views",
    icon: "sun",
    otaCode: "BALCONY",
  },
  {
    key: "floor_to_ceiling_windows",
    label: "Floor-to-Ceiling Windows",
    group: "Outdoor & Views",
    icon: "sun",
    otaCode: "PANORAMIC_VIEW",
  },

  // Accessibility & Family
  {
    key: "roll_in_shower",
    label: "Roll-In Shower & Grab Bars",
    group: "Accessibility & Family",
    icon: "accessibility",
    otaCode: "ACCESSIBLE_BATHROOM",
  },
  {
    key: "pet_amenities",
    label: "Pet Bed & Welcome Bowls",
    group: "Accessibility & Family",
    icon: "paw",
    otaCode: "PET_FRIENDLY",
  },
];

export const AMENITY_MAP = new Map(AMENITY_CATALOG.map((a) => [a.key, a]));

export interface RoomImageRecord {
  id: string;
  room_id: string;
  url: string;
  storage_path: string;
  alt_text: string;
  caption: string;
  category: RoomImageCategory;
  is_cover: boolean;
  sort_order: number;
  created_at?: string;
}

export interface ConnectedRoomSummary {
  id: string;
  name: string;
  slug?: string;
  category?: string;
  price_per_night?: number;
  connection_note: string;
}

export interface SuiteRecord {
  id: string;
  slug: string;
  room_number: string;
  name: string;
  short_description: string;
  description: string;
  category: string;
  status: RoomStatus;
  price_per_night: number;
  capacity: number;
  max_adults: number;
  max_children: number;
  size_sqft: number;
  bathrooms: number;
  floor_label: string;
  view_type: string;
  bed_configuration: BedConfigItem[];
  amenities: string[];
  highlights: string[];
  pet_friendly: boolean;
  accessible: boolean;
  smoking_allowed: boolean;
  min_nights: number;
  max_nights: number;
  image_url: string;
  is_featured: boolean;
  sort_order: number;
  created_at: string;
  updated_at?: string;
  images: RoomImageRecord[];
  connected_rooms: ConnectedRoomSummary[];
}

export const UpdateRoomDetailsSchema = z
  .object({
    id: z.string().uuid("Valid suite ID is required."),
    name: z.string().trim().min(2, "Suite name is required.").max(120),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(/^[a-z0-9-]+$/, "Slug must contain lowercase letters, numbers, and hyphens only.")
      .optional(),
    room_number: z.string().trim().max(24).default(""),
    short_description: z.string().trim().max(280).default(""),
    description: z.string().trim().min(5, "Description is required.").max(3000),
    category: z.string().trim().min(2).max(60),
    status: z.enum(ROOM_STATUSES).default("active"),
    price_per_night: z.coerce.number().positive("Nightly rate must be positive.").max(100000),
    max_adults: z.coerce.number().int().min(1).max(16).default(2),
    max_children: z.coerce.number().int().min(0).max(12).default(0),
    size_sqft: z.coerce.number().int().min(100).max(20000).default(450),
    bathrooms: z.coerce.number().min(0.5).max(10).default(1),
    floor_label: z.string().trim().max(40).default(""),
    view_type: z.string().trim().max(60).default(""),
    bed_configuration: z.array(BedConfigItemSchema).min(1).max(8),
    amenities: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
    highlights: z.array(z.string().trim().min(1).max(120)).max(12).default([]),
    pet_friendly: z.boolean().default(false),
    accessible: z.boolean().default(false),
    smoking_allowed: z.boolean().default(false),
    min_nights: z.coerce.number().int().min(1).max(30).default(1),
    max_nights: z.coerce.number().int().min(1).max(365).default(60),
    is_featured: z.boolean().default(false),
    sort_order: z.coerce.number().int().min(0).max(9999).default(0),
  })
  .refine((v) => v.max_nights >= v.min_nights, {
    message: "Max nights must be greater than or equal to min nights.",
    path: ["max_nights"],
  });

export const UpdateRoomImageMetaSchema = z.object({
  roomId: z.string().uuid(),
  imageId: z.string().uuid(),
  caption: z.string().trim().max(200).default(""),
  alt_text: z.string().trim().max(160).default(""),
  category: z.enum(ROOM_IMAGE_CATEGORIES).default("bedroom"),
});
