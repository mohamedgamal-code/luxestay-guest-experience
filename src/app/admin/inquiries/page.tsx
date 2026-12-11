import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import AdminInquiriesClient, {
  type GuestInquiryRow,
} from "@/components/admin/AdminInquiriesClient";
import type { SuiteReviewRecord } from "@/lib/types/reviews";
import type {
  WaitlistEntryRecord,
  WaitlistStatus,
} from "@/lib/types/operations";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import {
  buildBookingThreads,
  DEFAULT_MESSAGE_TEMPLATES,
  type BookingMessageRecord,
  type MessageTemplateRecord,
  type ThreadBookingContext,
} from "@/lib/services/messagingUtils";

export const dynamic = "force-dynamic";

export default async function AdminInquiriesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/inquiries");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  const admin = createAdminClient();
  const [
    inquiriesRes,
    reviewsRes,
    waitlistRes,
    roomsRes,
    messagesRes,
    templatesRes,
    bookingsRes,
    settings,
  ] = await Promise.all([
    admin
      .from("guest_inquiries")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300),
    admin
      .from("suite_reviews")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300),
    admin
      .from("availability_waitlist")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300),
    admin.from("rooms").select("id, name"),
    admin
      .from("booking_messages")
      .select("*")
      .order("created_at", { ascending: true })
      .limit(500),
    admin.from("message_templates").select("*").eq("is_active", true),
    admin
      .from("bookings")
      .select(
        "id, room_id, confirmation_code, guest_name, guest_email, check_in, check_out, status"
      )
      .order("created_at", { ascending: false })
      .limit(400),
    getPublicHotelSettings(),
  ]);

  const roomNameMap = new Map<string, string>(
    ((roomsRes.data ?? []) as Array<Record<string, unknown>>).map((r) => [
      String(r.id),
      String(r.name ?? "Suite"),
    ])
  );

  const inquiries: GuestInquiryRow[] = inquiriesRes.error
    ? []
    : ((inquiriesRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        name: String(r.name ?? ""),
        email: String(r.email ?? ""),
        phone: String(r.phone ?? ""),
        inquiry_type: String(r.inquiry_type ?? "general"),
        preferred_dates: String(r.preferred_dates ?? ""),
        guest_count:
          r.guest_count === null || r.guest_count === undefined
            ? null
            : Number(r.guest_count),
        message: String(r.message ?? ""),
        status: (r.status === "replied" || r.status === "archived"
          ? r.status
          : "new") as "new" | "replied" | "archived",
        admin_notes: String(r.admin_notes ?? ""),
        created_at: String(r.created_at ?? ""),
      }));

  const reviews: SuiteReviewRecord[] = reviewsRes.error
    ? []
    : ((reviewsRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        room_id: String(r.room_id),
        room_name: roomNameMap.get(String(r.room_id)) || "Boutique Suite",
        booking_id: r.booking_id ? String(r.booking_id) : null,
        guest_name: String(r.guest_name ?? "Guest"),
        guest_location: String(r.guest_location ?? ""),
        rating: Math.min(5, Math.max(1, Number(r.rating ?? 5) || 5)),
        title: String(r.title ?? ""),
        comment: String(r.comment ?? ""),
        stay_date: String(r.stay_date ?? ""),
        is_verified: Boolean(r.is_verified ?? false),
        is_published: Boolean(r.is_published ?? true),
        owner_reply: String(r.owner_reply ?? ""),
        owner_replied_at: r.owner_replied_at
          ? String(r.owner_replied_at)
          : null,
        created_at: String(r.created_at ?? ""),
      }));

  const waitlist: WaitlistEntryRecord[] = waitlistRes.error
    ? []
    : ((waitlistRes.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id),
        room_id: String(r.room_id),
        room_name: roomNameMap.get(String(r.room_id)) || "Boutique Suite",
        guest_name: String(r.guest_name ?? "Guest"),
        guest_email: String(r.guest_email ?? ""),
        check_in: String(r.check_in ?? "").slice(0, 10),
        check_out: String(r.check_out ?? "").slice(0, 10),
        status: (r.status === "notified" ||
        r.status === "expired" ||
        r.status === "unsubscribed"
          ? r.status
          : "active") as WaitlistStatus,
        notified_at: r.notified_at ? String(r.notified_at) : null,
        created_at: String(r.created_at ?? ""),
      }));

  const flatMessages: BookingMessageRecord[] = messagesRes.error
    ? []
    : ((messagesRes.data ?? []) as Array<Record<string, unknown>>).map((m) => ({
        id: String(m.id),
        booking_id: String(m.booking_id),
        sender_role: (m.sender_role === "staff" || m.sender_role === "system"
          ? m.sender_role
          : "guest") as BookingMessageRecord["sender_role"],
        sender_name: String(m.sender_name ?? ""),
        body: String(m.body ?? ""),
        template_slug: m.template_slug ? String(m.template_slug) : null,
        read_at: m.read_at ? String(m.read_at) : null,
        created_at: String(m.created_at ?? ""),
      }));

  const threadBookings: ThreadBookingContext[] = (
    (bookingsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((b) => ({
    id: String(b.id),
    confirmation_code: String(b.confirmation_code || String(b.id).slice(0, 8)),
    guest_name: String(b.guest_name ?? "Guest"),
    guest_email: String(b.guest_email ?? ""),
    room_name: roomNameMap.get(String(b.room_id)) || "Heritage Suite",
    check_in: String(b.check_in ?? "").slice(0, 10),
    check_out: String(b.check_out ?? "").slice(0, 10),
    status: String(b.status ?? "confirmed"),
  }));

  const messageThreads = buildBookingThreads(flatMessages, threadBookings);
  const messageTemplates: MessageTemplateRecord[] =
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
      : DEFAULT_MESSAGE_TEMPLATES;

  return (
    <AdminInquiriesClient
      initialInquiries={inquiries}
      initialReviews={reviews}
      initialWaitlist={waitlist}
      initialMessageThreads={messageThreads}
      messageTemplates={messageTemplates}
      hotelName={settings.hotel_name}
      checkinHour={settings.checkin_hour}
      checkoutHour={settings.checkout_hour}
    />
  );
}
