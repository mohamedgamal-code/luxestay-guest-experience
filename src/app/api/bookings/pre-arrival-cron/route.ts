import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { verifyCronSyncBearer } from "@/lib/services/channelService";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { sendPreArrivalEmail } from "@/lib/services/emailService";
import { isBookingEligibleForPreArrivalCron } from "@/lib/services/preCheckinUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getTodayInTimezone(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC
  }
  return new Date().toISOString().slice(0, 10);
}

async function handlePreArrivalCron(request: NextRequest) {
  try {
    const authHeader = request.headers.get("authorization");
    const authorized = await verifyCronSyncBearer(authHeader);
    if (!authorized) {
      return NextResponse.json(
        { error: "Unauthorized cron token." },
        { status: 401 }
      );
    }

    const admin = createAdminClient();
    const settings = await getPublicHotelSettings();
    const todayStr = getTodayInTimezone(settings.timezone || "America/Vancouver");

    // Bound SQL scan to the 48-hour arrival window (check_in between today and today + 2 days)
    const [y, m, d] = todayStr.split("-").map(Number);
    const maxDateObj = new Date(Date.UTC(y, m - 1, d + 2));
    const maxCheckInStr = maxDateObj.toISOString().slice(0, 10);

    const { data: bookings, error } = await admin
      .from("bookings")
      .select("id, status, check_in, pre_arrival_email_sent_at")
      .eq("status", "confirmed")
      .is("pre_arrival_email_sent_at", null)
      .gte("check_in", todayStr)
      .lte("check_in", maxCheckInStr);

    if (error) {
      console.error("Pre-arrival cron query error:", error.message);
      return NextResponse.json(
        { error: "Failed to load upcoming bookings." },
        { status: 500 }
      );
    }

    let sentCount = 0;
    let skippedCount = 0;
    const nowIso = new Date().toISOString();

    const eligibleIds: string[] = [];
    for (const row of (bookings ?? []) as Array<Record<string, unknown>>) {
      const eligible = isBookingEligibleForPreArrivalCron({
        status: String(row.status || ""),
        checkIn: String(row.check_in || "").slice(0, 10),
        todayStr,
        preArrivalEmailSentAt: row.pre_arrival_email_sent_at
          ? String(row.pre_arrival_email_sent_at)
          : null,
      });
      if (!eligible) {
        skippedCount += 1;
      } else {
        eligibleIds.push(String(row.id));
      }
    }

    const BATCH_SIZE = 5;
    for (let i = 0; i < eligibleIds.length; i += BATCH_SIZE) {
      const batch = eligibleIds.slice(i, i + BATCH_SIZE);
      const results = await Promise.allSettled(
        batch.map(async (bookingId) => {
          // Atomically claim pre_arrival_email_sent_at so concurrent cron runs never double-send
          const { data: claimed } = await admin
            .from("bookings")
            .update({ pre_arrival_email_sent_at: nowIso })
            .eq("id", bookingId)
            .is("pre_arrival_email_sent_at", null)
            .select("id")
            .maybeSingle();

          if (!claimed) {
            return "skipped" as const;
          }

          const res = await sendPreArrivalEmail(bookingId);
          if (res.success) {
            return "sent" as const;
          }

          // Release claim on transient email failure so the next cron run can retry
          await admin
            .from("bookings")
            .update({ pre_arrival_email_sent_at: null })
            .eq("id", bookingId)
            .eq("pre_arrival_email_sent_at", nowIso);
          return "failed" as const;
        })
      );

      for (const r of results) {
        if (r.status === "fulfilled" && r.value === "sent") {
          sentCount += 1;
        } else {
          skippedCount += 1;
        }
      }
    }

    return NextResponse.json({
      success: true,
      todayStr,
      sentCount,
      skippedCount,
    });
  } catch (err) {
    console.error("Pre-arrival cron error:", err);
    return NextResponse.json(
      { error: "Pre-arrival email cron failed." },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handlePreArrivalCron(request);
}

export async function POST(request: NextRequest) {
  return handlePreArrivalCron(request);
}
