import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/utils/supabase/admin";
import { checkRateLimit } from "@/lib/security";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { dispatchTransactionalEmail } from "@/lib/services/emailService";
import { escapeEmailHtml } from "@/lib/services/emailUtils";

export const runtime = "nodejs";

const InquirySchema = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(100),
  email: z.string().trim().email("Please enter a valid email address.").max(160),
  phone: z.string().trim().max(40).optional().default(""),
  inquiry_type: z
    .enum(["general", "group_block", "private_event", "concierge", "press"])
    .default("general"),
  preferred_dates: z.string().trim().max(120).optional().default(""),
  guest_count: z.coerce.number().int().min(1).max(500).nullable().optional().default(null),
  message: z
    .string()
    .trim()
    .min(10, "Please share a few details about your inquiry.")
    .max(2000),
});

export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      "unknown";
    const rl = checkRateLimit({
      key: `guest-inquiry:${ip}`,
      maxRequests: 5,
      windowMs: 10 * 60_000,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Too many inquiries submitted. Please try again in ${rl.retryAfterSeconds}s.`,
        },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = InquirySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid inquiry details." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const now = new Date().toISOString();
    const { data, error } = await admin
      .from("guest_inquiries")
      .insert({
        ...parsed.data,
        status: "new",
        admin_notes: "",
        created_at: now,
        updated_at: now,
      })
      .select("id")
      .single();

    if (error) {
      console.error("Guest inquiry insert error:", error.message);
      return NextResponse.json(
        { error: "Could not save your inquiry. Please try again shortly." },
        { status: 500 }
      );
    }

    // Notify hotel concierge inbox asynchronously (non-blocking if outbox mode)
    const settings = await getPublicHotelSettings();
    if (settings.contact_email) {
      await dispatchTransactionalEmail({
        template: "test",
        recipientEmail: settings.contact_email,
        subject: `New ${parsed.data.inquiry_type.replace(/_/g, " ")} inquiry from ${parsed.data.name}`,
        html: `<div style="font-family:sans-serif;padding:20px;color:#0D1E34;">
          <h2>New Guest Inquiry (${escapeEmailHtml(parsed.data.inquiry_type.replace(/_/g, " "))})</h2>
          <p><strong>From:</strong> ${escapeEmailHtml(parsed.data.name)} (${escapeEmailHtml(parsed.data.email)}) ${parsed.data.phone ? `· ${escapeEmailHtml(parsed.data.phone)}` : ""}</p>
          ${parsed.data.preferred_dates ? `<p><strong>Dates:</strong> ${escapeEmailHtml(parsed.data.preferred_dates)}</p>` : ""}
          ${parsed.data.guest_count ? `<p><strong>Guests / Suites:</strong> ${parsed.data.guest_count}</p>` : ""}
          <p style="margin-top:12px;white-space:pre-line;">${escapeEmailHtml(parsed.data.message)}</p>
        </div>`,
        text: `New ${parsed.data.inquiry_type} inquiry from ${parsed.data.name} (${parsed.data.email}): ${parsed.data.message}`,
      });
    }

    return NextResponse.json({ success: true, id: data?.id });
  } catch (err) {
    console.error("Guest inquiry route error:", err);
    return NextResponse.json(
      { error: "Failed to submit inquiry. Please try again shortly." },
      { status: 500 }
    );
  }
}
