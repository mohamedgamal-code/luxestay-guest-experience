import { z } from "zod";

export const TaxAndFeeItemSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  /** Decimal rate, e.g., 0.05 for 5%, 0.13 for 13% */
  rate: z.number().min(0).max(0.5),
  kind: z.enum(["tax", "fee"]),
  active: z.boolean(),
});

export type TaxAndFeeItem = z.infer<typeof TaxAndFeeItemSchema>;

export const SquareEnvironmentModeSchema = z.enum(["sandbox", "production"]);
export type SquareEnvironmentMode = z.infer<typeof SquareEnvironmentModeSchema>;

export const PaymentPlanSchema = z.enum(["deposit", "full"]);
export type PaymentPlan = z.infer<typeof PaymentPlanSchema>;

export interface SecretHints {
  sandbox_access_token_last4?: string;
  sandbox_webhook_signature_key_last4?: string;
  production_access_token_last4?: string;
  production_webhook_signature_key_last4?: string;
  resend_api_key_last4?: string;
}

export interface PublicHotelSettings {
  hotel_name: string;
  brand_subtitle: string;
  hotel_tagline: string;
  contact_phone: string;
  contact_email: string;
  contact_address: string;
  currency: string;
  timezone: string;
  checkin_hour: number;
  checkout_hour: number;
  free_cancellation_hours: number;
  hold_ttl_minutes: number;
  require_one_night_deposit: boolean;
  allow_full_payment_at_checkout: boolean;
  tax_and_fee_items: TaxAndFeeItem[];
  enable_web_payments_sdk: boolean;
  enable_apple_pay: boolean;
  enable_google_pay: boolean;
  enable_hosted_checkout: boolean;
  enable_guest_balance_links: boolean;
  square_environment: SquareEnvironmentMode;
  square_sandbox_app_id: string;
  square_sandbox_location_id: string;
  square_sandbox_webhook_url: string;
  square_production_app_id: string;
  square_production_location_id: string;
  square_production_webhook_url: string;
  email_provider: "outbox_only" | "resend";
  email_from_name: string;
  email_from_address: string;
  email_send_confirmations: boolean;
  email_send_cancellations: boolean;
  housekeeping_notify_emails: string;
  housekeeping_notify_on_checkout: boolean;
  housekeeping_daily_digest_enabled: boolean;
  secret_hints: SecretHints;
}

export interface ActiveSquarePublicConfig {
  environment: SquareEnvironmentMode;
  appId: string;
  locationId: string;
  webhookUrl: string;
  isConfigured: boolean;
  enableWebPaymentsSdk: boolean;
  enableApplePay: boolean;
  enableGooglePay: boolean;
  enableHostedCheckout: boolean;
  enableGuestBalanceLinks: boolean;
}

export interface PricingLineItem {
  id: string;
  name: string;
  kind: "room" | "tax" | "fee";
  rate?: number;
  amountCents: number;
}

export interface StayPricingBreakdown {
  currency: string;
  nights: number;
  nightlyRateCents: number;
  subtotalCents: number;
  taxCents: number;
  feeCents: number;
  totalCents: number;
  depositCents: number;
  paymentPlan: PaymentPlan;
  chargeNowCents: number;
  remainingBalanceCents: number;
  /** Full-stay line items (sum === totalCents) */
  stayLineItems: PricingLineItem[];
  /** Amount-due-today line items (sum === chargeNowCents) */
  chargeNowLineItems: PricingLineItem[];
}

export interface RefundEligibility {
  isFreeWindow: boolean;
  hoursUntilCheckIn: number;
  freeCancellationHours: number;
  refundableCents: number;
  retainedDepositCents: number;
  alreadyRefundedCents: number;
}

export interface BookingPaymentRecord {
  id: string;
  booking_id: string;
  kind: "deposit" | "full" | "balance";
  method: "square_web" | "square_checkout_link" | "property_manual" | "gift_voucher";
  status:
    | "pending"
    | "completed"
    | "failed"
    | "canceled"
    | "partially_refunded"
    | "refunded";
  currency: string;
  amount_cents: number;
  refunded_cents: number;
  idempotency_key: string;
  square_payment_id: string | null;
  square_order_id: string | null;
  square_payment_link_id: string | null;
  square_payment_link_url: string | null;
  receipt_url: string | null;
  card_brand: string | null;
  card_last_4: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface BookingRefundRecord {
  id: string;
  booking_id: string;
  booking_payment_id: string;
  square_refund_id: string | null;
  currency: string;
  amount_cents: number;
  status: "pending" | "completed" | "failed" | "rejected";
  reason: string | null;
  is_admin_override: boolean;
  created_at: string;
}

export const DEFAULT_TAX_AND_FEE_ITEMS: TaxAndFeeItem[] = [
  { id: "gst", name: "GST", rate: 0.05, kind: "tax", active: true },
  { id: "pst", name: "BC PST", rate: 0.08, kind: "tax", active: true },
  {
    id: "mrdt",
    name: "Municipal & Regional District Tax",
    rate: 0.03,
    kind: "tax",
    active: true,
  },
];

export const DEFAULT_HOTEL_SETTINGS: PublicHotelSettings = {
  hotel_name: "Pender & Silk",
  brand_subtitle: "East Pender · Vancouver",
  hotel_tagline:
    "A 28-suite heritage sanctuary along East Pender Street in Vancouver’s historic Chinatown.",
  contact_phone: "+1 604 555 0142",
  contact_email: "concierge@penderandsilk.ca",
  contact_address: "142 East Pender St, Vancouver, BC V6A 1T3",
  currency: "CAD",
  timezone: "America/Vancouver",
  checkin_hour: 14,
  checkout_hour: 12,
  free_cancellation_hours: 24,
  hold_ttl_minutes: 15,
  require_one_night_deposit: true,
  allow_full_payment_at_checkout: true,
  tax_and_fee_items: DEFAULT_TAX_AND_FEE_ITEMS,
  enable_web_payments_sdk: true,
  enable_apple_pay: true,
  enable_google_pay: true,
  enable_hosted_checkout: true,
  enable_guest_balance_links: true,
  square_environment: "sandbox",
  square_sandbox_app_id: "",
  square_sandbox_location_id: "",
  square_sandbox_webhook_url: "",
  square_production_app_id: "",
  square_production_location_id: "",
  square_production_webhook_url: "",
  email_provider: "outbox_only",
  email_from_name: "Pender & Silk",
  email_from_address: "concierge@penderandsilk.ca",
  email_send_confirmations: true,
  email_send_cancellations: true,
  housekeeping_notify_emails: "",
  housekeeping_notify_on_checkout: true,
  housekeeping_daily_digest_enabled: true,
  secret_hints: {},
};

export const CANADIAN_PROVINCE_TAX_PRESETS: Record<
  string,
  { label: string; timezone: string; items: TaxAndFeeItem[] }
> = {
  BC: {
    label: "British Columbia (5% GST + 8% PST + 3% MRDT)",
    timezone: "America/Vancouver",
    items: [
      { id: "gst", name: "GST", rate: 0.05, kind: "tax", active: true },
      { id: "pst", name: "BC PST", rate: 0.08, kind: "tax", active: true },
      {
        id: "mrdt",
        name: "Municipal & Regional District Tax",
        rate: 0.03,
        kind: "tax",
        active: true,
      },
    ],
  },
  ON: {
    label: "Ontario (13% HST + 4% MAT)",
    timezone: "America/Toronto",
    items: [
      { id: "hst", name: "HST", rate: 0.13, kind: "tax", active: true },
      {
        id: "mat",
        name: "Municipal Accommodation Tax",
        rate: 0.04,
        kind: "tax",
        active: true,
      },
      {
        id: "facility",
        name: "Boutique Facility Fee",
        rate: 0.02,
        kind: "fee",
        active: true,
      },
    ],
  },
  QC: {
    label: "Quebec (5% GST + 9.975% QST + 3.5% Lodging)",
    timezone: "America/Toronto",
    items: [
      { id: "gst", name: "GST", rate: 0.05, kind: "tax", active: true },
      { id: "qst", name: "QST", rate: 0.09975, kind: "tax", active: true },
      {
        id: "lodging_qc",
        name: "Quebec Tax on Lodging",
        rate: 0.035,
        kind: "tax",
        active: true,
      },
    ],
  },
  AB: {
    label: "Alberta (5% GST + 4% Tourism Levy)",
    timezone: "America/Edmonton",
    items: [
      { id: "gst", name: "GST", rate: 0.05, kind: "tax", active: true },
      {
        id: "tourism",
        name: "Alberta Tourism Levy",
        rate: 0.04,
        kind: "tax",
        active: true,
      },
    ],
  },
  NS: {
    label: "Nova Scotia (14% HST + 3% Marketing Levy)",
    timezone: "America/Halifax",
    items: [
      { id: "hst", name: "HST", rate: 0.14, kind: "tax", active: true },
      {
        id: "marketing",
        name: "Tourism Marketing Levy",
        rate: 0.03,
        kind: "tax",
        active: true,
      },
    ],
  },
};

const OptionalHttpsUrlSchema = z
  .string()
  .trim()
  .max(512)
  .refine(
    (val) => {
      if (val === "") return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "Webhook URL must be a valid https:// URL or left empty." }
  );

export const AdminSettingsUpdateSchema = z.object({
  hotel_name: z.string().trim().min(1).max(80),
  brand_subtitle: z.string().trim().max(80).optional().default(""),
  hotel_tagline: z.string().trim().min(1).max(300),
  contact_phone: z.string().trim().max(40),
  contact_email: z.string().trim().max(120),
  contact_address: z.string().trim().max(160),
  currency: z.string().trim().min(3).max(3).toUpperCase(),
  timezone: z.string().trim().min(1).max(64),
  checkin_hour: z.number().int().min(0).max(23),
  checkout_hour: z.number().int().min(0).max(23),
  free_cancellation_hours: z.number().int().min(0).max(720),
  hold_ttl_minutes: z.number().int().min(5).max(120),
  require_one_night_deposit: z.boolean(),
  allow_full_payment_at_checkout: z.boolean(),
  tax_and_fee_items: z.array(TaxAndFeeItemSchema).max(12),
  enable_web_payments_sdk: z.boolean(),
  enable_apple_pay: z.boolean(),
  enable_google_pay: z.boolean(),
  enable_hosted_checkout: z.boolean(),
  enable_guest_balance_links: z.boolean(),
  square_environment: SquareEnvironmentModeSchema,
  square_sandbox_app_id: z.string().trim().max(255),
  square_sandbox_location_id: z.string().trim().max(255),
  square_sandbox_webhook_url: OptionalHttpsUrlSchema,
  square_production_app_id: z.string().trim().max(255),
  square_production_location_id: z.string().trim().max(255),
  square_production_webhook_url: OptionalHttpsUrlSchema,
  email_provider: z.enum(["outbox_only", "resend"]).optional().default("outbox_only"),
  email_from_name: z.string().trim().min(1).max(80).optional().default("Pender & Silk"),
  email_from_address: z.string().trim().email().max(120).optional().default("concierge@penderandsilk.ca"),
  email_send_confirmations: z.boolean().optional().default(true),
  email_send_cancellations: z.boolean().optional().default(true),
  housekeeping_notify_emails: z.string().trim().max(500).optional().default(""),
  housekeeping_notify_on_checkout: z.boolean().optional().default(true),
  housekeeping_daily_digest_enabled: z.boolean().optional().default(true),
});

export const AdminSecretsUpdateSchema = z.object({
  sandbox_access_token: z.string().trim().optional(),
  sandbox_webhook_signature_key: z.string().trim().optional(),
  production_access_token: z.string().trim().optional(),
  production_webhook_signature_key: z.string().trim().optional(),
  resend_api_key: z.string().trim().optional(),
});
