import "server-only";

import { createAdminClient } from "@/utils/supabase/admin";
import { signGuestBookingToken } from "@/lib/guestToken";
import {
  getPublicHotelSettings,
  readVaultSecret,
} from "@/lib/services/settingsService";
import { fallbackConfirmationCode } from "@/lib/services/guestBookingUtils";
import {
  buildBookingCancelledEmail,
  buildBookingConfirmedEmail,
  buildPreArrivalEmail,
  type BookingEmailContext,
} from "@/lib/services/emailUtils";
import type { PricingLineItem } from "@/lib/types/payments";
import type { EmailTemplateKey } from "@/lib/types/operations";

function resolveBaseOrigin(webhookUrl?: string): string {
  const envOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (envOrigin) return envOrigin.replace(/\/$/, "");
  if (webhookUrl) {
    try {
      const u = new URL(webhookUrl);
      return u.origin;
    } catch {
      // ignore invalid URL
    }
  }
  return "http://localhost:3000";
}

export async function dispatchTransactionalEmail(params: {
  bookingId?: string | null;
  template: EmailTemplateKey;
  recipientEmail: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{
  success: boolean;
  status: "sent" | "logged" | "failed";
  provider: string;
  error?: string;
}> {
  const recipient = params.recipientEmail.trim();
  if (!recipient || !recipient.includes("@")) {
    return {
      success: false,
      status: "failed",
      provider: "outbox",
      error: "Missing valid recipient email address.",
    };
  }

  const settings = await getPublicHotelSettings();
  const admin = createAdminClient();

  let provider = "outbox";
  let status: "sent" | "logged" | "failed" = "logged";
  let providerMessageId: string | null = null;
  let errorMessage: string | null = null;

  if (settings.email_provider === "resend") {
    const apiKey = await readVaultSecret("resend_api_key");
    if (apiKey) {
      provider = "resend";
      try {
        const fromHeader = `${settings.email_from_name || settings.hotel_name} <${settings.email_from_address || settings.contact_email}>`;
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: fromHeader,
            to: [recipient],
            subject: params.subject,
            html: params.html,
            text: params.text,
            reply_to: settings.contact_email || undefined,
          }),
        });

        const json = (await res.json().catch(() => ({}))) as {
          id?: string;
          message?: string;
        };

        if (res.ok) {
          status = "sent";
          providerMessageId = json.id ?? null;
        } else {
          status = "failed";
          errorMessage =
            json.message || `Resend returned HTTP ${res.status}.`;
        }
      } catch (err) {
        status = "failed";
        errorMessage =
          err instanceof Error ? err.message : "Network error sending via Resend.";
      }
    } else {
      errorMessage =
        "Resend provider selected, but Resend API Key is not yet saved in Vault. Saved to Outbox instead.";
    }
  }

  try {
    await admin.from("email_logs").insert({
      booking_id: params.bookingId ?? null,
      template: params.template,
      recipient_email: recipient,
      subject: params.subject,
      provider,
      status,
      provider_message_id: providerMessageId,
      error_message: errorMessage,
      html_body: null,
    });
  } catch (logErr) {
    console.warn("email_logs insert skipped (pre-migration DB):", logErr);
  }

  return {
    success: status !== "failed",
    status,
    provider,
    error: errorMessage ?? undefined,
  };
}

async function loadBookingEmailContext(bookingId: string): Promise<{
  recipientEmail: string;
  ctx: BookingEmailContext;
} | null> {
  const admin = createAdminClient();
  const [{ data: booking }, settings] = await Promise.all([
    admin
      .from("bookings")
      .select("*, rooms(name)")
      .eq("id", bookingId)
      .maybeSingle(),
    getPublicHotelSettings(),
  ]);

  if (!booking) return null;

  let recipientEmail = String(booking.guest_email || "").trim();
  if (!recipientEmail && booking.user_id) {
    try {
      const { data: userRes } = await admin.auth.admin.getUserById(
        String(booking.user_id)
      );
      recipientEmail = String(userRes?.user?.email || "").trim();
    } catch {
      recipientEmail = "";
    }
  }

  if (!recipientEmail) return null;

  const confirmationCode =
    booking.confirmation_code
      ? String(booking.confirmation_code)
      : fallbackConfirmationCode(String(booking.id));
  const guestToken = signGuestBookingToken({
    bookingId: String(booking.id),
    guestEmail: recipientEmail,
  });

  const activeWebhook =
    settings.square_environment === "production"
      ? settings.square_production_webhook_url
      : settings.square_sandbox_webhook_url;
  const origin = resolveBaseOrigin(activeWebhook);

  const manageUrl = `${origin}/manage-booking?code=${encodeURIComponent(confirmationCode)}&email=${encodeURIComponent(recipientEmail)}`;
  const folioUrl = `${origin}/folio/${encodeURIComponent(String(booking.id))}?token=${encodeURIComponent(guestToken)}`;

  const roomObj = booking.rooms as { name?: string } | null | undefined;
  const totalCents =
    Number(booking.amount_total_cents || 0) ||
    Math.round(Number(booking.total_price || 0) * 100);

  return {
    recipientEmail,
    ctx: {
      hotelName: settings.hotel_name,
      hotelAddress: settings.contact_address,
      hotelPhone: settings.contact_phone,
      hotelEmail: settings.contact_email,
      checkinHour: settings.checkin_hour,
      checkoutHour: settings.checkout_hour,
      freeCancellationHours: settings.free_cancellation_hours,
      confirmationCode,
      guestName: String(booking.guest_name || recipientEmail.split("@")[0] || "Guest"),
      suiteName: roomObj?.name || "Boutique Suite",
      checkIn: String(booking.check_in).slice(0, 10),
      checkOut: String(booking.check_out).slice(0, 10),
      nights: Math.max(1, Number(booking.nights || 1)),
      currency: String(booking.currency || settings.currency || "CAD"),
      totalCents,
      paidCents: Number(booking.amount_paid_cents || 0),
      discountCents: Number(booking.discount_cents || 0),
      promoCode: booking.promo_code ? String(booking.promo_code) : null,
      specialRequests: booking.special_requests
        ? String(booking.special_requests)
        : "",
      estimatedArrivalTime: booking.estimated_arrival_time
        ? String(booking.estimated_arrival_time)
        : "",
      lineItems: Array.isArray(booking.pricing_breakdown)
        ? (booking.pricing_breakdown as PricingLineItem[])
        : [],
      manageUrl,
      folioUrl,
    },
  };
}

export async function sendBookingConfirmationEmail(
  bookingId: string,
  options?: { ignoreToggle?: boolean }
) {
  try {
    const settings = await getPublicHotelSettings();
    if (!options?.ignoreToggle && !settings.email_send_confirmations) {
      return { success: true, status: "logged" as const, provider: "disabled" };
    }
    const loaded = await loadBookingEmailContext(bookingId);
    if (!loaded) {
      return {
        success: false,
        status: "failed" as const,
        provider: "outbox",
        error: "Booking or guest email not found.",
      };
    }
    const rendered = buildBookingConfirmedEmail(loaded.ctx);
    return await dispatchTransactionalEmail({
      bookingId,
      template: "booking_confirmed",
      recipientEmail: loaded.recipientEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
  } catch (err) {
    console.warn("sendBookingConfirmationEmail failed:", err);
    return {
      success: false,
      status: "failed" as const,
      provider: "outbox",
      error: err instanceof Error ? err.message : "Email dispatch failed.",
    };
  }
}

export async function sendBookingCancellationEmail(
  bookingId: string,
  refundInfo: { refundedCents: number; retainedDepositCents: number }
) {
  try {
    const settings = await getPublicHotelSettings();
    if (!settings.email_send_cancellations) {
      return { success: true, status: "logged" as const, provider: "disabled" };
    }
    const loaded = await loadBookingEmailContext(bookingId);
    if (!loaded) return null;
    const rendered = buildBookingCancelledEmail({
      ...loaded.ctx,
      refundedCents: refundInfo.refundedCents,
      retainedDepositCents: refundInfo.retainedDepositCents,
    });
    return await dispatchTransactionalEmail({
      bookingId,
      template: "booking_cancelled",
      recipientEmail: loaded.recipientEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
  } catch (err) {
    console.warn("sendBookingCancellationEmail failed:", err);
    return null;
  }
}

export async function sendPreArrivalEmail(bookingId: string) {
  try {
    const loaded = await loadBookingEmailContext(bookingId);
    if (!loaded) {
      return {
        success: false,
        status: "failed" as const,
        provider: "outbox",
        error: "Booking or guest email not found.",
      };
    }
    const rendered = buildPreArrivalEmail(loaded.ctx);
    return await dispatchTransactionalEmail({
      bookingId,
      template: "pre_arrival",
      recipientEmail: loaded.recipientEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
  } catch (err) {
    console.warn("sendPreArrivalEmail failed:", err);
    return {
      success: false,
      status: "failed" as const,
      provider: "outbox",
      error: err instanceof Error ? err.message : "Email dispatch failed.",
    };
  }
}
