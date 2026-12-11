import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computePaymentRefundable,
  mapSquareRefundStatus,
  resolveCancelFailureRecovery,
  resolveChargeIdempotency,
  resolveLedgerPaymentStatus,
  resolveRefundPaymentStatus,
} from "../paymentUtils.ts";

describe("resolveChargeIdempotency (audit A4/B5)", () => {
  const completedPayment = {
    booking_id: "booking-1",
    status: "completed",
    receipt_url: "https://square.example/receipt",
  };
  const booking = {
    user_id: "user-1",
    guest_email: "Guest@Example.ca",
    confirmation_code: "PS-ABC234",
  };

  it("proceeds when the idempotency key is new", () => {
    assert.deepEqual(
      resolveChargeIdempotency({
        existingPayment: null,
        existingBooking: null,
        requesterUserId: null,
        requesterEmail: "guest@example.ca",
      }),
      { kind: "proceed" }
    );
  });

  it("replays a completed charge for the signed-in owner", () => {
    assert.deepEqual(
      resolveChargeIdempotency({
        existingPayment: completedPayment,
        existingBooking: booking,
        requesterUserId: "user-1",
        requesterEmail: "someone-else@example.ca",
      }),
      {
        kind: "replay-completed",
        bookingId: "booking-1",
        confirmationCode: "PS-ABC234",
        emailForToken: "Guest@Example.ca",
        receiptUrl: "https://square.example/receipt",
      }
    );
  });

  it("replays a completed charge for the guest email owner, case-insensitively", () => {
    const decision = resolveChargeIdempotency({
      existingPayment: completedPayment,
      existingBooking: booking,
      requesterUserId: null,
      requesterEmail: "guest@example.ca",
    });
    assert.equal(decision.kind, "replay-completed");
  });

  it("never replays another session's booking (A4)", () => {
    assert.deepEqual(
      resolveChargeIdempotency({
        existingPayment: completedPayment,
        existingBooking: booking,
        requesterUserId: "user-2",
        requesterEmail: "attacker@example.ca",
      }),
      { kind: "reject-foreign" }
    );
  });

  it("rejects when the payment's booking row is missing", () => {
    assert.deepEqual(
      resolveChargeIdempotency({
        existingPayment: completedPayment,
        existingBooking: null,
        requesterUserId: "user-1",
        requesterEmail: "guest@example.ca",
      }),
      { kind: "reject-foreign" }
    );
  });

  it("rejects a still-pending charge instead of creating a duplicate hold (B5)", () => {
    assert.deepEqual(
      resolveChargeIdempotency({
        existingPayment: { booking_id: "booking-1", status: "pending" },
        existingBooking: booking,
        requesterUserId: "user-1",
        requesterEmail: "guest@example.ca",
      }),
      { kind: "reject-pending" }
    );
  });

  it("lets a failed prior attempt fall through to a fresh charge", () => {
    for (const status of ["failed", "canceled"]) {
      assert.deepEqual(
        resolveChargeIdempotency({
          existingPayment: { booking_id: "booking-1", status },
          existingBooking: booking,
          requesterUserId: "user-1",
          requesterEmail: "guest@example.ca",
        }),
        { kind: "proceed" }
      );
    }
  });
});

describe("resolveLedgerPaymentStatus (webhook monotonic guard)", () => {
  it("completes a pending payment with no refunds", () => {
    assert.equal(
      resolveLedgerPaymentStatus({
        squareStatus: "COMPLETED",
        currentStatus: "pending",
        refundedCents: 0,
        amountCents: 50_000,
      }),
      "completed"
    );
  });

  it("marks partial and full refunds on completion", () => {
    assert.equal(
      resolveLedgerPaymentStatus({
        squareStatus: "COMPLETED",
        currentStatus: "completed",
        refundedCents: 10_000,
        amountCents: 50_000,
      }),
      "partially_refunded"
    );
    assert.equal(
      resolveLedgerPaymentStatus({
        squareStatus: "COMPLETED",
        currentStatus: "completed",
        refundedCents: 50_000,
        amountCents: 50_000,
      }),
      "refunded"
    );
  });

  it("never overwrites a refunded ledger row", () => {
    assert.equal(
      resolveLedgerPaymentStatus({
        squareStatus: "COMPLETED",
        currentStatus: "refunded",
        refundedCents: 0,
        amountCents: 50_000,
      }),
      undefined
    );
  });

  it("fails/cancels only from pending, never downgrades completed", () => {
    assert.equal(
      resolveLedgerPaymentStatus({
        squareStatus: "FAILED",
        currentStatus: "pending",
        refundedCents: 0,
        amountCents: 50_000,
      }),
      "failed"
    );
    assert.equal(
      resolveLedgerPaymentStatus({
        squareStatus: "CANCELED",
        currentStatus: "pending",
        refundedCents: 0,
        amountCents: 50_000,
      }),
      "canceled"
    );
    for (const currentStatus of ["completed", "partially_refunded", "refunded"]) {
      assert.equal(
        resolveLedgerPaymentStatus({
          squareStatus: "FAILED",
          currentStatus,
          refundedCents: 0,
          amountCents: 50_000,
        }),
        undefined
      );
    }
  });

  it("ignores intermediate Square statuses", () => {
    for (const squareStatus of ["APPROVED", "PENDING", ""]) {
      assert.equal(
        resolveLedgerPaymentStatus({
          squareStatus,
          currentStatus: "pending",
          refundedCents: 0,
          amountCents: 50_000,
        }),
        undefined
      );
    }
  });
});

describe("mapSquareRefundStatus / resolveRefundPaymentStatus", () => {
  it("maps Square refund statuses", () => {
    assert.equal(mapSquareRefundStatus("COMPLETED"), "completed");
    assert.equal(mapSquareRefundStatus("FAILED"), "failed");
    assert.equal(mapSquareRefundStatus("REJECTED"), "rejected");
    assert.equal(mapSquareRefundStatus("PENDING"), "pending");
    assert.equal(mapSquareRefundStatus(undefined), "pending");
  });

  it("resolves refunded vs partially_refunded by total", () => {
    assert.equal(resolveRefundPaymentStatus(50_000, 50_000), "refunded");
    assert.equal(resolveRefundPaymentStatus(60_000, 50_000), "refunded");
    assert.equal(
      resolveRefundPaymentStatus(10_000, 50_000),
      "partially_refunded"
    );
    assert.equal(resolveRefundPaymentStatus(10_000, null), "partially_refunded");
  });
});

describe("computePaymentRefundable", () => {
  it("counts the larger of reported and reserved refunds", () => {
    assert.deepEqual(
      computePaymentRefundable({
        amountCents: 50_000,
        refundedCents: 10_000,
        reservedCents: 25_000,
      }),
      { alreadyReservedCents: 25_000, refundableCents: 25_000 }
    );
    assert.deepEqual(
      computePaymentRefundable({
        amountCents: 50_000,
        refundedCents: 40_000,
        reservedCents: 25_000,
      }),
      { alreadyReservedCents: 40_000, refundableCents: 10_000 }
    );
  });

  it("never goes negative when over-reserved", () => {
    assert.deepEqual(
      computePaymentRefundable({
        amountCents: 50_000,
        refundedCents: 50_000,
        reservedCents: 60_000,
      }),
      { alreadyReservedCents: 60_000, refundableCents: 0 }
    );
  });
});

describe("resolveCancelFailureRecovery (audit B2)", () => {
  it("rolls back to confirmed only when nothing was refunded", () => {
    assert.equal(resolveCancelFailureRecovery(0), "rollback-to-confirmed");
    assert.equal(resolveCancelFailureRecovery(1), "needs-admin-recovery");
    assert.equal(
      resolveCancelFailureRecovery(25_000),
      "needs-admin-recovery"
    );
  });
});
