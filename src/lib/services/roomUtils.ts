import {
  BED_TYPE_LABELS,
  BED_TYPES,
  ROOM_IMAGE_CATEGORIES,
  ROOM_STATUSES,
  type BedConfigItem,
  type BedType,
  type ConnectedRoomSummary,
  type RoomImageCategory,
  type RoomImageRecord,
  type RoomStatus,
  type SuiteRecord,
} from "../types/rooms.ts";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidString(value: string): boolean {
  return UUID_RE.test(value.trim());
}

/**
 * Generates a clean URL slug from a suite name.
 */
export function slugifyRoomName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return base || "luxury-suite";
}

/**
 * Converts square feet to whole square meters.
 */
export function sqftToSqm(sqft: number): number {
  if (!Number.isFinite(sqft) || sqft <= 0) return 0;
  return Math.round(sqft * 0.092903);
}

/**
 * Formats a bed configuration array into a human-readable summary, e.g.:
 * "1 King Bed · 1 Sofa Bed" or "2 Queen Beds"
 */
export function formatBedSummary(beds: BedConfigItem[]): string {
  if (!Array.isArray(beds) || beds.length === 0) return "1 King Bed";
  return beds
    .filter((b) => b && b.count > 0)
    .map((b) => {
      const label = BED_TYPE_LABELS[b.type] ?? "Bed";
      return `${b.count} ${b.count === 1 ? label : `${label}s`}`;
    })
    .join(" · ");
}

/**
 * Formats bathrooms cleanly ("1 Bath", "1.5 Baths", "2 Baths").
 */
export function formatBathrooms(bathrooms: number): string {
  const clean = Number.isFinite(bathrooms) && bathrooms > 0 ? bathrooms : 1;
  const display = Number.isInteger(clean) ? String(clean) : clean.toFixed(1);
  return `${display} ${clean === 1 ? "Bath" : "Baths"}`;
}

function normalizeBedConfiguration(raw: unknown): BedConfigItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return [{ type: "king", count: 1 }];
  }
  const validTypes = new Set<string>(BED_TYPES);
  const parsed: BedConfigItem[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === "object" &&
      validTypes.has(String((item as Record<string, unknown>).type))
    ) {
      const count = Math.max(
        1,
        Math.min(6, Math.round(Number((item as Record<string, unknown>).count) || 1))
      );
      parsed.push({
        type: (item as Record<string, unknown>).type as BedType,
        count,
      });
    }
  }
  return parsed.length > 0 ? parsed : [{ type: "king", count: 1 }];
}

function normalizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((v) => String(v ?? "").trim())
    .filter((v) => v.length > 0);
}

export function sortRoomImages(images: RoomImageRecord[]): RoomImageRecord[] {
  return [...images].sort((a, b) => {
    if (a.is_cover !== b.is_cover) return a.is_cover ? -1 : 1;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""));
  });
}

function normalizeRoomImage(raw: Record<string, unknown>): RoomImageRecord {
  const validCats = new Set<string>(ROOM_IMAGE_CATEGORIES);
  const rawCat = String(raw.category ?? "bedroom");
  return {
    id: String(raw.id ?? ""),
    room_id: String(raw.room_id ?? ""),
    url: String(raw.url ?? ""),
    storage_path: String(raw.storage_path ?? ""),
    alt_text: String(raw.alt_text ?? ""),
    caption: String(raw.caption ?? ""),
    category: (validCats.has(rawCat) ? rawCat : "bedroom") as RoomImageCategory,
    is_cover: Boolean(raw.is_cover),
    sort_order: Number(raw.sort_order ?? 0),
    created_at: raw.created_at ? String(raw.created_at) : undefined,
  };
}

/**
 * Normalizes any raw `rooms` row (including legacy pre-migration rows) into a complete `SuiteRecord`.
 */
export function normalizeRoomRecord(
  raw: Record<string, unknown>,
  rawImages: Array<Record<string, unknown>> = [],
  connectedRooms: ConnectedRoomSummary[] = []
): SuiteRecord {
  const id = String(raw.id ?? "");
  const name = String(raw.name ?? "Luxury Suite");
  const rawStatus = String(raw.status ?? "active");
  const validStatuses = new Set<string>(ROOM_STATUSES);
  const status: RoomStatus = validStatuses.has(rawStatus)
    ? (rawStatus as RoomStatus)
    : "active";

  const maxAdults = Math.max(
    1,
    Number(raw.max_adults ?? raw.capacity ?? 2) || 2
  );
  const maxChildren = Math.max(0, Number(raw.max_children ?? 0) || 0);
  const capacity = Math.max(
    1,
    Number(raw.capacity ?? maxAdults + maxChildren) || maxAdults + maxChildren
  );

  const normalizedImages = sortRoomImages(
    rawImages
      .filter((img) => Boolean(img.url))
      .map((img) => normalizeRoomImage(img))
  );

  const fallbackCoverUrl = String(raw.image_url ?? "");
  const coverUrl =
    normalizedImages.find((img) => img.is_cover)?.url ||
    normalizedImages[0]?.url ||
    fallbackCoverUrl;

  const images: RoomImageRecord[] =
    normalizedImages.length > 0
      ? normalizedImages
      : coverUrl
        ? [
            {
              id: `legacy-cover-${id}`,
              room_id: id,
              url: coverUrl,
              storage_path: "",
              alt_text: name,
              caption: "",
              category: "bedroom",
              is_cover: true,
              sort_order: 0,
            },
          ]
        : [];

  const minNights = Math.max(1, Number(raw.min_nights ?? 1) || 1);
  const maxNights = Math.max(minNights, Number(raw.max_nights ?? 60) || 60);

  return {
    id,
    slug: String(raw.slug || "").trim() || slugifyRoomName(name),
    room_number: String(raw.room_number ?? ""),
    name,
    short_description: String(raw.short_description ?? ""),
    description: String(raw.description ?? ""),
    category: String(raw.category ?? "Luxury"),
    status,
    price_per_night: Number(raw.price_per_night ?? 0),
    capacity,
    max_adults: maxAdults,
    max_children: maxChildren,
    size_sqft: Math.max(100, Number(raw.size_sqft ?? 480) || 480),
    bathrooms: Number(raw.bathrooms ?? 1) || 1,
    floor_label: String(raw.floor_label ?? ""),
    view_type: String(raw.view_type ?? ""),
    bed_configuration: normalizeBedConfiguration(raw.bed_configuration),
    amenities: normalizeStringArray(raw.amenities),
    highlights: normalizeStringArray(raw.highlights),
    pet_friendly: Boolean(raw.pet_friendly),
    accessible: Boolean(raw.accessible),
    smoking_allowed: Boolean(raw.smoking_allowed),
    min_nights: minNights,
    max_nights: maxNights,
    image_url: coverUrl,
    is_featured: Boolean(raw.is_featured),
    sort_order: Number(raw.sort_order ?? 0),
    created_at: String(raw.created_at ?? ""),
    updated_at: raw.updated_at ? String(raw.updated_at) : undefined,
    images,
    connected_rooms: connectedRooms,
  };
}

/**
 * Validates suite booking eligibility based on suite status (`active`) and per-suite min/max nights.
 */
export function validateSuiteStayEligibility(params: {
  status: string | undefined;
  minNights: number | undefined;
  maxNights: number | undefined;
  nights: number;
}): { ok: true } | { ok: false; error: string } {
  const status = params.status || "active";
  if (status === "draft") {
    return { ok: false, error: "This suite is not currently published for booking." };
  }
  if (status === "out_of_service") {
    return {
      ok: false,
      error: "This suite is temporarily out of service for maintenance.",
    };
  }

  const minNights = Math.max(1, Number(params.minNights ?? 1) || 1);
  const maxNights = Math.max(minNights, Number(params.maxNights ?? 60) || 60);

  if (params.nights < minNights) {
    return {
      ok: false,
      error: `This suite requires a minimum stay of ${minNights} night${minNights === 1 ? "" : "s"}.`,
    };
  }
  if (params.nights > maxNights) {
    return {
      ok: false,
      error: `Online stays for this suite are limited to ${maxNights} nights. Contact the concierge for extended stays.`,
    };
  }

  return { ok: true };
}
