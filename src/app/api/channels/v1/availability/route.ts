import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { getSuiteBlockedRanges } from "@/lib/services/availabilityService";
import { verifyChannelApiBearer } from "@/lib/services/channelService";
import { addIsoDays } from "@/lib/services/calendarUtils";
import { normalizeRoomRecord, sqftToSqm } from "@/lib/services/roomUtils";
import { AMENITY_MAP } from "@/lib/types/rooms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const authorized = await verifyChannelApiBearer(
      request.headers.get("authorization")
    );
    if (!authorized) {
      return NextResponse.json(
        {
          error:
            "Unauthorized. Provide a valid Bearer Channel Manager API key.",
        },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const todayIso = new Date().toISOString().slice(0, 10);
    const fromDate = searchParams.get("from") || todayIso;
    const toDate = searchParams.get("to") || addIsoDays(fromDate, 90);
    const roomIdFilter = searchParams.get("roomId");

    const admin = createAdminClient();
    let roomsQuery = admin.from("rooms").select("*");
    if (roomIdFilter) {
      roomsQuery = roomsQuery.eq("id", roomIdFilter);
    }

    let imagesQuery = admin.from("room_images").select("*");
    if (roomIdFilter) {
      imagesQuery = imagesQuery.eq("room_id", roomIdFilter);
    }

    const [settings, roomsRes, imagesRes] = await Promise.all([
      getPublicHotelSettings(),
      roomsQuery.order("created_at", { ascending: false }),
      imagesQuery,
    ]);

    if (roomsRes.error) {
      return NextResponse.json(
        { error: roomsRes.error.message },
        { status: 500 }
      );
    }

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

    // Only expose active bookable suites to external OTA / Channel Manager consumers
    const activeRooms = ((roomsRes.data ?? []) as Array<
      Record<string, unknown>
    >)
      .filter((r) => String(r.status ?? "active") === "active")
      .map((r) => normalizeRoomRecord(r, imagesByRoom.get(String(r.id)) ?? []));

    const suites = await Promise.all(
      activeRooms.map(async (suite, idx) => {
        const blocked = await getSuiteBlockedRanges({
          roomId: suite.id,
          fromDate,
          toDate,
          skipExpireHolds: idx > 0,
        });

        return {
          roomId: suite.id,
          slug: suite.slug,
          roomNumber: suite.room_number || undefined,
          name: suite.name,
          shortDescription: suite.short_description,
          category: suite.category,
          capacity: suite.capacity,
          maxAdults: suite.max_adults,
          maxChildren: suite.max_children,
          sizeSqft: suite.size_sqft,
          sizeSqm: sqftToSqm(suite.size_sqft),
          bathrooms: suite.bathrooms,
          viewType: suite.view_type || undefined,
          floorLabel: suite.floor_label || undefined,
          bedConfiguration: suite.bed_configuration,
          minNights: suite.min_nights,
          maxNights: suite.max_nights,
          petFriendly: suite.pet_friendly,
          accessible: suite.accessible,
          smokingAllowed: suite.smoking_allowed,
          amenities: suite.amenities.map((key) => {
            const def = AMENITY_MAP.get(key);
            return {
              key,
              label: def?.label ?? key,
              otaCode: def?.otaCode ?? key.toUpperCase(),
            };
          }),
          images: suite.images.map((img) => ({
            url: img.url,
            category: img.category,
            caption: img.caption,
            altText: img.alt_text,
            isCover: img.is_cover,
          })),
          nightlyRateDollars: suite.price_per_night,
          currency: settings.currency,
          blockedRanges: blocked.map((b) => ({
            checkIn: b.checkIn,
            checkOut: b.checkOut,
            kind: b.kind,
          })),
        };
      })
    );

    return NextResponse.json({
      property: {
        name: settings.hotel_name,
        address: settings.contact_address,
        currency: settings.currency,
        timezone: settings.timezone,
        checkinHour: settings.checkin_hour,
        checkoutHour: settings.checkout_hour,
      },
      window: { from: fromDate, to: toDate },
      suites,
    });
  } catch (err) {
    console.error("Channel API availability error:", err);
    return NextResponse.json(
      { error: "Failed to load availability." },
      { status: 500 }
    );
  }
}
