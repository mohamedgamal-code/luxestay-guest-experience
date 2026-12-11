import { NextResponse, type NextRequest } from "next/server";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { buildGoogleHotelListXml } from "@/lib/services/channelUtils";
import { getTrustedOrigin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const settings = await getPublicHotelSettings();
    const origin = getTrustedOrigin(request);
    const xml = buildGoogleHotelListXml({ settings, origin });

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch (err) {
    console.error("Google hotel-list XML error:", err);
    return NextResponse.json(
      { error: "Failed to build Google Hotel List XML." },
      { status: 500 }
    );
  }
}
