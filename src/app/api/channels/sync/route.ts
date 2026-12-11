import { NextResponse, type NextRequest } from "next/server";
import {
  syncAllEnabledIcalConnections,
  verifyCronSyncBearer,
} from "@/lib/services/channelService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handleSync(request: NextRequest) {
  try {
    const authHeader = request.headers.get("authorization");
    const authorized = await verifyCronSyncBearer(authHeader);
    if (!authorized) {
      return NextResponse.json(
        { error: "Unauthorized cron sync token." },
        { status: 401 }
      );
    }

    const results = await syncAllEnabledIcalConnections();
    const failed = results.filter((r) => !r.success).length;

    return NextResponse.json({
      success: failed === 0,
      syncedCount: results.length,
      failedCount: failed,
      results,
    });
  } catch (err) {
    console.error("Scheduled iCal sync error:", err);
    return NextResponse.json(
      { error: "Scheduled channel sync failed." },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleSync(request);
}

export async function POST(request: NextRequest) {
  return handleSync(request);
}
