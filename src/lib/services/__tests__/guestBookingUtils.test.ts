import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  bookingMatchesGuestLookup,
  fallbackConfirmationCode,
  generateConfirmationCode,
  GuestDetailsSchema,
  validateSuiteOccupancy,
} from "../guestBookingUtils.ts";

describe("guestBookingUtils", () => {
  it("generates unambiguous PS-XXXXXX confirmation codes", () => {
    const code = generateConfirmationCode();
    assert.match(code, /^PS-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
  });

  it("matches guest lookup case-insensitively by confirmation code, suffix, or legacy 8-char UUID ref", () => {
    const bookingId = "a1b2c3d4-1111-4222-8333-444455556666";
    const confirmationCode = "PS-7K4M92";

    assert.equal(
      bookingMatchesGuestLookup({
        bookingId,
        confirmationCode,
        bookingEmail: "Guest@Example.CA",
        inputCode: " ps-7k4m92 ",
        inputEmail: "guest@example.ca",
      }),
      true
    );

    // Without PS- prefix
    assert.equal(
      bookingMatchesGuestLookup({
        bookingId,
        confirmationCode,
        bookingEmail: "guest@example.ca",
        inputCode: "7k4m92",
        inputEmail: "GUEST@example.ca",
      }),
      true
    );

    // Legacy 8-char UUID ref works ONLY when confirmation_code is absent
    assert.equal(
      bookingMatchesGuestLookup({
        bookingId,
        confirmationCode: null,
        bookingEmail: "guest@example.ca",
        inputCode: "A1B2C3D4",
        inputEmail: "guest@example.ca",
      }),
      true
    );

    // 8-char UUID prefix must be rejected when a PS-XXXXXX confirmation code exists
    assert.equal(
      bookingMatchesGuestLookup({
        bookingId,
        confirmationCode,
        bookingEmail: "guest@example.ca",
        inputCode: "A1B2C3D4",
        inputEmail: "guest@example.ca",
      }),
      false
    );

    // Wrong email must fail
    assert.equal(
      bookingMatchesGuestLookup({
        bookingId,
        confirmationCode,
        bookingEmail: "guest@example.ca",
        inputCode: "PS-7K4M92",
        inputEmail: "other@example.ca",
      }),
      false
    );

    assert.equal(fallbackConfirmationCode(bookingId), "PS-A1B2C3");
  });

  it("validates guest details and suite occupancy boundaries", () => {
    const valid = GuestDetailsSchema.safeParse({
      guestName: "Claire Tremblay",
      guestEmail: "claire@example.ca",
      guestPhone: "+1 604 555 0188",
      adults: 2,
      children: 1,
      estimatedArrivalTime: "16:00 – 18:00",
      specialRequests: "Feather-free pillows please",
    });
    assert.equal(valid.success, true);

    const badEmail = GuestDetailsSchema.safeParse({
      guestName: "Claire",
      guestEmail: "not-an-email",
      guestPhone: "6045550188",
    });
    assert.equal(badEmail.success, false);

    assert.equal(
      validateSuiteOccupancy({
        adults: 2,
        children: 1,
        maxAdults: 2,
        maxChildren: 1,
        capacity: 3,
      }).ok,
      true
    );
    assert.equal(
      validateSuiteOccupancy({
        adults: 3,
        children: 0,
        maxAdults: 2,
        maxChildren: 0,
        capacity: 2,
      }).ok,
      false
    );
  });
});
