export type MessageSenderRole = "guest" | "staff" | "system";
export type MessageTriggerType =
  | "manual"
  | "before_checkin_24h"
  | "mid_stay"
  | "morning_checkout";

export interface BookingMessageRecord {
  id: string;
  booking_id: string;
  sender_role: MessageSenderRole;
  sender_name: string;
  body: string;
  template_slug: string | null;
  read_at: string | null;
  created_at: string;
}

export interface MessageTemplateRecord {
  id: string;
  slug: string;
  title: string;
  trigger_type: MessageTriggerType;
  body_template: string;
  is_active: boolean;
}

export interface ThreadBookingContext {
  id: string;
  confirmation_code: string;
  guest_name: string;
  guest_email: string;
  room_name: string;
  check_in: string;
  check_out: string;
  status: string;
}

export interface BookingThreadSummary {
  booking: ThreadBookingContext;
  messages: BookingMessageRecord[];
  unreadGuestCount: number;
  lastMessageAt: string;
  lastMessagePreview: string;
}

export const DEFAULT_MESSAGE_TEMPLATES: MessageTemplateRecord[] = [
  {
    id: "tpl-arrival-24h",
    slug: "arrival_24h",
    title: "T-24h Arrival Welcome",
    trigger_type: "before_checkin_24h",
    body_template:
      "Hello {{guest_name}}, we look forward to welcoming you to {{room_name}} tomorrow ({{check_in}}). Check-in begins at {{checkin_hour}}. Reply here anytime if you need valet, luggage storage, or early arrival arrangements.",
    is_active: true,
  },
  {
    id: "tpl-mid-stay",
    slug: "mid_stay_check",
    title: "Mid-Stay Comfort Check",
    trigger_type: "mid_stay",
    body_template:
      "Hello {{guest_name}}, we hope you are enjoying your stay in {{room_name}} at {{hotel_name}}. Please let us know here if you need fresh towels, tea replenishment, or restaurant recommendations.",
    is_active: true,
  },
  {
    id: "tpl-morning-checkout",
    slug: "morning_checkout",
    title: "Checkout Morning Reminder",
    trigger_type: "morning_checkout",
    body_template:
      "Good morning {{guest_name}}! A gentle reminder that checkout for {{room_name}} is at {{checkout_hour}} today ({{check_out}}). Reply here if you would like us to store your luggage or arrange an airport transfer.",
    is_active: true,
  },
  {
    id: "tpl-early-ready",
    slug: "early_checkin_ready",
    title: "Suite Ready Early (Quick Reply)",
    trigger_type: "manual",
    body_template:
      "Good news {{guest_name}} — {{room_name}} has been inspected and is ready for you early! Feel free to head over whenever you arrive.",
    is_active: true,
  },
];

export function formatHourLabel(hour: number): string {
  const safe = Math.max(0, Math.min(23, Math.round(hour)));
  const period = safe >= 12 ? "PM" : "AM";
  const h12 = safe % 12 === 0 ? 12 : safe % 12;
  return `${h12}:00 ${period}`;
}

export function renderMessageTemplate(
  template: string,
  vars: {
    guestName?: string;
    roomName?: string;
    checkIn?: string;
    checkOut?: string;
    confirmationCode?: string;
    hotelName?: string;
    checkinHour?: number;
    checkoutHour?: number;
  }
): string {
  const replacements: Record<string, string> = {
    guest_name: (vars.guestName || "Guest").trim(),
    room_name: (vars.roomName || "your suite").trim(),
    check_in: (vars.checkIn || "").slice(0, 10),
    check_out: (vars.checkOut || "").slice(0, 10),
    confirmation_code: (vars.confirmationCode || "").trim(),
    hotel_name: (vars.hotelName || "Pender & Silk").trim(),
    checkin_hour: formatHourLabel(vars.checkinHour ?? 14),
    checkout_hour: formatHourLabel(vars.checkoutHour ?? 12),
  };

  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, key: string) => {
    return key in replacements ? replacements[key] : "";
  });
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  return Math.round((b - a) / 86_400_000);
}

/**
 * Determines which automated lifecycle message trigger (if any) applies to a booking today.
 */
export function determineScheduledTriggerForBooking(params: {
  status: string;
  checkIn: string;
  checkOut: string;
  todayStr: string;
}): Exclude<MessageTriggerType, "manual"> | null {
  if (params.status !== "confirmed" && params.status !== "checked_in") {
    return null;
  }

  const daysUntilCheckIn = diffDaysIso(params.todayStr, params.checkIn);
  const daysUntilCheckOut = diffDaysIso(params.todayStr, params.checkOut);
  const totalNights = diffDaysIso(params.checkIn, params.checkOut);

  if (daysUntilCheckIn === 1) {
    return "before_checkin_24h";
  }
  if (daysUntilCheckOut === 0) {
    return "morning_checkout";
  }
  // Mid-stay check on day 2 of a 2+ night stay (after check-in day, before checkout day)
  if (daysUntilCheckIn === -1 && daysUntilCheckOut >= 1 && totalNights >= 2) {
    return "mid_stay";
  }

  return null;
}

/**
 * Groups flat booking messages into sorted concierge inbox threads.
 */
export function buildBookingThreads(
  messages: BookingMessageRecord[],
  bookings: ThreadBookingContext[]
): BookingThreadSummary[] {
  const bookingMap = new Map(bookings.map((b) => [b.id, b]));
  const grouped = new Map<string, BookingMessageRecord[]>();

  for (const msg of messages) {
    if (!bookingMap.has(msg.booking_id)) continue;
    const list = grouped.get(msg.booking_id) ?? [];
    list.push(msg);
    grouped.set(msg.booking_id, list);
  }

  const threads: BookingThreadSummary[] = [];
  for (const [bookingId, list] of grouped.entries()) {
    const booking = bookingMap.get(bookingId)!;
    const sorted = [...list].sort((a, b) =>
      a.created_at.localeCompare(b.created_at)
    );
    const last = sorted[sorted.length - 1];
    const unreadGuestCount = sorted.filter(
      (m) => m.sender_role === "guest" && !m.read_at
    ).length;

    threads.push({
      booking,
      messages: sorted,
      unreadGuestCount,
      lastMessageAt: last.created_at,
      lastMessagePreview: last.body.slice(0, 140),
    });
  }

  return threads.sort((a, b) => {
    if (a.unreadGuestCount > 0 && b.unreadGuestCount === 0) return -1;
    if (b.unreadGuestCount > 0 && a.unreadGuestCount === 0) return 1;
    return b.lastMessageAt.localeCompare(a.lastMessageAt);
  });
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildConciergeMessageEmail(params: {
  hotelName: string;
  hotelAddress: string;
  hotelPhone: string;
  hotelEmail: string;
  guestName: string;
  roomName: string;
  confirmationCode: string;
  senderName: string;
  messageBody: string;
  manageBookingUrl: string;
}): { subject: string; html: string; text: string } {
  const safeHotel = escapeHtml(params.hotelName);
  const safeGuest = escapeHtml(params.guestName || "Guest");
  const safeRoom = escapeHtml(params.roomName);
  const safeCode = escapeHtml(params.confirmationCode);
  const safeSender = escapeHtml(params.senderName || `${params.hotelName} Concierge`);
  const safeBody = escapeHtml(params.messageBody).replace(/\n/g, "<br/>");
  const safeUrl = escapeHtml(params.manageBookingUrl);

  const subject = `New message from ${params.hotelName} Concierge (${params.confirmationCode})`;
  const html = `
    <div style="font-family: Georgia, serif; background:#faf8f4; padding:28px; color:#1f2421;">
      <div style="max-width:560px; margin:0 auto; background:#ffffff; border:1px solid #e2ddd3; border-radius:8px; padding:28px;">
        <p style="font-size:11px; letter-spacing:2px; text-transform:uppercase; color:#8b6d3c; margin:0 0 8px;">${safeHotel} · Concierge Desk</p>
        <h2 style="margin:0 0 12px; font-size:20px; color:#1c3228;">Message regarding ${safeRoom} (${safeCode})</h2>
        <p style="font-size:14px; color:#4b5550; margin:0 0 16px;">Hello ${safeGuest}, ${safeSender} sent you a message:</p>
        <div style="background:#f6f3ec; border-left:3px solid #8b6d3c; padding:16px; border-radius:4px; font-size:14px; line-height:1.6; color:#1f2421; margin-bottom:20px;">
          ${safeBody}
        </div>
        <p style="margin:0 0 20px;">
          <a href="${safeUrl}" style="display:inline-block; background:#1c3228; color:#ffffff; text-decoration:none; padding:12px 22px; border-radius:999px; font-family:sans-serif; font-size:13px; font-weight:600;">
            Reply in Your Reservation Portal
          </a>
        </p>
        <p style="font-size:12px; color:#6b726d; margin:0;">
          ${safeHotel} · ${escapeHtml(params.hotelAddress)} · ${escapeHtml(params.hotelPhone)} · ${escapeHtml(params.hotelEmail)}
        </p>
      </div>
    </div>
  `.trim();

  const text = [
    `${params.hotelName} Concierge (${params.confirmationCode})`,
    `Hello ${params.guestName || "Guest"},`,
    "",
    `${params.senderName || "Concierge"} sent you a message about ${params.roomName}:`,
    "",
    params.messageBody,
    "",
    `Reply online: ${params.manageBookingUrl}`,
  ].join("\n");

  return { subject, html, text };
}
