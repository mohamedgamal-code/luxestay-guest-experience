import "server-only";

import { createAdminClient } from "@/utils/supabase/admin";
import { isLocalDevMode } from "@/lib/localDevMode";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { dispatchTransactionalEmail } from "@/lib/services/emailService";
import { buildGiftVoucherEmail } from "@/lib/services/emailUtils";
import {
  generateGiftVoucherCode,
  normalizeGiftVoucherCode,
} from "@/lib/services/voucherUtils";
import type {
  GiftVoucherRecord,
  GiftVoucherStatus,
} from "@/lib/types/vouchers";

function resolveBaseOrigin(webhookUrl?: string): string {
  const envOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (envOrigin) return envOrigin.replace(/\/$/, "");
  if (webhookUrl) {
    try {
      return new URL(webhookUrl).origin;
    } catch {
      // ignore invalid URL
    }
  }
  return "http://localhost:3000";
}

function normalizeVoucherRow(raw: Record<string, unknown>): GiftVoucherRecord {
  return {
    id: String(raw.id),
    code: String(raw.code ?? "").toUpperCase(),
    initial_amount_cents: Math.max(0, Number(raw.initial_amount_cents ?? 0) || 0),
    remaining_amount_cents: Math.max(
      0,
      Number(raw.remaining_amount_cents ?? 0) || 0
    ),
    currency: String(raw.currency ?? "CAD").toUpperCase(),
    purchaser_name: String(raw.purchaser_name ?? ""),
    purchaser_email: String(raw.purchaser_email ?? ""),
    recipient_name: String(raw.recipient_name ?? ""),
    recipient_email: String(raw.recipient_email ?? ""),
    personal_message: String(raw.personal_message ?? ""),
    square_payment_id: raw.square_payment_id
      ? String(raw.square_payment_id)
      : null,
    status: (raw.status === "pending" ||
    raw.status === "redeemed" ||
    raw.status === "void"
      ? raw.status
      : "active") as GiftVoucherStatus,
    created_at: String(raw.created_at ?? ""),
    updated_at: raw.updated_at ? String(raw.updated_at) : undefined,
  };
}

export async function lookupGiftVoucherByCode(
  rawCode: string
): Promise<GiftVoucherRecord | null> {
  const normalized = normalizeGiftVoucherCode(rawCode);
  if (!normalized) return null;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("gift_vouchers")
    .select("*")
    .eq("code", normalized)
    .maybeSingle();

  if (error || !data) return null;
  return normalizeVoucherRow(data as Record<string, unknown>);
}

/**
 * Atomically deducts `amountCents` from `gift_vouchers` via the Postgres
 * `redeem_gift_voucher` RPC (preventing TOCTOU double-spend races).
 * Falls back cleanly in Local Dev Mode.
 */
export async function redeemGiftVoucherAtomically(params: {
  voucherId: string;
  bookingId: string;
  amountCents: number;
  note?: string;
}): Promise<{ ok: boolean; remainingAfterCents: number }> {
  const admin = createAdminClient();

  if (!isLocalDevMode()) {
    const { data, error } = await admin.rpc("redeem_gift_voucher", {
      p_voucher_id: params.voucherId,
      p_booking_id: params.bookingId,
      p_amount_cents: params.amountCents,
      p_note: params.note ?? "",
    });
    if (!error && typeof data === "number") {
      return { ok: data >= 0, remainingAfterCents: Math.max(0, data) };
    }
    if (error && !/function .* does not exist/i.test(error.message)) {
      console.error("redeem_gift_voucher RPC error:", error.message);
      return { ok: false, remainingAfterCents: 0 };
    }
  }

  // Local Dev Mode / pre-RPC fallback
  const { data: row } = await admin
    .from("gift_vouchers")
    .select("*")
    .eq("id", params.voucherId)
    .maybeSingle();

  if (!row || row.status !== "active") {
    return { ok: false, remainingAfterCents: 0 };
  }
  const current = Number(row.remaining_amount_cents || 0);
  if (current < params.amountCents || params.amountCents <= 0) {
    return { ok: false, remainingAfterCents: current };
  }

  const nextRemaining = current - params.amountCents;
  const now = new Date().toISOString();
  await admin
    .from("gift_vouchers")
    .update({
      remaining_amount_cents: nextRemaining,
      status: nextRemaining === 0 ? "redeemed" : "active",
      updated_at: now,
    })
    .eq("id", params.voucherId);

  await admin.from("gift_voucher_redemptions").insert({
    voucher_id: params.voucherId,
    booking_id: params.bookingId,
    amount_cents: params.amountCents,
    reversal_of_id: null,
    note: params.note ?? "",
    created_at: now,
  });

  return { ok: true, remainingAfterCents: nextRemaining };
}

/**
 * Restores voucher-paid funds back to the original gift voucher(s) on
 * booking cancellation or failed split-tender Square charge.
 */
export async function restoreGiftVouchersForBooking(params: {
  bookingId: string;
  targetRestoreCents: number;
  note?: string;
}): Promise<number> {
  if (params.targetRestoreCents <= 0) return 0;
  const admin = createAdminClient();

  if (!isLocalDevMode()) {
    const { data, error } = await admin.rpc(
      "restore_gift_voucher_for_booking",
      {
        p_booking_id: params.bookingId,
        p_restore_cents: params.targetRestoreCents,
        p_note: params.note ?? "",
      }
    );
    if (!error && typeof data === "number") {
      return Math.max(0, data);
    }
  }

  // Local Dev Mode fallback
  const { data: redemptions } = await admin
    .from("gift_voucher_redemptions")
    .select("*")
    .eq("booking_id", params.bookingId)
    .order("created_at", { ascending: false });

  const allRows = (redemptions ?? []) as Array<Record<string, unknown>>;
  const positives = allRows.filter((r) => Number(r.amount_cents || 0) > 0);
  const negatives = allRows.filter((r) => Number(r.amount_cents || 0) < 0);

  let remainingToRestore = params.targetRestoreCents;
  let totalRestored = 0;

  for (const pos of positives) {
    if (remainingToRestore <= 0) break;
    const alreadyReversed = negatives
      .filter((n) => String(n.reversal_of_id || "") === String(pos.id))
      .reduce((sum, n) => sum + Math.abs(Number(n.amount_cents || 0)), 0);
    const restorable = Math.max(
      0,
      Number(pos.amount_cents || 0) - alreadyReversed
    );
    if (restorable <= 0) continue;

    const chunk = Math.min(remainingToRestore, restorable);
    const { data: voucher } = await admin
      .from("gift_vouchers")
      .select("*")
      .eq("id", String(pos.voucher_id))
      .maybeSingle();

    if (voucher) {
      const nextBal = Math.min(
        Number(voucher.initial_amount_cents || 0),
        Number(voucher.remaining_amount_cents || 0) + chunk
      );
      const now = new Date().toISOString();
      await admin
        .from("gift_vouchers")
        .update({
          remaining_amount_cents: nextBal,
          status: voucher.status === "redeemed" ? "active" : voucher.status,
          updated_at: now,
        })
        .eq("id", String(pos.voucher_id));

      await admin.from("gift_voucher_redemptions").insert({
        voucher_id: String(pos.voucher_id),
        booking_id: params.bookingId,
        amount_cents: -chunk,
        reversal_of_id: String(pos.id),
        note: params.note ?? "",
        created_at: now,
      });

      totalRestored += chunk;
      remainingToRestore -= chunk;
    }
  }

  return totalRestored;
}

/**
 * Restores voucher-paid portions of a booking back to the originating gift_vouchers
 * and updates booking_payments.refunded_cents/status so voucher funds are never
 * refunded as card cash on cancellations or downward reschedules.
 */
export async function restoreVoucherPaymentsForBooking(params: {
  bookingId: string;
  targetCents: number;
  note?: string;
}): Promise<number> {
  if (params.targetCents <= 0) return 0;
  const admin = createAdminClient();

  const { data: voucherPayments } = await admin
    .from("booking_payments")
    .select("id, amount_cents, refunded_cents")
    .eq("booking_id", params.bookingId)
    .eq("method", "gift_voucher")
    .in("status", ["completed", "partially_refunded"]);

  const voucherPaidNet = (voucherPayments ?? []).reduce(
    (sum, p) =>
      sum +
      Math.max(0, Number(p.amount_cents || 0) - Number(p.refunded_cents || 0)),
    0
  );

  if (voucherPaidNet <= 0) return 0;

  const targetVoucherRestore = Math.min(params.targetCents, voucherPaidNet);
  const restoredCents = await restoreGiftVouchersForBooking({
    bookingId: params.bookingId,
    targetRestoreCents: targetVoucherRestore,
    note: params.note,
  });

  if (restoredCents > 0) {
    let toMark = restoredCents;
    const now = new Date().toISOString();
    for (const vp of voucherPayments ?? []) {
      if (toMark <= 0) break;
      const avail = Math.max(
        0,
        Number(vp.amount_cents || 0) - Number(vp.refunded_cents || 0)
      );
      const chunk = Math.min(toMark, avail);
      if (chunk <= 0) continue;
      const nextRefunded = Number(vp.refunded_cents || 0) + chunk;
      await admin
        .from("booking_payments")
        .update({
          refunded_cents: nextRefunded,
          status:
            nextRefunded >= Number(vp.amount_cents || 0)
              ? "refunded"
              : "partially_refunded",
          updated_at: now,
        })
        .eq("id", String(vp.id));
      toMark -= chunk;
    }
  }

  return restoredCents;
}

/**
 * Creates a new active gift voucher with a collision-free GIFT-PS-XXXXXX code
 * and dispatches the branded gift certificate email to the recipient.
 * Idempotent on squarePaymentId so payment retries never mint duplicate vouchers.
 */
export async function createAndDeliverGiftVoucher(params: {
  amountCents: number;
  currency?: string;
  purchaserName: string;
  purchaserEmail: string;
  recipientName: string;
  recipientEmail: string;
  personalMessage?: string;
  squarePaymentId?: string | null;
  sendEmail?: boolean;
}): Promise<{ voucher: GiftVoucherRecord; emailStatus?: string }> {
  const admin = createAdminClient();
  const settings = await getPublicHotelSettings();
  const currency = (params.currency || settings.currency || "CAD").toUpperCase();
  const now = new Date().toISOString();

  // Idempotency guard: if a voucher was already minted for this Square payment, return it.
  if (params.squarePaymentId) {
    const { data: existing } = await admin
      .from("gift_vouchers")
      .select("*")
      .eq("square_payment_id", params.squarePaymentId)
      .maybeSingle();
    if (existing) {
      return {
        voucher: normalizeVoucherRow(existing as Record<string, unknown>),
        emailStatus: "already_issued",
      };
    }
  }

  let created: Record<string, unknown> | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateGiftVoucherCode();
    const { data, error } = await admin
      .from("gift_vouchers")
      .insert({
        code,
        initial_amount_cents: params.amountCents,
        remaining_amount_cents: params.amountCents,
        currency,
        purchaser_name: params.purchaserName,
        purchaser_email: params.purchaserEmail.trim().toLowerCase(),
        recipient_name: params.recipientName,
        recipient_email: params.recipientEmail.trim().toLowerCase(),
        personal_message: params.personalMessage ?? "",
        square_payment_id: params.squarePaymentId ?? null,
        status: "active",
        created_at: now,
        updated_at: now,
      })
      .select("*")
      .single();

    if (!error && data) {
      created = data as Record<string, unknown>;
      break;
    }
    if (error?.code === "23505") {
      // Unique violation could be either a code collision or a concurrent square_payment_id insert
      if (params.squarePaymentId) {
        const { data: existing } = await admin
          .from("gift_vouchers")
          .select("*")
          .eq("square_payment_id", params.squarePaymentId)
          .maybeSingle();
        if (existing) {
          return {
            voucher: normalizeVoucherRow(existing as Record<string, unknown>),
            emailStatus: "already_issued",
          };
        }
      }
      continue;
    }
    throw new Error(error?.message || "Failed to create gift voucher.");
  }

  if (!created) {
    throw new Error("Could not generate a unique gift voucher code.");
  }

  const voucher = normalizeVoucherRow(created);
  let emailStatus: string | undefined;

  if (params.sendEmail !== false) {
    const origin = resolveBaseOrigin(
      settings.square_environment === "production"
        ? settings.square_production_webhook_url
        : settings.square_sandbox_webhook_url
    );
    const rendered = buildGiftVoucherEmail({
      hotelName: settings.hotel_name,
      hotelAddress: settings.contact_address,
      hotelPhone: settings.contact_phone,
      hotelEmail: settings.contact_email,
      code: voucher.code,
      amountCents: voucher.initial_amount_cents,
      currency: voucher.currency,
      purchaserName: voucher.purchaser_name,
      recipientName: voucher.recipient_name,
      personalMessage: voucher.personal_message,
      roomsUrl: `${origin}/rooms`,
    });

    const res = await dispatchTransactionalEmail({
      template: "gift_voucher",
      recipientEmail: voucher.recipient_email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });
    emailStatus = res.status;
  }

  return { voucher, emailStatus };
}
