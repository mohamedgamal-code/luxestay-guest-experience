import "server-only";

import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  DEFAULT_HOTEL_SETTINGS,
  TaxAndFeeItemSchema,
  type ActiveSquarePublicConfig,
  type PublicHotelSettings,
  type SecretHints,
  type SquareEnvironmentMode,
} from "@/lib/types/payments";
import { z } from "zod";

export const HOTEL_SETTINGS_CACHE_TAG = "hotel-settings";

export const VAULT_SECRET_NAMES = {
  sandbox_access_token: "luxestay_square_sandbox_access_token",
  sandbox_webhook_signature_key: "luxestay_square_sandbox_webhook_signature_key",
  production_access_token: "luxestay_square_production_access_token",
  production_webhook_signature_key:
    "luxestay_square_production_webhook_signature_key",
  resend_api_key: "luxestay_resend_api_key",
} as const;

export type VaultSecretKey = keyof typeof VAULT_SECRET_NAMES;

export interface ServerSquareRuntimeConfig {
  environment: SquareEnvironmentMode;
  appId: string;
  locationId: string;
  accessToken: string;
  webhookSignatureKey: string;
  webhookUrl: string;
  settings: PublicHotelSettings;
}

function normalizeSettingsRow(row: Record<string, unknown> | null): PublicHotelSettings {
  if (!row) return DEFAULT_HOTEL_SETTINGS;

  const parsedItems = z
    .array(TaxAndFeeItemSchema)
    .safeParse(row.tax_and_fee_items);

  return {
    hotel_name:
      typeof row.hotel_name === "string" && row.hotel_name.trim().length > 0
        ? row.hotel_name
        : DEFAULT_HOTEL_SETTINGS.hotel_name,
    brand_subtitle:
      typeof row.brand_subtitle === "string"
        ? row.brand_subtitle
        : DEFAULT_HOTEL_SETTINGS.brand_subtitle,
    hotel_tagline:
      typeof row.hotel_tagline === "string" && row.hotel_tagline.trim().length > 0
        ? row.hotel_tagline
        : DEFAULT_HOTEL_SETTINGS.hotel_tagline,
    contact_phone:
      typeof row.contact_phone === "string"
        ? row.contact_phone
        : DEFAULT_HOTEL_SETTINGS.contact_phone,
    contact_email:
      typeof row.contact_email === "string"
        ? row.contact_email
        : DEFAULT_HOTEL_SETTINGS.contact_email,
    contact_address:
      typeof row.contact_address === "string"
        ? row.contact_address
        : DEFAULT_HOTEL_SETTINGS.contact_address,
    currency:
      typeof row.currency === "string" && row.currency.length === 3
        ? row.currency.toUpperCase()
        : DEFAULT_HOTEL_SETTINGS.currency,
    timezone:
      typeof row.timezone === "string" && row.timezone.length > 0
        ? row.timezone
        : DEFAULT_HOTEL_SETTINGS.timezone,
    checkin_hour:
      typeof row.checkin_hour === "number"
        ? row.checkin_hour
        : DEFAULT_HOTEL_SETTINGS.checkin_hour,
    checkout_hour:
      typeof row.checkout_hour === "number"
        ? row.checkout_hour
        : DEFAULT_HOTEL_SETTINGS.checkout_hour,
    free_cancellation_hours:
      typeof row.free_cancellation_hours === "number"
        ? row.free_cancellation_hours
        : DEFAULT_HOTEL_SETTINGS.free_cancellation_hours,
    hold_ttl_minutes:
      typeof row.hold_ttl_minutes === "number"
        ? row.hold_ttl_minutes
        : DEFAULT_HOTEL_SETTINGS.hold_ttl_minutes,
    require_one_night_deposit:
      typeof row.require_one_night_deposit === "boolean"
        ? row.require_one_night_deposit
        : DEFAULT_HOTEL_SETTINGS.require_one_night_deposit,
    allow_full_payment_at_checkout:
      typeof row.allow_full_payment_at_checkout === "boolean"
        ? row.allow_full_payment_at_checkout
        : DEFAULT_HOTEL_SETTINGS.allow_full_payment_at_checkout,
    tax_and_fee_items: parsedItems.success
      ? parsedItems.data
      : DEFAULT_HOTEL_SETTINGS.tax_and_fee_items,
    enable_web_payments_sdk:
      typeof row.enable_web_payments_sdk === "boolean"
        ? row.enable_web_payments_sdk
        : DEFAULT_HOTEL_SETTINGS.enable_web_payments_sdk,
    enable_apple_pay:
      typeof row.enable_apple_pay === "boolean"
        ? row.enable_apple_pay
        : DEFAULT_HOTEL_SETTINGS.enable_apple_pay,
    enable_google_pay:
      typeof row.enable_google_pay === "boolean"
        ? row.enable_google_pay
        : DEFAULT_HOTEL_SETTINGS.enable_google_pay,
    enable_hosted_checkout:
      typeof row.enable_hosted_checkout === "boolean"
        ? row.enable_hosted_checkout
        : DEFAULT_HOTEL_SETTINGS.enable_hosted_checkout,
    enable_guest_balance_links:
      typeof row.enable_guest_balance_links === "boolean"
        ? row.enable_guest_balance_links
        : DEFAULT_HOTEL_SETTINGS.enable_guest_balance_links,
    square_environment:
      row.square_environment === "production" ? "production" : "sandbox",
    square_sandbox_app_id: String(row.square_sandbox_app_id ?? ""),
    square_sandbox_location_id: String(row.square_sandbox_location_id ?? ""),
    square_sandbox_webhook_url: String(row.square_sandbox_webhook_url ?? ""),
    square_production_app_id: String(row.square_production_app_id ?? ""),
    square_production_location_id: String(
      row.square_production_location_id ?? ""
    ),
    square_production_webhook_url: String(
      row.square_production_webhook_url ?? ""
    ),
    email_provider:
      row.email_provider === "resend" ? "resend" : "outbox_only",
    email_from_name:
      typeof row.email_from_name === "string" && row.email_from_name.trim()
        ? row.email_from_name
        : DEFAULT_HOTEL_SETTINGS.email_from_name,
    email_from_address:
      typeof row.email_from_address === "string" &&
      row.email_from_address.trim()
        ? row.email_from_address
        : DEFAULT_HOTEL_SETTINGS.email_from_address,
    email_send_confirmations:
      typeof row.email_send_confirmations === "boolean"
        ? row.email_send_confirmations
        : DEFAULT_HOTEL_SETTINGS.email_send_confirmations,
    email_send_cancellations:
      typeof row.email_send_cancellations === "boolean"
        ? row.email_send_cancellations
        : DEFAULT_HOTEL_SETTINGS.email_send_cancellations,
    housekeeping_notify_emails:
      typeof row.housekeeping_notify_emails === "string"
        ? row.housekeeping_notify_emails
        : DEFAULT_HOTEL_SETTINGS.housekeeping_notify_emails,
    housekeeping_notify_on_checkout:
      typeof row.housekeeping_notify_on_checkout === "boolean"
        ? row.housekeeping_notify_on_checkout
        : DEFAULT_HOTEL_SETTINGS.housekeeping_notify_on_checkout,
    housekeeping_daily_digest_enabled:
      typeof row.housekeeping_daily_digest_enabled === "boolean"
        ? row.housekeeping_daily_digest_enabled
        : DEFAULT_HOTEL_SETTINGS.housekeeping_daily_digest_enabled,
    secret_hints:
      row.secret_hints && typeof row.secret_hints === "object"
        ? (row.secret_hints as SecretHints)
        : {},
  };
}

async function fetchPublicHotelSettingsUncached(): Promise<PublicHotelSettings> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("hotel_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    if (error) {
      console.warn(
        "hotel_settings table unavailable, using defaults:",
        error.message
      );
      return DEFAULT_HOTEL_SETTINGS;
    }

    return normalizeSettingsRow(data as Record<string, unknown> | null);
  } catch (err) {
    console.warn("Unable to load hotel_settings, using defaults:", err);
    return DEFAULT_HOTEL_SETTINGS;
  }
}

export const getPublicHotelSettings = unstable_cache(
  fetchPublicHotelSettingsUncached,
  ["public-hotel-settings"],
  {
    tags: [HOTEL_SETTINGS_CACHE_TAG],
    revalidate: 60,
  }
);

export function extractActiveSquarePublicConfig(
  settings: PublicHotelSettings
): ActiveSquarePublicConfig {
  const env = settings.square_environment;
  const isProd = env === "production";
  const appId = isProd
    ? settings.square_production_app_id
    : settings.square_sandbox_app_id;
  const locationId = isProd
    ? settings.square_production_location_id
    : settings.square_sandbox_location_id;
  const webhookUrl = isProd
    ? settings.square_production_webhook_url
    : settings.square_sandbox_webhook_url;
  const hasToken = isProd
    ? Boolean(settings.secret_hints.production_access_token_last4)
    : Boolean(settings.secret_hints.sandbox_access_token_last4);

  return {
    environment: env,
    appId,
    locationId,
    webhookUrl,
    isConfigured: Boolean(appId && locationId && hasToken),
    enableWebPaymentsSdk: settings.enable_web_payments_sdk,
    enableApplePay: settings.enable_apple_pay,
    enableGooglePay: settings.enable_google_pay,
    enableHostedCheckout: settings.enable_hosted_checkout,
    enableGuestBalanceLinks: settings.enable_guest_balance_links,
  };
}

export async function readVaultSecret(
  key: VaultSecretKey
): Promise<string | null> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("read_hotel_secret", {
    p_name: VAULT_SECRET_NAMES[key],
  });

  if (error) {
    console.error(`Vault read error for ${key}:`, error.message);
    return null;
  }

  return typeof data === "string" && data.length > 0 ? data : null;
}

export async function upsertVaultSecret(
  key: VaultSecretKey,
  value: string,
  description: string
): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.rpc("upsert_hotel_secret", {
    p_name: VAULT_SECRET_NAMES[key],
    p_secret: value,
    p_description: description,
  });

  if (error) {
    throw new Error(`Failed to store secret in Supabase Vault: ${error.message}`);
  }
}

/**
 * Loads the active Square runtime configuration (combining hotel_settings + decrypted Vault secrets).
 */
export async function getServerSquareRuntimeConfig(
  overrideEnv?: SquareEnvironmentMode
): Promise<ServerSquareRuntimeConfig> {
  const settings = await fetchPublicHotelSettingsUncached();
  const environment = overrideEnv ?? settings.square_environment;
  const isProd = environment === "production";

  const [accessToken, webhookSignatureKey] = await Promise.all([
    readVaultSecret(
      isProd ? "production_access_token" : "sandbox_access_token"
    ),
    readVaultSecret(
      isProd
        ? "production_webhook_signature_key"
        : "sandbox_webhook_signature_key"
    ),
  ]);

  return {
    environment,
    appId: isProd
      ? settings.square_production_app_id
      : settings.square_sandbox_app_id,
    locationId: isProd
      ? settings.square_production_location_id
      : settings.square_sandbox_location_id,
    webhookUrl: isProd
      ? settings.square_production_webhook_url
      : settings.square_sandbox_webhook_url,
    accessToken: accessToken ?? "",
    webhookSignatureKey: webhookSignatureKey ?? "",
    settings,
  };
}
