import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  allocateGroupPaymentCents,
  generateGroupCode,
  validateGroupRoomIds,
} from "../groupBookingUtils.ts";

describe("groupBookingUtils", () => {
  it("generates unambiguous GRP-PS-XXXXXX group codes", () => {
    const code = generateGroupCode();
    assert.match(code, /^GRP-PS-[A-Z2-9]{6}$/);
    assert.ok(!/[IO01]/.test(code.slice(7)));
  });

  it("allocates group payment cents with zero penny drift across uneven suites", () => {
    // Exact match
    const exact = allocateGroupPaymentCents(
      [
        { id: "s1", dueCents: 35000 },
        { id: "s2", dueCents: 45000 },
      ],
      80000
    );
    assert.deepEqual(exact, [
      { id: "s1", allocatedCents: 35000 },
      { id: "s2", allocatedCents: 45000 },
    ]);

    // 3 equal suites splitting 10001 cents -> 3334, 3334, 3333
    const uneven = allocateGroupPaymentCents(
      [
        { id: "a", dueCents: 10000 },
        { id: "b", dueCents: 10000 },
        { id: "c", dueCents: 10000 },
      ],
      10001
    );
    assert.equal(
      uneven.reduce((sum, x) => sum + x.allocatedCents, 0),
      10001
    );
    assert.deepEqual(
      uneven.map((x) => x.allocatedCents),
      [3334, 3334, 3333]
    );

    // 4 weighted suites with partial payment
    const weighted = allocateGroupPaymentCents(
      [
        { id: "r1", dueCents: 21500 },
        { id: "r2", dueCents: 34900 },
        { id: "r3", dueCents: 49900 },
        { id: "r4", dueCents: 18700 },
      ],
      50000
    );
    assert.equal(
      weighted.reduce((sum, x) => sum + x.allocatedCents, 0),
      50000
    );
    assert.ok(weighted[2].allocatedCents > weighted[3].allocatedCents);
  });

  it("validates and deduplicates group room IDs within 2..4 bounds", () => {
    const dup = validateGroupRoomIds(["r1", "r1"]);
    assert.equal(dup.ok, false);

    const tooMany = validateGroupRoomIds(["r1", "r2", "r3", "r4", "r5"]);
    assert.equal(tooMany.ok, false);

    const valid = validateGroupRoomIds(["r1", "r2", "r2", "r3"]);
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.deepEqual(valid.roomIds, ["r1", "r2", "r3"]);
    }
  });
});
