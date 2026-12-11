import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { WebhooksHelper } from "square";
import { z } from "zod";
import { createAdminClient } from "@/utils/supabase/admin";
import { getServerSquareRuntimeConfig } from "@/lib/services/settingsService";
import { recomputeBookingRollup } from "@/lib/services/bookingLedger";
import {
  mapSquareRefundStatus,
  resolveLedgerPaymentStatus,
  resolveRefundPaymentStatus,
} from "@/lib/services/paymentUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SquareWebhookEventSchema = z.object({
  event_id: z.string().min(1).optional(),
  type: z.string().min(1).optional(),
  merchant_id: z.string().optional(),
  data: z
    .object({
      id: z.string().optional(),
      object: z
        .object({
          payment: z.record(z.string(), z.unknown()).optional(),
          refund: z.record(z.string(), z.unknown()).optional(),
          dispute: z.record(z.string(), z.unknown()).optional(),
        })
        .optional(),
    })
    .optional(),
});

function deriveTrustedWebhookUrl(request: NextRequest): string {
  // Never trust raw X-Forwarded-Host headers when computing HMAC signed URLs
  return `${request.nextUrl.origin}/api/webhooks/square`;
}

async function verifyAgainstConfiguredSecrets(
  rawBody: string,
  signatureHeader: string,
  request: NextRequest
): Promise<boolean> {
  const activeConfig = await getServerSquareRuntimeConfig();
  const candidates: Array<{ signatureKey: string; notificationUrl: string }> = [];

  const fallbackUrl = deriveTrustedWebhookUrl(request);

  if (activeConfig.webhookSignatureKey) {
    candidates.push({
      signatureKey: activeConfig.webhookSignatureKey,
      notificationUrl: activeConfig.webhookUrl || fallbackUrl,
    });
  }

  const altEnv =
    activeConfig.environment === "production" ? "sandbox" : "production";
  const altConfig = await getServerSquareRuntimeConfig(altEnv);
  if (altConfig.webhookSignatureKey) {
    candidates.push({
      signatureKey: altConfig.webhookSignatureKey,
      notificationUrl: altConfig.webhookUrl || fallbackUrl,
    });
  }

  for (const candidate of candidates) {
    try {
      const valid = await WebhooksHelper.verifySignature({
        requestBody: rawBody,
        signatureHeader,
        signatureKey: candidate.signatureKey,
        notificationUrl: candidate.notificationUrl,
      });
      if (valid) return true;
    } catch {
      // Continue trying remaining candidates
    }
  }

  return false;
}

export async function POST(request: NextRequest) {
  let claimedEventId: string | null = null;
  let adminClient: ReturnType<typeof createAdminClient> | null = null;

  try {
    const rawBody = await request.text();
    const signatureHeader =
      request.headers.get("x-square-hmacsha256-signature") ?? "";

    if (!signatureHeader || !rawBody) {
      return NextResponse.json(
        { error: "Missing Square webhook signature or payload." },
        { status: 403 }
      );
    }

    const isValid = await verifyAgainstConfiguredSecrets(
      rawBody,
      signatureHeader,
      request
    );

    if (!isValid) {
      return NextResponse.json(
        { error: "Invalid Square webhook signature." },
        { status: 403 }
      );
    }

    const parsedEvent = SquareWebhookEventSchema.safeParse(JSON.parse(rawBody));
    if (!parsedEvent.success) {
      return NextResponse.json(
        { error: "Malformed Square webhook payload." },
        { status: 400 }
      );
    }

    const event = parsedEvent.data;
    const eventId = event.event_id;
    const eventType = event.type ?? "unknown";

    if (!eventId) {
      return NextResponse.json({ received: true });
    }

    const admin = createAdminClient();
    adminClient = admin;

    // Idempotency guard: claim event_id as "received" before processing; mark "processed" only after success.
    const { data: insertedEvent, error: insertError } = await admin
      .from("square_webhook_events")
      .upsert(
        {
          event_id: eventId,
          event_type: eventType,
          merchant_id: event.merchant_id ?? null,
          payload: event,
          status: "received",
        },
        { onConflict: "event_id", ignoreDuplicates: true }
      )
      .select("event_id")
      .maybeSingle();

    if (insertError) {
      console.error("Webhook idempotency insert error:", insertError.message);
      return NextResponse.json(
        { error: "Temporary database error recording webhook event." },
        { status: 500 }
      );
    }

    if (!insertedEvent) {
      return NextResponse.json({ received: true, duplicate: true });
    }
    claimedEventId = eventId;

    let affectedBookingId: string | null = null;

    if (eventType === "payment.updated" || eventType === "payment.created") {
      const payment = event.data?.object?.payment;
      if (payment) {
        const sqPaymentId = String(payment.id ?? "");
        const sqOrderId = payment.order_id ? String(payment.order_id) : null;
        const sqStatus = String(payment.status ?? "");
        const amountMoney = payment.amount_money as
          | { amount?: number; currency?: string }
          | undefined;
        const refundedMoney = payment.refunded_money as
          | { amount?: number }
          | undefined;
        const cardDetails = payment.card_details as
          | { card?: { card_brand?: string; last_4?: string } }
          | undefined;

        // Locate matching booking_payments row(s) by square_payment_id or square_order_id
        let ledgerRows: Array<{ id: string; booking_id: string; status: string }> =
          [];

        if (sqPaymentId) {
          const { data } = await admin
            .from("booking_payments")
            .select("id, booking_id, status")
            .eq("square_payment_id", sqPaymentId);
          ledgerRows = (data ?? []) as Array<{
            id: string;
            booking_id: string;
            status: string;
          }>;
        }

        if (ledgerRows.length === 0 && sqOrderId) {
          const { data } = await admin
            .from("booking_payments")
            .select("id, booking_id, status")
            .eq("square_order_id", sqOrderId);
          ledgerRows = (data ?? []) as Array<{
            id: string;
            booking_id: string;
            status: string;
          }>;
        }

        const isGroupPayment = ledgerRows.length > 1;
        const ledgerRow = ledgerRows[0] ?? null;

        if (ledgerRow && isGroupPayment) {
          // Multi-suite group payment: sync non-amount metadata across sibling rows
          // without overwriting per-suite refunded_cents allocations.
          const metaUpdate: Record<string, unknown> = {
            receipt_url: payment.receipt_url
              ? String(payment.receipt_url)
              : undefined,
            card_brand: cardDetails?.card?.card_brand ?? undefined,
            card_last_4: cardDetails?.card?.last_4 ?? undefined,
            updated_at: new Date().toISOString(),
          };
          await admin
            .from("booking_payments")
            .update(metaUpdate)
            .in(
              "id",
              ledgerRows.map((r) => r.id)
            );
          affectedBookingId = ledgerRow.booking_id;
        } else if (ledgerRow) {
          affectedBookingId = ledgerRow.booking_id;

          const updateFields: Record<string, unknown> = {
            square_payment_id: sqPaymentId || undefined,
            receipt_url: payment.receipt_url
              ? String(payment.receipt_url)
              : undefined,
            card_brand: cardDetails?.card?.card_brand ?? undefined,
            card_last_4: cardDetails?.card?.last_4 ?? undefined,
            updated_at: new Date().toISOString(),
          };

          if (refundedMoney?.amount !== undefined) {
            updateFields.refunded_cents = Number(refundedMoney.amount);
          }

          // Monotonic guard: never downgrade a completed/refunded payment
          const nextLedgerStatus = resolveLedgerPaymentStatus({
            squareStatus: sqStatus,
            currentStatus: ledgerRow.status,
            refundedCents: Number(refundedMoney?.amount ?? 0),
            amountCents: Number(amountMoney?.amount ?? 0),
          });
          if (nextLedgerStatus) {
            updateFields.status = nextLedgerStatus;
          }
          if (sqStatus === "COMPLETED") {
            if (amountMoney?.amount !== undefined) {
              updateFields.amount_cents = Number(amountMoney.amount);
            }
            updateFields.paid_at = new Date().toISOString();
          }

          await admin
            .from("booking_payments")
            .update(updateFields)
            .eq("id", ledgerRow.id);

          await recomputeBookingRollup(ledgerRow.booking_id);
        }
      }
    } else if (eventType === "refund.updated" || eventType === "refund.created") {
      const refund = event.data?.object?.refund;
      if (refund) {
        const sqRefundId = String(refund.id ?? "");
        const sqPaymentId = refund.payment_id ? String(refund.payment_id) : null;
        const sqStatus = String(refund.status ?? "");
        const amountMoney = refund.amount_money as
          | { amount?: number; currency?: string }
          | undefined;

        const mappedStatus = mapSquareRefundStatus(sqStatus);

        // Update existing booking_refunds row if present
        const { data: existingRefund } = await admin
          .from("booking_refunds")
          .select("id, booking_id, booking_payment_id")
          .eq("square_refund_id", sqRefundId)
          .maybeSingle();

        if (existingRefund) {
          affectedBookingId = existingRefund.booking_id;
          await admin
            .from("booking_refunds")
            .update({
              status: mappedStatus,
              updated_at: new Date().toISOString(),
            })
            .eq("id", existingRefund.id);

          if (mappedStatus === "completed") {
            // Recompute refunded_cents for this payment row
            const { data: allPaymentRefunds } = await admin
              .from("booking_refunds")
              .select("amount_cents")
              .eq("booking_payment_id", existingRefund.booking_payment_id)
              .eq("status", "completed");

            const sumRefunded = (allPaymentRefunds ?? []).reduce(
              (s, r) => s + Number(r.amount_cents || 0),
              0
            );

            const { data: parentPay } = await admin
              .from("booking_payments")
              .select("amount_cents")
              .eq("id", existingRefund.booking_payment_id)
              .single();

            const payStatus = resolveRefundPaymentStatus(
              sumRefunded,
              parentPay ? Number(parentPay.amount_cents) : null
            );

            await admin
              .from("booking_payments")
              .update({
                refunded_cents: sumRefunded,
                status: payStatus,
                updated_at: new Date().toISOString(),
              })
              .eq("id", existingRefund.booking_payment_id);
          }

          await recomputeBookingRollup(existingRefund.booking_id);
        } else if (sqPaymentId && mappedStatus === "completed") {
          // Refund initiated directly in Square Dashboard
          const { data: ledgerRow } = await admin
            .from("booking_payments")
            .select("id, booking_id, amount_cents, currency")
            .eq("square_payment_id", sqPaymentId)
            .maybeSingle();

          if (ledgerRow && amountMoney?.amount) {
            affectedBookingId = ledgerRow.booking_id;
            await admin.from("booking_refunds").upsert(
              {
                booking_id: ledgerRow.booking_id,
                booking_payment_id: ledgerRow.id,
                square_refund_id: sqRefundId,
                idempotency_key: crypto.randomUUID(),
                currency: amountMoney.currency || ledgerRow.currency || "CAD",
                amount_cents: Number(amountMoney.amount),
                status: "completed",
                reason: refund.reason ? String(refund.reason) : "Square Dashboard refund",
                is_admin_override: true,
              },
              { onConflict: "square_refund_id" }
            );
            await recomputeBookingRollup(ledgerRow.booking_id);
          }
        }
      }
    } else if (eventType === "dispute.state.updated") {
      const dispute = event.data?.object?.dispute;
      const disputedPayment = dispute?.disputed_payment as
        | { payment_id?: string }
        | undefined;
      if (disputedPayment?.payment_id) {
        const { data: ledgerRow } = await admin
          .from("booking_payments")
          .select("booking_id")
          .eq("square_payment_id", disputedPayment.payment_id)
          .maybeSingle();

        if (ledgerRow) {
          affectedBookingId = ledgerRow.booking_id;
          await admin
            .from("bookings")
            .update({
              payment_status: "disputed",
              updated_at: new Date().toISOString(),
            })
            .eq("id", ledgerRow.booking_id);
        }
      }
    }

    if (affectedBookingId) {
      revalidatePath("/profile");
      revalidatePath("/admin/dashboard");
      revalidatePath("/admin/bookings");
    }

    await admin
      .from("square_webhook_events")
      .update({ status: "processed" })
      .eq("event_id", eventId);

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("Square webhook handler error:", err);
    if (claimedEventId && adminClient) {
      try {
        await adminClient
          .from("square_webhook_events")
          .delete()
          .eq("event_id", claimedEventId)
          .eq("status", "received");
      } catch (cleanupErr) {
        console.error("Webhook claim rollback error:", cleanupErr);
      }
    }
    return NextResponse.json(
      { error: "Webhook processing failed." },
      { status: 500 }
    );
  }
}
