import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildBookingThreads,
  buildConciergeMessageEmail,
  DEFAULT_MESSAGE_TEMPLATES,
  determineScheduledTriggerForBooking,
  renderMessageTemplate,
} from "../messagingUtils.ts";

describe("messagingUtils", () => {
  it("renders message template placeholders cleanly", () => {
    const tpl = DEFAULT_MESSAGE_TEMPLATES[0];
    const rendered = renderMessageTemplate(tpl.body_template, {
      guestName: "Evelyn Chen",
      roomName: "The Silk Loft",
      checkIn: "2026-12-10",
      checkOut: "2026-12-13",
      confirmationCode: "PS-AB1234",
      hotelName: "Keefer Suites",
      checkinHour: 15,
      checkoutHour: 11,
    });
    assert.ok(rendered.includes("Evelyn Chen"));
    assert.ok(rendered.includes("The Silk Loft"));
    assert.ok(rendered.includes("2026-12-10"));
    assert.ok(rendered.includes("3:00 PM"));
    assert.ok(!rendered.includes("{{"));
  });

  it("selects scheduled lifecycle triggers accurately by stay window", () => {
    assert.equal(
      determineScheduledTriggerForBooking({
        status: "confirmed",
        checkIn: "2026-12-11",
        checkOut: "2026-12-14",
        todayStr: "2026-12-10",
      }),
      "before_checkin_24h"
    );

    assert.equal(
      determineScheduledTriggerForBooking({
        status: "checked_in",
        checkIn: "2026-12-09",
        checkOut: "2026-12-12",
        todayStr: "2026-12-10",
      }),
      "mid_stay"
    );

    assert.equal(
      determineScheduledTriggerForBooking({
        status: "checked_in",
        checkIn: "2026-12-08",
        checkOut: "2026-12-10",
        todayStr: "2026-12-10",
      }),
      "morning_checkout"
    );

    assert.equal(
      determineScheduledTriggerForBooking({
        status: "cancelled",
        checkIn: "2026-12-11",
        checkOut: "2026-12-14",
        todayStr: "2026-12-10",
      }),
      null
    );
  });

  it("groups threads with unread counts prioritized first and escapes HTML in email", () => {
    const threads = buildBookingThreads(
      [
        {
          id: "m1",
          booking_id: "b1",
          sender_role: "staff",
          sender_name: "Concierge",
          body: "Welcome!",
          template_slug: null,
          read_at: "2026-12-07T10:00:00Z",
          created_at: "2026-12-07T10:00:00Z",
        },
        {
          id: "m2",
          booking_id: "b2",
          sender_role: "guest",
          sender_name: "Liam",
          body: "Can we check in at 1pm?",
          template_slug: null,
          read_at: null,
          created_at: "2026-12-07T09:00:00Z",
        },
      ],
      [
        {
          id: "b1",
          confirmation_code: "PS-111111",
          guest_name: "Ava",
          guest_email: "ava@example.com",
          room_name: "Jade Suite",
          check_in: "2026-12-10",
          check_out: "2026-12-12",
          status: "confirmed",
        },
        {
          id: "b2",
          confirmation_code: "PS-222222",
          guest_name: "Liam",
          guest_email: "liam@example.com",
          room_name: "Silk Loft",
          check_in: "2026-12-11",
          check_out: "2026-12-13",
          status: "confirmed",
        },
      ]
    );

    assert.equal(threads.length, 2);
    assert.equal(threads[0].booking.id, "b2");
    assert.equal(threads[0].unreadGuestCount, 1);

    const email = buildConciergeMessageEmail({
      hotelName: "Keefer Suites",
      hotelAddress: "142 East Pender St",
      hotelPhone: "604-555-0142",
      hotelEmail: "concierge@example.com",
      guestName: "<script>alert(1)</script>",
      roomName: "Silk Loft",
      confirmationCode: "PS-222222",
      senderName: "Concierge",
      messageBody: "Early check-in is <b>ready</b>",
      manageBookingUrl: "https://example.com/manage-booking?code=PS-222222",
    });
    assert.ok(!email.html.includes("<script>"));
    assert.ok(email.html.includes("&lt;b&gt;ready&lt;/b&gt;"));
  });
});
