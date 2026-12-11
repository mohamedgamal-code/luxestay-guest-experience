import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { getSuiteBlockedRanges } from "@/lib/services/availabilityService";
import { generateRoomIcalFeed } from "@/lib/services/channelUtils";
import { verifyRoomIcalToken } from "@/lib/services/channelService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ roomId: string }> }
) {
  try {
    const { roomId } = await context.params;
    const token = new URL(request.url).searchParams.get("token");

    const isValid = await verifyRoomIcalToken(roomId, token);
    if (!isValid) {
      return NextResponse.json(
        { error: "Invalid or expired iCalendar feed token." },
        { status: 401 }
      );
    }

    const admin = createAdminClient();
    const [{ data: room, error }, settings, blockedRanges] = await Promise.all([
      admin.from("rooms").select("id, name").eq("id", roomId).maybeSingle(),
      getPublicHotelSettings(),
      getSuiteBlockedRanges({ roomId }),
    ]);

    if (error || !room) {
      return NextResponse.json({ error: "Suite not found." }, { status: 404 });
    }

    const ics = generateRoomIcalFeed({
      hotelName: settings.hotel_name,
      roomId: String(room.id),
      roomName: String(room.name),
      blockedRanges,
    });

    const shortId = String(room.id).slice(0, 8);
    return new NextResponse(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `inline; filename="luxestay-${shortId}.ics"`,
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    console.error("iCal export error:", err);
    return NextResponse.json(
      { error: "Failed to generate iCalendar feed." },
      { status: 500 }
    );
  }
}
