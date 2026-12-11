import type { Square } from "square";
import { createAdminClient } from "@/utils/supabase/admin";
import { getActiveSquareContext } from "@/lib/square";
import { deterministicUuid } from "@/lib/security";
import {
  computePaymentRefundable,
  mapSquareRefundStatus,
  resolveRefundPaymentStatus,
} from "@/lib/services/paymentUtils";

/**
 * Issues idempotent Square refund(s) across one or more completed payments
 * belonging to a booking up to `targetRefundCents`.
 *
 * Server-only helper (NOT a Next.js Server Action) — callers must enforce
 * authorization before invoking.
 */
export async function issueSquareRefundsForAmount(params: {
  bookingId: string;
  targetRefundCents: number;
  reason: string;
  initiatedBy: string | null;
  isAdminOverride: boolean;
  idempotencyScope: string;
}) {
  const admin = createAdminClient();
  const { client: squareClient } = await getActiveSquareContext();

  const [{ data: payments }, { data: existingRefunds }] = await Promise.all([
    admin
      .from("booking_payments")
      .select("*")
      .eq("booking_id", params.bookingId)
      .in("status", ["completed", "partially_refunded"])
      .not("square_payment_id", "is", null)
      .order("created_at", { ascending: false }),
    admin
      .from("booking_refunds")
      .select("booking_payment_id, amount_cents, status")
      .eq("booking_id", params.bookingId)
      .in("status", ["pending", "completed"]),
  ]);

  // Sum both completed and in-flight pending refunds per payment to prevent over-refunding
  const reservedByPayment = new Map<string, number>();
  for (const r of existingRefunds ?? []) {
    const pid = String(r.booking_payment_id);
    reservedByPayment.set(
      pid,
      (reservedByPayment.get(pid) ?? 0) + Number(r.amount_cents || 0)
    );
  }

  let remainingToRefund = params.targetRefundCents;
  let totalRefundedThisCall = 0;
  const refundIds: string[] = [];

  for (const pay of payments ?? []) {
    if (remainingToRefund <= 0) break;

    const {
      alreadyReservedCents: alreadyReserved,
      refundableCents: refundableOnPayment,
    } = computePaymentRefundable({
      amountCents: Number(pay.amount_cents || 0),
      refundedCents: Number(pay.refunded_cents || 0),
      reservedCents: reservedByPayment.get(String(pay.id)) ?? 0,
    });
    if (refundableOnPayment <= 0 || !pay.square_payment_id) continue;

    const chunkCents = Math.min(remainingToRefund, refundableOnPayment);
    const idempotencyKey = deterministicUuid(
      `${params.idempotencyScope}:${params.bookingId}:${pay.id}:${alreadyReserved}:${chunkCents}`
    );
    const currency = (pay.currency || "CAD").toUpperCase() as Square.Currency;

    // Reserve refund row in DB first (UNIQUE idempotency_key guarantees single execution across retries)
    const { data: reservedRow, error: reserveErr } = await admin
      .from("booking_refunds")
      .insert({
        booking_id: params.bookingId,
        booking_payment_id: pay.id,
        idempotency_key: idempotencyKey,
        currency,
        amount_cents: chunkCents,
        status: "pending",
        reason: params.reason,
        initiated_by: params.initiatedBy,
        is_admin_override: params.isAdminOverride,
      })
      .select("id")
      .single();

    if (reserveErr || !reservedRow) {
      if (reserveErr?.code === "23505") {
        // Already submitted concurrently with the same deterministic key
        continue;
      }
      throw new Error(
        reserveErr?.message || "Failed to reserve refund ledger row."
      );
    }

    try {
      const refundRes = await squareClient.refunds.refundPayment({
        idempotencyKey,
        paymentId: pay.square_payment_id,
        amountMoney: {
          amount: BigInt(chunkCents),
          currency,
        },
        reason: params.reason.slice(0, 192),
      });

      const sqRefund = refundRes.refund;
      const mappedStatus = mapSquareRefundStatus(sqRefund?.status);

      await admin
        .from("booking_refunds")
        .update({
          square_refund_id: sqRefund?.id ?? null,
          status: mappedStatus,
          updated_at: new Date().toISOString(),
        })
        .eq("id", reservedRow.id);

      if (mappedStatus === "completed") {
        const newRefundedCents = alreadyReserved + chunkCents;
        await admin
          .from("booking_payments")
          .update({
            refunded_cents: newRefundedCents,
            status: resolveRefundPaymentStatus(
              newRefundedCents,
              Number(pay.amount_cents || 0)
            ),
            updated_at: new Date().toISOString(),
          })
          .eq("id", pay.id);
      }

      if (sqRefund?.id) refundIds.push(sqRefund.id);
      totalRefundedThisCall += chunkCents;
      remainingToRefund -= chunkCents;
    } catch (sqErr) {
      // Mark reserved row failed so retries aren't permanently blocked
      await admin
        .from("booking_refunds")
        .update({
          status: "failed",
          updated_at: new Date().toISOString(),
        })
        .eq("id", reservedRow.id);
      throw sqErr;
    }
  }

  return { totalRefundedThisCall, refundIds };
}
