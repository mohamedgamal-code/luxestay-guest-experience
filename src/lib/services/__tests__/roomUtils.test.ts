import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatBathrooms,
  formatBedSummary,
  normalizeRoomRecord,
  slugifyRoomName,
  sqftToSqm,
  validateSuiteStayEligibility,
} from "../roomUtils.ts";

describe("roomUtils", () => {
  it("generates clean slugs, converts sqft to sqm, and formats beds/bathrooms", () => {
    assert.equal(slugifyRoomName("The Laurentian Penthouse!"), "the-laurentian-penthouse");
    assert.equal(slugifyRoomName("Café & Harbour Suite"), "cafe-harbour-suite");
    assert.equal(sqftToSqm(500), 46);
    assert.equal(sqftToSqm(1250), 116);

    assert.equal(
      formatBedSummary([
        { type: "king", count: 1 },
        { type: "sofa_bed", count: 1 },
      ]),
      "1 King Bed · 1 Sofa Bed"
    );
    assert.equal(
      formatBedSummary([{ type: "queen", count: 2 }]),
      "2 Queen Beds"
    );
    assert.equal(formatBathrooms(1), "1 Bath");
    assert.equal(formatBathrooms(1.5), "1.5 Baths");
    assert.equal(formatBathrooms(2), "2 Baths");
  });

  it("normalizes legacy pre-migration rows and sorts gallery images with cover first", () => {
    const legacy = normalizeRoomRecord({
      id: "11111111-1111-4111-8111-111111111101",
      name: "Harbour View King Suite",
      price_per_night: 320,
      image_url: "https://example.com/cover.jpg",
    });

    assert.equal(legacy.slug, "harbour-view-king-suite");
    assert.equal(legacy.status, "active");
    assert.equal(legacy.images.length, 1);
    assert.equal(legacy.images[0].is_cover, true);
    assert.equal(legacy.images[0].url, "https://example.com/cover.jpg");

    const rich = normalizeRoomRecord(
      {
        id: "11111111-1111-4111-8111-111111111102",
        name: "Penthouse",
        price_per_night: 540,
        image_url: "https://example.com/old.jpg",
      },
      [
        {
          id: "img-2",
          room_id: "11111111-1111-4111-8111-111111111102",
          url: "https://example.com/bath.jpg",
          category: "bathroom",
          is_cover: false,
          sort_order: 2,
        },
        {
          id: "img-1",
          room_id: "11111111-1111-4111-8111-111111111102",
          url: "https://example.com/main.jpg",
          category: "bedroom",
          is_cover: true,
          sort_order: 5,
        },
      ]
    );

    assert.equal(rich.images[0].id, "img-1");
    assert.equal(rich.image_url, "https://example.com/main.jpg");
  });

  it("enforces suite status and per-suite min/max night policies", () => {
    assert.equal(
      validateSuiteStayEligibility({
        status: "draft",
        minNights: 1,
        maxNights: 30,
        nights: 2,
      }).ok,
      false
    );
    assert.equal(
      validateSuiteStayEligibility({
        status: "out_of_service",
        minNights: 1,
        maxNights: 30,
        nights: 2,
      }).ok,
      false
    );
    assert.equal(
      validateSuiteStayEligibility({
        status: "active",
        minNights: 2,
        maxNights: 14,
        nights: 1,
      }).ok,
      false
    );
    assert.equal(
      validateSuiteStayEligibility({
        status: "active",
        minNights: 2,
        maxNights: 14,
        nights: 15,
      }).ok,
      false
    );
    assert.equal(
      validateSuiteStayEligibility({
        status: "active",
        minNights: 2,
        maxNights: 14,
        nights: 3,
      }).ok,
      true
    );
  });
});
