import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/utils/supabase/admin";
import { verifyCleanerReadyToken } from "@/lib/guestToken";
import { checkRateLimit } from "@/lib/security";

export const runtime = "nodejs";

const CleanerReadySchema = z.object({
  roomId: z.string().min(1),
  token: z.string().min(1),
  cleanerName: z.string().trim().max(80).optional().default(""),
});

/**
 * POST-only endpoint called by the one-tap mobile /cleaner/ready confirmation
 * page so email prefetch scanners never accidentally mark suites ready.
 * Transitions dirty / in_progress -> inspecting.
 */
export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      "unknown";
    const rl = checkRateLimit({
      key: `cleaner-ready:${ip}`,
      maxRequests: 20,
      windowMs: 5 * 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many requests. Try again in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = CleanerReadySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid cleaning confirmation request." },
        { status: 400 }
      );
    }

    const { roomId, token, cleanerName } = parsed.data;
    if (!verifyCleanerReadyToken({ token, roomId })) {
      return NextResponse.json(
        { error: "This cleaning link is invalid or has expired." },
        { status: 403 }
      );
    }

    const admin = createAdminClient();
    const { data: room, error: fetchErr } = await admin
      .from("rooms")
      .select("id, name, room_number, housekeeping_status, housekeeping_assigned_to")
      .eq("id", roomId)
      .maybeSingle();

    if (fetchErr || !room) {
      return NextResponse.json({ error: "Suite not found." }, { status: 404 });
    }

    const currentStatus = String(room.housekeeping_status ?? "clean");
    const now = new Date().toISOString();

    // Only transition suites that actually need cleaning; never regress clean or out_of_order suites
    if (currentStatus !== "dirty" && currentStatus !== "in_progress") {
      return NextResponse.json({
        success: true,
        alreadyUpdated: true,
        roomName: String(room.name ?? "Suite"),
        roomNumber: room.room_number ? String(room.room_number) : "",
        status: currentStatus,
        updatedAt: now,
      });
    }

    const patch: Record<string, unknown> = {
      housekeeping_status: "inspecting",
      housekeeping_updated_at: now,
    };
    if (cleanerName) {
      patch.housekeeping_assigned_to = cleanerName;
    }

    const { error: updateErr } = await admin
      .from("rooms")
      .update(patch)
      .eq("id", roomId)
      .in("housekeeping_status", ["dirty", "in_progress"]);

    if (updateErr) {
      console.error("Cleaner ready update error:", updateErr.message);
      return NextResponse.json(
        { error: "Could not update suite status. Please try again." },
        { status: 500 }
      );
    }

    revalidatePath("/admin/housekeeping");
    revalidatePath("/admin/dashboard");

    return NextResponse.json({
      success: true,
      roomName: String(room.name ?? "Suite"),
      roomNumber: room.room_number ? String(room.room_number) : "",
      status: "inspecting",
      updatedAt: now,
    });
  } catch (err) {
    console.error("Cleaner ready route error:", err);
    return NextResponse.json(
      { error: "Unable to confirm suite cleaning right now." },
      { status: 500 }
    );
  }
}
