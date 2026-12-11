import type {
  HousekeepingBoardItem,
  HousekeepingBoardSummary,
  HousekeepingStatus,
  OccupancyMovement,
} from "../types/operations.ts";

export interface RawHousekeepingRoom {
  id: string;
  room_number?: string | null;
  name: string;
  category?: string | null;
  floor_label?: string | null;
  housekeeping_status?: string | null;
  housekeeping_notes?: string | null;
  housekeeping_assigned_to?: string | null;
  assigned_cleaner_email?: string | null;
  last_cleaning_alert_at?: string | null;
  housekeeping_updated_at?: string | null;
}

export interface RawHousekeepingBooking {
  id: string;
  room_id: string;
  confirmation_code?: string | null;
  guest_name?: string | null;
  guest_email?: string | null;
  estimated_arrival_time?: string | null;
  special_requests?: string | null;
  pre_checkin_completed_at?: string | null;
  valet_vehicle_plate?: string | null;
  pillow_preference?: string | null;
  welcome_beverage?: string | null;
  pre_checkin_notes?: string | null;
  check_in: string;
  check_out: string;
  status: string;
}

const VALID_HK_STATUSES = new Set<HousekeepingStatus>([
  "clean",
  "dirty",
  "in_progress",
  "inspecting",
  "out_of_service",
]);

const ACTIVE_BOOKING_STATUSES = new Set(["confirmed", "checked_in"]);

const MOVEMENT_PRIORITY: Record<OccupancyMovement, number> = {
  back_to_back_turnover: 0,
  arriving_today: 1,
  departing_today: 2,
  in_house: 3,
  vacant: 4,
};

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseCleanerEmailList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const email = part.trim().toLowerCase();
    if (!email || !BASIC_EMAIL_REGEX.test(email) || seen.has(email)) continue;
    seen.add(email);
    result.push(email);
  }
  return result;
}

export function resolveCleanerRecipients(
  roomOverrideEmail: string | null | undefined,
  hotelDefaultEmails: string | null | undefined
): string[] {
  const overrideList = parseCleanerEmailList(roomOverrideEmail);
  if (overrideList.length > 0) return overrideList;
  return parseCleanerEmailList(hotelDefaultEmails);
}

export function isWithinAlertCooldown(
  lastAlertIso: string | null | undefined,
  cooldownMinutes: number = 15,
  nowMs: number = Date.now()
): boolean {
  if (!lastAlertIso || cooldownMinutes <= 0) return false;
  const ts = Date.parse(lastAlertIso);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts < cooldownMinutes * 60_000;
}

export function normalizeHousekeepingStatus(
  raw?: string | null
): HousekeepingStatus {
  const cleaned = String(raw || "clean").toLowerCase() as HousekeepingStatus;
  return VALID_HK_STATUSES.has(cleaned) ? cleaned : "clean";
}

export function computeDailyHousekeepingBoard(params: {
  rooms: RawHousekeepingRoom[];
  bookings: RawHousekeepingBooking[];
  todayStr: string;
}): {
  items: HousekeepingBoardItem[];
  summary: HousekeepingBoardSummary;
} {
  const { rooms, bookings, todayStr } = params;

  const activeBookings = bookings.filter((b) =>
    ACTIVE_BOOKING_STATUSES.has(String(b.status || ""))
  );

  const items: HousekeepingBoardItem[] = rooms.map((room) => {
    const roomBookings = activeBookings.filter(
      (b) => String(b.room_id) === String(room.id)
    );

    const arriving =
      roomBookings.find((b) => String(b.check_in).slice(0, 10) === todayStr) ??
      null;
    const departing =
      roomBookings.find((b) => String(b.check_out).slice(0, 10) === todayStr) ??
      null;
    const inHouse =
      roomBookings.find((b) => {
        const ci = String(b.check_in).slice(0, 10);
        const co = String(b.check_out).slice(0, 10);
        return ci < todayStr && co > todayStr;
      }) ?? null;

    let movement: OccupancyMovement = "vacant";
    if (arriving && departing) {
      movement = "back_to_back_turnover";
    } else if (arriving) {
      movement = "arriving_today";
    } else if (departing) {
      movement = "departing_today";
    } else if (inHouse) {
      movement = "in_house";
    }

    const housekeepingStatus = normalizeHousekeepingStatus(
      room.housekeeping_status
    );
    const arrivalAtRisk = Boolean(
      arriving &&
        arriving.status !== "checked_in" &&
        housekeepingStatus !== "clean"
    );

    const formatGuestName = (b: RawHousekeepingBooking) =>
      (b.guest_name || b.guest_email || "Guest").trim();
    const formatCode = (b: RawHousekeepingBooking) =>
      b.confirmation_code || `PS-${String(b.id).slice(0, 6).toUpperCase()}`;

    return {
      roomId: String(room.id),
      roomNumber: String(room.room_number || ""),
      roomName: String(room.name),
      category: String(room.category || "Suite"),
      floorLabel: String(room.floor_label || ""),
      housekeepingStatus,
      housekeepingNotes: String(room.housekeeping_notes || ""),
      assignedTo: String(room.housekeeping_assigned_to || ""),
      assignedCleanerEmail: String(room.assigned_cleaner_email || ""),
      lastCleaningAlertAt: room.last_cleaning_alert_at
        ? String(room.last_cleaning_alert_at)
        : null,
      updatedAt: room.housekeeping_updated_at
        ? String(room.housekeeping_updated_at)
        : null,
      movement,
      arrivingGuest: arriving
        ? {
            bookingId: String(arriving.id),
            confirmationCode: formatCode(arriving),
            guestName: formatGuestName(arriving),
            eta: String(arriving.estimated_arrival_time || ""),
            specialRequests: String(arriving.special_requests || ""),
            status: String(arriving.status),
            preCheckinCompletedAt: arriving.pre_checkin_completed_at
              ? String(arriving.pre_checkin_completed_at)
              : null,
            valetVehiclePlate: String(arriving.valet_vehicle_plate || ""),
            pillowPreference: String(arriving.pillow_preference || ""),
            welcomeBeverage: String(arriving.welcome_beverage || ""),
            preCheckinNotes: String(arriving.pre_checkin_notes || ""),
          }
        : null,
      departingGuest: departing
        ? {
            bookingId: String(departing.id),
            confirmationCode: formatCode(departing),
            guestName: formatGuestName(departing),
            status: String(departing.status),
          }
        : null,
      inHouseGuest: inHouse
        ? {
            bookingId: String(inHouse.id),
            confirmationCode: formatCode(inHouse),
            guestName: formatGuestName(inHouse),
            checkOut: String(inHouse.check_out).slice(0, 10),
            status: String(inHouse.status),
          }
        : null,
      arrivalAtRisk,
    };
  });

  // Priority sort: arrivals at risk first, then turnovers -> arrivals -> departures -> in-house -> vacant
  items.sort((a, b) => {
    if (a.arrivalAtRisk !== b.arrivalAtRisk) {
      return a.arrivalAtRisk ? -1 : 1;
    }
    const mp = MOVEMENT_PRIORITY[a.movement] - MOVEMENT_PRIORITY[b.movement];
    if (mp !== 0) return mp;
    return a.roomName.localeCompare(b.roomName);
  });

  const summary: HousekeepingBoardSummary = {
    totalSuites: items.length,
    cleanCount: items.filter((i) => i.housekeepingStatus === "clean").length,
    dirtyCount: items.filter((i) => i.housekeepingStatus === "dirty").length,
    inProgressCount: items.filter((i) => i.housekeepingStatus === "in_progress")
      .length,
    inspectingCount: items.filter((i) => i.housekeepingStatus === "inspecting")
      .length,
    outOfServiceCount: items.filter(
      (i) => i.housekeepingStatus === "out_of_service"
    ).length,
    arrivalsToday: items.filter((i) => i.arrivingGuest !== null).length,
    departuresToday: items.filter((i) => i.departingGuest !== null).length,
    turnoversToday: items.filter((i) => i.movement === "back_to_back_turnover")
      .length,
    arrivalsAtRisk: items.filter((i) => i.arrivalAtRisk).length,
  };

  return { items, summary };
}
