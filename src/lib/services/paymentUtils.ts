import { normalizeGuestEmail } from "./guestBookingUtils.ts";

/**
 * Pure decision logic for the money paths (charge idempotency, Square
 * webhook ledger transitions, refund allocation, cancel recovery).
 * Extracted from the route/service layer so the exact decisions behind
 * audit findings A4, B1, B2, and B5 are unit-testable without Supabase,
 * Square, or the Next.js runtime. Callers own all I/O; these functions
 * only decide.
 */

// ---------------------------------------------------------------------------
// Charge-route idempotency (audit A4 + B5)
// ---------------------------------------------------------------------------

export interface ExistingChargePayment {
  booking_id: string | number;
  status: string;
  receipt_url?: string | null;
}

export interface ExistingChargeBooking {
  user_id?: string | number | null;
  guest_email?: string | null;
  confirmation_code?: string | null;
}

export type ChargeIdempotencyDecision =
  | { kind: "proceed" }
  | { kind: "reject-foreign" }
  | { kind: "reject-pending" }
  | {
      kind: "replay-completed";
      bookingId: string;
      confirmationCode: string | null;
      emailForToken: string;
      receiptUrl: string | null;
    };

/**
 * Decides what a charge request with a previously-seen idempotency key
 * should do. A replay is only honoured for the booking's owner (signed-in
 * user id or matching guest email) — never hand another session's booking
 * id, confirmation code, or guest token to the requester.
 */
export function resolveChargeIdempotency(params: {
  existingPayment: ExistingChargePayment | null | undefined;
  existingBooking: ExistingChargeBooking | null | undefined;
  requesterUserId: string | null | undefined;
  requesterEmail: string;
}): ChargeIdempotencyDecision {
  const { existingPayment, existingBooking } = params;
  if (!existingPayment) {
    return { kind: "proceed" };
  }

  const ownerMatchesUser = Boolean(
    params.requesterUserId &&
      existingBooking?.user_id &&
      String(existingBooking.user_id) === params.requesterUserId
  );
  const ownerMatchesEmail = Boolean(
    existingBooking?.guest_email &&
      normalizeGuestEmail(String(existingBooking.guest_email)) ===
        params.requesterEmail
  );

  if (!existingBooking || (!ownerMatchesUser && !ownerMatchesEmail)) {
    return { kind: "reject-foreign" };
  }

  if (existingPayment.status === "completed") {
    return {
      kind: "replay-completed",
      bookingId: String(existingPayment.booking_id),
      confirmationCode: existingBooking.confirmation_code || null,
      emailForToken: existingBooking.guest_email || params.requesterEmail,
      receiptUrl: existingPayment.receipt_url ?? null,
    };
  }

  if (existingPayment.status === "pending") {
    return { kind: "reject-pending" };
  }

  // Failed/canceled prior attempts fall through to a fresh charge.
  return { kind: "proceed" };
}

// ---------------------------------------------------------------------------
// Square webhook ledger transitions (audit B1 monotonic guard)
// ---------------------------------------------------------------------------

/**
 * Next booking_payments.status for a Square payment.updated event, or
 * undefined for "leave the ledger row's status unchanged". Never
 * downgrades a completed/refunded payment.
 */
export function resolveLedgerPaymentStatus(params: {
  squareStatus: string;
  currentStatus: string;
  refundedCents: number;
  amountCents: number;
}): string | undefined {
  const { squareStatus, currentStatus, refundedCents, amountCents } = params;

  if (squareStatus === "COMPLETED") {
    if (currentStatus === "refunded") {
      return undefined;
    }
    if (refundedCents > 0) {
      return refundedCents >= amountCents ? "refunded" : "partially_refunded";
    }
    return "completed";
  }

  if (squareStatus === "FAILED" || squareStatus === "CANCELED") {
    if (currentStatus === "pending") {
      return squareStatus === "CANCELED" ? "canceled" : "failed";
    }
    return undefined;
  }

  return undefined;
}

/** Maps a Square refund status onto the booking_refunds.status vocabulary. */
export function mapSquareRefundStatus(
  squareStatus: string | null | undefined
): "completed" | "failed" | "rejected" | "pending" {
  return squareStatus === "COMPLETED"
    ? "completed"
    : squareStatus === "FAILED"
      ? "failed"
      : squareStatus === "REJECTED"
        ? "rejected"
        : "pending";
}

/**
 * booking_payments.status after refunds totalling `refundedCents` against
 * a payment of `amountCents` (null when the parent payment is unknown).
 */
export function resolveRefundPaymentStatus(
  refundedCents: number,
  amountCents: number | null | undefined
): "refunded" | "partially_refunded" {
  return amountCents != null && refundedCents >= amountCents
    ? "refunded"
    : "partially_refunded";
}

// ---------------------------------------------------------------------------
// Refund allocation + cancel recovery (audit B2)
// ---------------------------------------------------------------------------

/**
 * How much of one payment can still be refunded, counting both refunds
 * Square already reports and in-flight pending refund rows, so concurrent
 * refund calls cannot over-refund.
 */
export function computePaymentRefundable(params: {
  amountCents: number;
  refundedCents: number;
  reservedCents: number;
}): { alreadyReservedCents: number; refundableCents: number } {
  const alreadyReservedCents = Math.max(
    params.refundedCents,
    params.reservedCents
  );
  return {
    alreadyReservedCents,
    refundableCents: Math.max(0, params.amountCents - alreadyReservedCents),
  };
}

/**
 * What to do with a booking locked in `cancelling` when the cancel flow
 * throws: roll back to confirmed only if nothing was refunded; a partial
 * refund stays in `cancelling` for admin recovery instead of silently
 * re-confirming a half-refunded stay.
 */
export function resolveCancelFailureRecovery(
  refundedCents: number
): "rollback-to-confirmed" | "needs-admin-recovery" {
  return refundedCents === 0
    ? "rollback-to-confirmed"
    : "needs-admin-recovery";
}
