import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { verifyCronSyncBearer } from "@/lib/services/channelService";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { dispatchTransactionalEmail } from "@/lib/services/emailService";
import {
  buildConciergeMessageEmail,
  DEFAULT_MESSAGE_TEMPLATES,
  determineScheduledTriggerForBooking,
  renderMessageTemplate,
  type MessageTemplateRecord,
} from "@/lib/services/messagingUtils";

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

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

async function handleScheduledMessagesCron(request: NextRequest) {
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
    const minCheckIn = addDaysIso(todayStr, -14);
    const maxCheckIn = addDaysIso(todayStr, 2);

    const [templatesRes, bookingsRes] = await Promise.all([
      admin.from("message_templates").select("*").eq("is_active", true),
      admin
        .from("bookings")
        .select(
          "id, confirmation_code, guest_name, guest_email, check_in, check_out, status, rooms(name)"
        )
        .in("status", ["confirmed", "checked_in"])
        .gte("check_in", minCheckIn)
        .lte("check_in", maxCheckIn)
        .gte("check_out", todayStr),
    ]);

    const templates: MessageTemplateRecord[] =
      !templatesRes.error && templatesRes.data && templatesRes.data.length > 0
        ? (templatesRes.data as Array<Record<string, unknown>>).map((t) => ({
            id: String(t.id),
            slug: String(t.slug),
            title: String(t.title),
            trigger_type: String(
              t.trigger_type
            ) as MessageTemplateRecord["trigger_type"],
            body_template: String(t.body_template),
            is_active: Boolean(t.is_active),
          }))
        : DEFAULT_MESSAGE_TEMPLATES.filter((t) => t.is_active);

    const templateByTrigger = new Map<string, MessageTemplateRecord>();
    for (const tpl of templates) {
      if (tpl.trigger_type !== "manual" && !templateByTrigger.has(tpl.trigger_type)) {
        templateByTrigger.set(tpl.trigger_type, tpl);
      }
    }

    const bookings = (bookingsRes.data ?? []) as Array<Record<string, unknown>>;
    const origin =
      process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, "") ||
      "http://localhost:3000";

    const jobs: Array<{
      booking: Record<string, unknown>;
      template: MessageTemplateRecord;
    }> = [];

    for (const b of bookings) {
      const trigger = determineScheduledTriggerForBooking({
        status: String(b.status || ""),
        checkIn: String(b.check_in || "").slice(0, 10),
        checkOut: String(b.check_out || "").slice(0, 10),
        todayStr,
      });
      if (!trigger) continue;
      const tpl = templateByTrigger.get(trigger);
      if (!tpl) continue;
      jobs.push({ booking: b, template: tpl });
    }

    let sentCount = 0;
    let skippedCount = 0;
    const BATCH_SIZE = 5;

    for (let i = 0; i < jobs.length; i += BATCH_SIZE) {
      const batch = jobs.slice(i, i + BATCH_SIZE);
      const results = await Promise.allSettled(
        batch.map(async ({ booking, template }) => {
          const bookingId = String(booking.id);

          // Dedupe check (backed by unique partial index in Postgres)
          const { data: existing } = await admin
            .from("booking_messages")
            .select("id")
            .eq("booking_id", bookingId)
            .eq("template_slug", template.slug)
            .maybeSingle();

          if (existing) return "skipped" as const;

          const roomName =
            (booking.rooms as { name?: string } | null)?.name || "Your Suite";
          const code = String(
            booking.confirmation_code || bookingId.slice(0, 8)
          );
          const guestName = String(booking.guest_name || "Guest");
          const bodyText = renderMessageTemplate(template.body_template, {
            guestName,
            roomName,
            checkIn: String(booking.check_in || "").slice(0, 10),
            checkOut: String(booking.check_out || "").slice(0, 10),
            confirmationCode: code,
            hotelName: settings.hotel_name,
            checkinHour: settings.checkin_hour,
            checkoutHour: settings.checkout_hour,
          });

          const { error: insertErr } = await admin
            .from("booking_messages")
            .insert({
              booking_id: bookingId,
              sender_role: "system",
              sender_name: `${settings.hotel_name} Concierge`,
              body: bodyText,
              template_slug: template.slug,
              read_at: null,
              created_at: new Date().toISOString(),
            });

          if (insertErr) {
            // 23505 means another concurrent cron run already inserted it
            return "skipped" as const;
          }

          if (booking.guest_email) {
            const manageUrl = `${origin}/manage-booking?code=${encodeURIComponent(code)}&email=${encodeURIComponent(String(booking.guest_email))}`;
            const email = buildConciergeMessageEmail({
              hotelName: settings.hotel_name,
              hotelAddress: settings.contact_address,
              hotelPhone: settings.contact_phone,
              hotelEmail: settings.contact_email,
              guestName,
              roomName,
              confirmationCode: code,
              senderName: `${settings.hotel_name} Concierge`,
              messageBody: bodyText,
              manageBookingUrl: manageUrl,
            });
            await dispatchTransactionalEmail({
              template: "concierge_scheduled",
              recipientEmail: String(booking.guest_email),
              subject: email.subject,
              html: email.html,
              text: email.text,
            });
          }

          return "sent" as const;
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
    console.error("Scheduled messages cron error:", err);
    return NextResponse.json(
      { error: "Scheduled messages cron failed." },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handleScheduledMessagesCron(request);
}

export async function POST(request: NextRequest) {
  return handleScheduledMessagesCron(request);
}
