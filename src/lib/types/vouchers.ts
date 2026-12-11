import { z } from "zod";

export const GIFT_VOUCHER_STATUSES = [
  "pending",
  "active",
  "redeemed",
  "void",
] as const;

export type GiftVoucherStatus = (typeof GIFT_VOUCHER_STATUSES)[number];

export interface GiftVoucherRecord {
  id: string;
  code: string;
  initial_amount_cents: number;
  remaining_amount_cents: number;
  currency: string;
  purchaser_name: string;
  purchaser_email: string;
  recipient_name: string;
  recipient_email: string;
  personal_message: string;
  square_payment_id: string | null;
  status: GiftVoucherStatus;
  created_at: string;
  updated_at?: string;
}

export const PurchaseGiftVoucherSchema = z.object({
  amountCents: z
    .number()
    .int()
    .min(2500, "Minimum gift voucher amount is CA$25.")
    .max(500000, "Maximum online gift voucher amount is CA$5,000."),
  purchaserName: z.string().trim().min(2, "Please enter your name.").max(100),
  purchaserEmail: z
    .string()
    .trim()
    .email("Please enter a valid purchaser email.")
    .max(160),
  recipientName: z
    .string()
    .trim()
    .min(2, "Please enter the recipient's name.")
    .max(100),
  recipientEmail: z
    .string()
    .trim()
    .email("Please enter a valid recipient email.")
    .max(160),
  personalMessage: z.string().trim().max(500).optional().default(""),
  sourceId: z.string().min(1, "Payment card token is required."),
  verificationToken: z.string().optional(),
  idempotencyKey: z.string().min(8).max(64),
});

export const AdminIssueVoucherSchema = z.object({
  amountCents: z
    .number()
    .int()
    .min(2500, "Minimum voucher amount is CA$25.")
    .max(500000, "Maximum voucher amount is CA$5,000."),
  recipientName: z.string().trim().min(2).max(100),
  recipientEmail: z.string().trim().email().max(160),
  personalMessage: z.string().trim().max(500).optional().default(""),
  sendEmail: z.boolean().optional().default(true),
});

export const ValidateGiftVoucherSchema = z.object({
  code: z.string().trim().min(4).max(32),
  chargeNowCents: z.number().int().min(0).optional(),
});
