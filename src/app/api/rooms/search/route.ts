import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { expireStaleBookingHolds } from "@/lib/services/bookingLedger";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { parseAndValidateStayDates } from "@/lib/services/pricing";
import {
  buildBlockedDateRanges,
  findAvailabilityConflict,
  formatConflictMessage,
  type RawBookingRange,
  type RawRoomBlockRange,
} from "@/lib/services/availabilityUtils";
import {
  normalizeRoomRecord,
  validateSuiteStayEligibility,
} from "@/lib/services/roomUtils";
import { loadActiveRevenueConfig } from "@/lib/services/revenueService";
import { calculateDynamicStayPricing } from "@/lib/services/revenueUtils";
import {
  ACTIVE_OCCUPANCY_STATUSES,
  type RoomBlockType,
} from "@/lib/types/pms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const checkIn = (
      searchParams.get("checkIn") ||
      searchParams.get("checkin") ||
      ""
    ).trim();
    const checkOut = (
      searchParams.get("checkOut") ||
      searchParams.get("checkout") ||
      ""
    ).trim();

    await expireStaleBookingHolds({ minIntervalMs: 30_000 });

    const admin = createAdminClient();
    const todayIso = new Date().toISOString().slice(0, 10);
    const fromIso = checkIn && checkIn < todayIso ? checkIn : todayIso;

    const [settings, roomsRes, imagesRes, bookingsRes, blocksRes, revenueConfig] =
      await Promise.all([
        getPublicHotelSettings(),
        admin.from("rooms").select("*").order("created_at", { ascending: false }),
        admin.from("room_images").select("*"),
        admin
          .from("bookings")
          .select("id, room_id, check_in, check_out, status")
          .in("status", [...ACTIVE_OCCUPANCY_STATUSES])
          .gte("check_out", fromIso),
        admin
          .from("room_blocks")
          .select(
            "id, room_id, start_date, end_date, block_type, reason, channel_connection_id"
          )
          .gte("end_date", fromIso),
        loadActiveRevenueConfig(),
      ]);

    if (roomsRes.error) {
      console.error("Rooms search query error:", roomsRes.error.message);
      return NextResponse.json(
        { error: "Failed to load suite availability." },
        { status: 500 }
      );
    }

    const rawRooms = (
      (roomsRes.data ?? []) as Array<Record<string, unknown>>
    ).filter((r) => String(r.status ?? "active") !== "draft");

    const imagesByRoom = new Map<string, Array<Record<string, unknown>>>();
    if (!imagesRes.error) {
      for (const img of (imagesRes.data ?? []) as Array<
        Record<string, unknown>
      >) {
        const rid = String(img.room_id);
        const list = imagesByRoom.get(rid) ?? [];
        list.push(img);
        imagesByRoom.set(rid, list);
      }
    }

    const bookingsByRoom = new Map<string, RawBookingRange[]>();
    if (!bookingsRes.error) {
      for (const b of (bookingsRes.data ?? []) as Array<
        Record<string, unknown>
      >) {
        const rid = String(b.room_id);
        const list = bookingsByRoom.get(rid) ?? [];
        list.push({
          id: String(b.id),
          check_in: String(b.check_in),
          check_out: String(b.check_out),
          status: String(b.status),
        });
        bookingsByRoom.set(rid, list);
      }
    }

    const blocksByRoom = new Map<string, RawRoomBlockRange[]>();
    if (!blocksRes.error) {
      for (const blk of (blocksRes.data ?? []) as Array<
        Record<string, unknown>
      >) {
        const rid = String(blk.room_id);
        const list = blocksByRoom.get(rid) ?? [];
        list.push({
          id: String(blk.id),
          start_date: String(blk.start_date),
          end_date: String(blk.end_date),
          block_type: String(blk.block_type) as RoomBlockType,
          reason: blk.reason ? String(blk.reason) : null,
          channel_connection_id: blk.channel_connection_id
            ? String(blk.channel_connection_id)
            : null,
        });
        blocksByRoom.set(rid, list);
      }
    }

    const hasDates = Boolean(checkIn && checkOut);
    let globalDateError: string | null = null;
    let requestedNights = 0;

    if (hasDates) {
      const check = parseAndValidateStayDates(checkIn, checkOut, 365);
      if (!check.ok) {
        globalDateError = check.error;
      } else {
        requestedNights = check.nights;
      }
    }

    const suites = rawRooms
      .map((raw) => {
        const suite = normalizeRoomRecord(
          raw,
          imagesByRoom.get(String(raw.id)) ?? []
        );
        const blockedRanges = buildBlockedDateRanges({
          bookings: bookingsByRoom.get(suite.id) ?? [],
          roomBlocks: blocksByRoom.get(suite.id) ?? [],
        });

        let available = suite.status === "active";
        let unavailableReason: string | null = available
          ? null
          : "Temporarily out of service";
        let stayTotalDollars: number | null = null;

        if (hasDates) {
          if (globalDateError) {
            available = false;
            unavailableReason = globalDateError;
          } else {
            const stayCheck = validateSuiteStayEligibility({
              status: suite.status,
              minNights: suite.min_nights,
              maxNights: suite.max_nights,
              nights: requestedNights,
            });
            if (!stayCheck.ok) {
              available = false;
              unavailableReason = stayCheck.error;
            } else {
              const conflict = findAvailabilityConflict(
                checkIn,
                checkOut,
                blockedRanges
              );
              if (conflict) {
                available = false;
                unavailableReason = formatConflictMessage(conflict);
              } else {
                available = true;
                unavailableReason = null;
              }
            }

            const { pricing } = calculateDynamicStayPricing({
              baseNightlyDollars: suite.price_per_night,
              roomId: suite.id,
              checkIn,
              nights: requestedNights,
              paymentPlan: "full",
              settings,
              rateRules: revenueConfig.rateRules,
            });
            stayTotalDollars = Number((pricing.totalCents / 100).toFixed(2));
          }
        }

        return {
          ...suite,
          available,
          unavailableReason,
          stayNights: requestedNights,
          stayTotalDollars,
        };
      })
      .sort((a, b) => {
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return b.created_at.localeCompare(a.created_at);
      });

    const categories = Array.from(
      new Set(suites.map((s) => s.category).filter(Boolean))
    ).sort();
    const viewTypes = Array.from(
      new Set(suites.map((s) => s.view_type).filter(Boolean))
    ).sort();

    return NextResponse.json({
      currency: settings.currency,
      checkIn: checkIn || null,
      checkOut: checkOut || null,
      nights: requestedNights,
      dateError: globalDateError,
      facets: {
        categories,
        viewTypes,
      },
      suites,
    });
  } catch (err) {
    console.error("Rooms search API error:", err);
    return NextResponse.json(
      { error: "Failed to search suite availability." },
      { status: 500 }
    );
  }
}
