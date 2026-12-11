import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { getSuiteBlockedRanges } from "@/lib/services/availabilityService";
import { buildGoogleAvailabilityXml } from "@/lib/services/channelUtils";
import { addIsoDays } from "@/lib/services/calendarUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const rawDays = Number(searchParams.get("days") || 90);
    const horizonDays = Number.isFinite(rawDays)
      ? Math.max(1, Math.min(365, Math.round(rawDays)))
      : 90;

    const todayIso = new Date().toISOString().slice(0, 10);
    const toDate = addIsoDays(todayIso, horizonDays);

    const admin = createAdminClient();
    const [settings, roomsRes] = await Promise.all([
      getPublicHotelSettings(),
      admin
        .from("rooms")
        .select(
          "id, name, price_per_night, capacity, max_adults, min_nights, max_nights, status"
        )
        .order("created_at", { ascending: false }),
    ]);

    const roomsList = (
      (roomsRes.data ?? []) as Array<{
        id: string;
        name: string;
        price_per_night: number;
        capacity?: number;
        max_adults?: number;
        min_nights?: number;
        max_nights?: number;
        status?: string;
      }>
    ).filter((r) => String(r.status ?? "active") === "active");

    const roomsWithBlocks = await Promise.all(
      roomsList.map(async (room, idx) => {
        const blockedRanges = await getSuiteBlockedRanges({
          roomId: String(room.id),
          fromDate: todayIso,
          toDate,
          skipExpireHolds: idx > 0,
        });
        return {
          id: String(room.id),
          name: String(room.name),
          price_per_night: Number(room.price_per_night),
          capacity: Number(room.capacity ?? 2),
          max_adults: Number(room.max_adults ?? room.capacity ?? 2),
          min_nights: Number(room.min_nights ?? 1),
          max_nights: Number(room.max_nights ?? 60),
          blockedRanges,
        };
      })
    );

    const xml = buildGoogleAvailabilityXml({
      settings,
      rooms: roomsWithBlocks,
      startDate: todayIso,
      horizonDays,
    });

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=120",
      },
    });
  } catch (err) {
    console.error("Google availability XML error:", err);
    return NextResponse.json(
      { error: "Failed to build Google Hotel Center ARI XML." },
      { status: 500 }
    );
  }
}
