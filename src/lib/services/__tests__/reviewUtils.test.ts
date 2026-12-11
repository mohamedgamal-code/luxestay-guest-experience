import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isVerifiedStayReview } from "../reviewUtils.ts";

describe("reviewUtils", () => {
  it("marks only checked-out stays as verified", () => {
    assert.equal(isVerifiedStayReview("checked_out"), true);
    assert.equal(isVerifiedStayReview("checked_in"), false);
    assert.equal(isVerifiedStayReview("confirmed"), false);
    assert.equal(isVerifiedStayReview("cancelled"), false);
    assert.equal(isVerifiedStayReview(""), false);
    assert.equal(isVerifiedStayReview(null), false);
    assert.equal(isVerifiedStayReview(undefined), false);
  });
});
