"use server";

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { headers } from "next/headers";
import { revalidatePath, revalidateTag } from "next/cache";
import { Client as PgClient } from "pg";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { isLocalDevMode } from "@/lib/localDevMode";
import {
  HOTEL_SETTINGS_CACHE_TAG,
  extractActiveSquarePublicConfig,
  getPublicHotelSettings,
  getServerSquareRuntimeConfig,
  upsertVaultSecret,
} from "@/lib/services/settingsService";
import {
  createSquareClientFromCredentials,
  formatSquareError,
} from "@/lib/square";
import {
  CANADIAN_PROVINCE_TAX_PRESETS,
  type SecretHints,
  type SquareEnvironmentMode,
} from "@/lib/types/payments";

const REQUIRED_WEBHOOK_EVENTS = [
  "payment.updated",
  "refund.updated",
  "dispute.state.updated",
];

const SUPABASE_PG_HOST_RE = /^[a-z0-9.-]+\.(supabase\.co|pooler\.supabase\.com)$/i;

export interface SetupDiagnostics {
  env: {
    hasSupabaseUrl: boolean;
    hasSupabaseAnonKey: boolean;
    hasServiceRoleKey: boolean;
    projectRef: string | null;
    sqlEditorUrl: string | null;
  };
  database: {
    hotelSettingsReady: boolean;
    bookingPaymentsReady: boolean;
    bookingRefundsReady: boolean;
    webhookEventsReady: boolean;
    vaultRpcReady: boolean;
    pmsOperationsReady: boolean;
    allReady: boolean;
  };
  square: {
    environment: SquareEnvironmentMode;
    hasAppId: boolean;
    hasAccessToken: boolean;
    hasLocationId: boolean;
    hasWebhookKey: boolean;
    webhookUrl: string;
    isReady: boolean;
  };
  taxesConfigured: boolean;
  sampleRoomId: string | null;
  migrationSql: string;
}

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error("Please sign in as an administrator.");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") {
    throw new Error("Administrator role required.");
  }

  return user;
}

function parseSupabaseProjectRef(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    const match = host.match(/^([a-z0-9-]+)\.supabase\.co$/i);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

async function loadMigrationSql(): Promise<string> {
  const migrationsDir = path.join(process.cwd(), "supabase", "migrations");
  try {
    const entries = await fs.readdir(migrationsDir);
    const sqlFiles = entries.filter((f) => f.endsWith(".sql")).sort();
    if (sqlFiles.length === 0) {
      return "-- No SQL migration files found in supabase/migrations/.";
    }
    const parts = await Promise.all(
      sqlFiles.map(async (file) => {
        const content = await fs.readFile(path.join(migrationsDir, file), "utf8");
        return `-- >>> Migration: ${file}\n${content}`;
      })
    );
    return parts.join("\n\n");
  } catch {
    return "-- Migration directory supabase/migrations/ not found.";
  }
}

function getLast4Hint(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

export async function getSetupDiagnostics(): Promise<SetupDiagnostics> {
  await requireAdmin();

  const localMode = isLocalDevMode();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const hasSupabaseUrl = Boolean(
    supabaseUrl && !supabaseUrl.includes("placeholder")
  );
  const hasSupabaseAnonKey = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY.includes("placeholder")
  );
  const hasServiceRoleKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const projectRef = parseSupabaseProjectRef(supabaseUrl);
  const sqlEditorUrl = projectRef
    ? `https://supabase.com/dashboard/project/${projectRef}/sql/new`
    : null;

  const migrationSql = await loadMigrationSql();

  const dbStatus = {
    hotelSettingsReady: false,
    bookingPaymentsReady: false,
    bookingRefundsReady: false,
    webhookEventsReady: false,
    vaultRpcReady: false,
    pmsOperationsReady: false,
    allReady: false,
  };

  let sampleRoomId: string | null = null;

  if (localMode || (hasSupabaseUrl && hasServiceRoleKey)) {
    try {
      const admin = createAdminClient();
      const [
        settingsRes,
        paymentsRes,
        refundsRes,
        webhooksRes,
        vaultRes,
        sourcesRes,
        blocksRes,
        channelsRes,
        roomImagesRes,
        roomRes,
      ] = await Promise.all([
        admin.from("hotel_settings").select("id").limit(1),
        admin.from("booking_payments").select("id").limit(1),
        admin.from("booking_refunds").select("id").limit(1),
        admin.from("square_webhook_events").select("event_id").limit(1),
        admin.rpc("read_hotel_secret", {
          p_name: "luxestay_health_probe_nonexistent",
        }),
        admin.from("booking_sources").select("id").limit(1),
        admin.from("room_blocks").select("id").limit(1),
        admin.from("channel_connections").select("id").limit(1),
        admin.from("room_images").select("id").limit(1),
        admin.from("rooms").select("id").limit(1).maybeSingle(),
      ]);

      dbStatus.hotelSettingsReady = !settingsRes.error;
      dbStatus.bookingPaymentsReady = !paymentsRes.error;
      dbStatus.bookingRefundsReady = !refundsRes.error;
      dbStatus.webhookEventsReady = !webhooksRes.error;
      dbStatus.vaultRpcReady = !vaultRes.error;
      dbStatus.pmsOperationsReady =
        !sourcesRes.error &&
        !blocksRes.error &&
        !channelsRes.error &&
        !roomImagesRes.error;
      dbStatus.allReady =
        dbStatus.hotelSettingsReady &&
        dbStatus.bookingPaymentsReady &&
        dbStatus.bookingRefundsReady &&
        dbStatus.webhookEventsReady &&
        dbStatus.vaultRpcReady &&
        dbStatus.pmsOperationsReady;

      sampleRoomId = roomRes.data?.id ? String(roomRes.data.id) : null;
    } catch {
      // Leave dbStatus false when unreachable
    }
  }

  const settings = await getPublicHotelSettings();
  const activeSq = extractActiveSquarePublicConfig(settings);
  const isProd = activeSq.environment === "production";
  const hasAccessToken = isProd
    ? Boolean(settings.secret_hints.production_access_token_last4)
    : Boolean(settings.secret_hints.sandbox_access_token_last4);
  const hasWebhookKey = isProd
    ? Boolean(settings.secret_hints.production_webhook_signature_key_last4)
    : Boolean(settings.secret_hints.sandbox_webhook_signature_key_last4);

  return {
    env: {
      hasSupabaseUrl,
      hasSupabaseAnonKey,
      hasServiceRoleKey,
      projectRef,
      sqlEditorUrl,
    },
    database: dbStatus,
    square: {
      environment: activeSq.environment,
      hasAppId: Boolean(activeSq.appId),
      hasAccessToken,
      hasLocationId: Boolean(activeSq.locationId),
      hasWebhookKey,
      webhookUrl: activeSq.webhookUrl,
      isReady: activeSq.isConfigured,
    },
    taxesConfigured:
      settings.tax_and_fee_items.filter((t) => t.active).length > 0,
    sampleRoomId,
    migrationSql,
  };
}

/**
 * 1-Click Database Migration Installer from /admin/setup GUI.
 * Strictly validates that target host is a Supabase Postgres host and enforces verified TLS.
 */
export async function runMigrationFromGui(databaseUrl: string) {
  let pgClient: PgClient | null = null;
  try {
    await requireAdmin();

    const trimmed = databaseUrl.trim();
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      return {
        success: false,
        error: "Invalid PostgreSQL connection string format.",
      };
    }

    if (
      parsedUrl.protocol !== "postgres:" &&
      parsedUrl.protocol !== "postgresql:"
    ) {
      return {
        success: false,
        error: "Connection string must start with postgresql://",
      };
    }

    if (!SUPABASE_PG_HOST_RE.test(parsedUrl.hostname)) {
      return {
        success: false,
        error:
          "For security, 1-click GUI migration only connects to *.supabase.co or *.pooler.supabase.com hosts. For self-hosted Postgres, use Copy Migration SQL.",
      };
    }

    const sql = await loadMigrationSql();
    pgClient = new PgClient({
      connectionString: trimmed,
      ssl: { rejectUnauthorized: true },
      connectionTimeoutMillis: 15000,
    });

    await pgClient.connect();
    await pgClient.query(sql);

    revalidateTag(HOTEL_SETTINGS_CACHE_TAG, "max");
    revalidatePath("/admin/setup");
    revalidatePath("/admin/settings");
    revalidatePath("/admin/dashboard");

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? `${err.message} (Tip: you can also click Copy Migration SQL and run it directly in Supabase SQL Editor.)`
          : "Database migration failed. Use Copy Migration SQL in Supabase SQL Editor.",
    };
  } finally {
    if (pgClient) {
      await pgClient.end().catch((err: unknown) => {
        console.warn("Setup migration connection close failed:", err);
      });
    }
  }
}

/**
 * 1-Click Square Connect: validates token, stores encrypted in Supabase Vault, fetches Locations,
 * auto-selects the first active CAD location (or first active location), and saves to hotel_settings.
 */
export async function oneClickConnectSquare(params: {
  environment: SquareEnvironmentMode;
  appId: string;
  accessToken?: string;
  selectedLocationId?: string;
}) {
  try {
    const user = await requireAdmin();
    const isProd = params.environment === "production";
    const appId = params.appId.trim();

    if (!appId) {
      return {
        success: false,
        error: "Please enter your Square Application ID.",
      };
    }

    // Use newly entered token OR previously saved Vault token
    let token = params.accessToken?.trim() || "";
    if (!token) {
      const existing = await getServerSquareRuntimeConfig(params.environment);
      token = existing.accessToken;
    }

    if (!token) {
      return {
        success: false,
        error: `Please enter your Square ${params.environment} Access Token.`,
      };
    }

    // 1. Verify live Square API connectivity & list merchant locations
    const squareClient = createSquareClientFromCredentials({
      accessToken: token,
      environment: params.environment,
    });
    const locResponse = await squareClient.locations.list();
    const locations = (locResponse.locations ?? []).map((loc) => ({
      id: loc.id ?? "",
      name: loc.name ?? "Unnamed Location",
      currency: String(loc.currency ?? "CAD"),
      status: String(loc.status ?? "ACTIVE"),
      country: String(loc.country ?? "CA"),
    }));

    if (locations.length === 0) {
      return {
        success: false,
        error:
          "Square credentials connected, but no Square Locations were found on this account.",
      };
    }

    // 2. Auto-select preferred location (explicit selection -> active CAD -> active -> first)
    const chosenLocation =
      locations.find((l) => l.id === params.selectedLocationId) ||
      locations.find((l) => l.status === "ACTIVE" && l.currency === "CAD") ||
      locations.find((l) => l.status === "ACTIVE") ||
      locations[0];

    // 3. Encrypt newly provided Access Token into Supabase Vault
    const admin = createAdminClient();
    const { data: currentRow } = await admin
      .from("hotel_settings")
      .select("secret_hints")
      .eq("id", 1)
      .maybeSingle();

    const nextHints: SecretHints = {
      ...((currentRow?.secret_hints as SecretHints) || {}),
    };

    if (params.accessToken?.trim()) {
      await upsertVaultSecret(
        isProd ? "production_access_token" : "sandbox_access_token",
        token,
        `Square ${params.environment} Access Token`
      );
      if (isProd) {
        nextHints.production_access_token_last4 = getLast4Hint(token);
      } else {
        nextHints.sandbox_access_token_last4 = getLast4Hint(token);
      }
    }

    // 4. Save App ID, Location ID, active environment, and hints in hotel_settings
    const updateData: Record<string, unknown> = {
      id: 1,
      square_environment: params.environment,
      secret_hints: nextHints,
      updated_at: new Date().toISOString(),
      updated_by: user.id,
    };

    if (isProd) {
      updateData.square_production_app_id = appId;
      updateData.square_production_location_id = chosenLocation.id;
    } else {
      updateData.square_sandbox_app_id = appId;
      updateData.square_sandbox_location_id = chosenLocation.id;
    }

    const { error: upsertError } = await admin
      .from("hotel_settings")
      .upsert(updateData, { onConflict: "id" });

    if (upsertError) {
      return { success: false, error: upsertError.message };
    }

    revalidateTag(HOTEL_SETTINGS_CACHE_TAG, "max");
    revalidatePath("/admin/setup");
    revalidatePath("/admin/settings");
    revalidatePath("/admin/dashboard");

    return {
      success: true,
      locations,
      selectedLocation: chosenLocation,
      secretHints: nextHints,
    };
  } catch (err) {
    const formatted = formatSquareError(err);
    return { success: false, error: formatted.message };
  }
}

/**
 * 1-Click Auto-Register Square Webhook Subscription via Square Webhooks API!
 * Creates (or updates) the subscription, captures the returned signatureKey automatically,
 * and stores it encrypted in Supabase Vault — zero manual copying in Square Developer Console!
 */
export async function autoRegisterSquareWebhook(params: {
  environment: SquareEnvironmentMode;
  notificationUrl: string;
}) {
  try {
    const user = await requireAdmin();
    const isProd = params.environment === "production";
    const notificationUrl = params.notificationUrl.trim();

    if (!notificationUrl.startsWith("https://")) {
      return {
        success: false,
        error:
          "Square requires an HTTPS webhook URL. Deploy to Vercel or paste your HTTPS tunnel URL (e.g. ngrok / cloudflared).",
      };
    }

    const runtimeConfig = await getServerSquareRuntimeConfig(params.environment);
    if (!runtimeConfig.accessToken) {
      return {
        success: false,
        error: `Connect your Square ${params.environment} Access Token in Step 2 first.`,
      };
    }

    const squareClient = createSquareClientFromCredentials({
      accessToken: runtimeConfig.accessToken,
      environment: params.environment,
    });

    // Check if a subscription for this exact notificationUrl already exists
    let existingSubId: string | null = null;
    try {
      const page = await squareClient.webhooks.subscriptions.list();
      for await (const sub of page) {
        if (sub.notificationUrl === notificationUrl && sub.id) {
          existingSubId = sub.id;
          break;
        }
      }
    } catch {
      // Proceed to create if listing fails
    }

    let subscriptionId = existingSubId ?? "";
    let signatureKey = "";

    if (existingSubId) {
      await squareClient.webhooks.subscriptions.update({
        subscriptionId: existingSubId,
        subscription: {
          name: "LuxeStay Boutique Hotel Payments",
          enabled: true,
          eventTypes: REQUIRED_WEBHOOK_EVENTS,
          notificationUrl,
        },
      });

      const keyRes =
        await squareClient.webhooks.subscriptions.updateSignatureKey({
          subscriptionId: existingSubId,
          idempotencyKey: crypto.randomUUID(),
        });
      signatureKey = keyRes.signatureKey ?? "";
    } else {
      const createRes = await squareClient.webhooks.subscriptions.create({
        idempotencyKey: crypto.randomUUID(),
        subscription: {
          name: "LuxeStay Boutique Hotel Payments",
          enabled: true,
          eventTypes: REQUIRED_WEBHOOK_EVENTS,
          notificationUrl,
        },
      });
      subscriptionId = createRes.subscription?.id ?? "";
      signatureKey = createRes.subscription?.signatureKey ?? "";
    }

    if (!signatureKey) {
      return {
        success: false,
        error:
          "Square created the webhook subscription, but did not return a signature key. Copy it from Square Developer Console if needed.",
      };
    }

    // Store signatureKey encrypted in Supabase Vault
    await upsertVaultSecret(
      isProd
        ? "production_webhook_signature_key"
        : "sandbox_webhook_signature_key",
      signatureKey,
      `Square ${params.environment} Webhook Signature Key`
    );

    const admin = createAdminClient();
    const { data: currentRow } = await admin
      .from("hotel_settings")
      .select("secret_hints")
      .eq("id", 1)
      .maybeSingle();

    const nextHints: SecretHints = {
      ...((currentRow?.secret_hints as SecretHints) || {}),
    };
    if (isProd) {
      nextHints.production_webhook_signature_key_last4 =
        getLast4Hint(signatureKey);
    } else {
      nextHints.sandbox_webhook_signature_key_last4 =
        getLast4Hint(signatureKey);
    }

    const updateData: Record<string, unknown> = {
      id: 1,
      secret_hints: nextHints,
      updated_at: new Date().toISOString(),
      updated_by: user.id,
    };

    if (isProd) {
      updateData.square_production_webhook_url = notificationUrl;
    } else {
      updateData.square_sandbox_webhook_url = notificationUrl;
    }

    await admin
      .from("hotel_settings")
      .upsert(updateData, { onConflict: "id" });

    revalidateTag(HOTEL_SETTINGS_CACHE_TAG, "max");
    revalidatePath("/admin/setup");
    revalidatePath("/admin/settings");

    return {
      success: true,
      subscriptionId,
      notificationUrl,
      eventTypes: REQUIRED_WEBHOOK_EVENTS,
    };
  } catch (err) {
    const formatted = formatSquareError(err);
    return {
      success: false,
      error: formatted.message,
    };
  }
}

/**
 * Sends a real Square test webhook ping to verify HMAC-SHA256 validation live.
 */
export async function sendTestSquareWebhook(params: {
  environment: SquareEnvironmentMode;
  subscriptionId: string;
}) {
  try {
    await requireAdmin();
    const runtimeConfig = await getServerSquareRuntimeConfig(params.environment);
    if (!runtimeConfig.accessToken) {
      return { success: false, error: "Square access token not configured." };
    }

    const squareClient = createSquareClientFromCredentials({
      accessToken: runtimeConfig.accessToken,
      environment: params.environment,
    });

    const testRes = await squareClient.webhooks.subscriptions.test({
      subscriptionId: params.subscriptionId,
      eventType: "payment.updated",
    });

    const statusCode = testRes.subscriptionTestResult?.statusCode ?? 0;
    const passes = statusCode >= 200 && statusCode < 300;

    return {
      success: passes,
      statusCode,
      error: passes
        ? undefined
        : `Webhook endpoint responded with HTTP ${statusCode || "error"}.`,
    };
  } catch (err) {
    const formatted = formatSquareError(err);
    return { success: false, error: formatted.message };
  }
}

/**
 * 1-Click Canadian Province Tax & Currency Preset installer.
 */
export async function applyProvincePresetAction(provinceCode: string) {
  try {
    const user = await requireAdmin();
    const preset = CANADIAN_PROVINCE_TAX_PRESETS[provinceCode];
    if (!preset) {
      return { success: false, error: "Unknown province preset." };
    }

    const admin = createAdminClient();
    const { error } = await admin.from("hotel_settings").upsert(
      {
        id: 1,
        currency: "CAD",
        timezone: preset.timezone,
        tax_and_fee_items: preset.items,
        updated_at: new Date().toISOString(),
        updated_by: user.id,
      },
      { onConflict: "id" }
    );

    if (error) return { success: false, error: error.message };

    revalidateTag(HOTEL_SETTINGS_CACHE_TAG, "max");
    revalidatePath("/admin/setup");
    revalidatePath("/admin/settings");

    return { success: true, label: preset.label };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Could not apply preset.",
    };
  }
}

/**
 * Local development convenience ONLY: writes the 3 Supabase keys to .env.local from /setup GUI.
 * Strictly blocked in production, blocked on non-loopback hosts, rejects newline/quote injection,
 * and refuses to overwrite an already-configured environment.
 */
export async function writeLocalEnvFromSetupGui(params: {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
}) {
  if (process.env.NODE_ENV !== "development") {
    return {
      success: false,
      error:
        "Writing .env.local from the browser is only allowed in local development mode.",
    };
  }

  const reqHeaders = await headers();
  const host = (reqHeaders.get("host") || "").toLowerCase();
  const isLoopback =
    host.startsWith("localhost:") ||
    host === "localhost" ||
    host.startsWith("127.0.0.1:") ||
    host === "127.0.0.1";

  if (!isLoopback) {
    return {
      success: false,
      error: "Local .env.local bootstrap is restricted to localhost only.",
    };
  }

  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
    process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    return {
      success: false,
      error:
        "Supabase environment variables are already configured. Edit .env.local directly to rotate them.",
    };
  }

  const url = params.supabaseUrl.trim();
  const anon = params.supabaseAnonKey.trim();
  const service = params.supabaseServiceRoleKey.trim();

  const unsafeCharsRe = /[\r\n\0"'`\\$\s]/;
  if (
    unsafeCharsRe.test(url) ||
    unsafeCharsRe.test(anon) ||
    unsafeCharsRe.test(service)
  ) {
    return {
      success: false,
      error: "Supabase keys must not contain spaces, quotes, or newline characters.",
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return { success: false, error: "Invalid NEXT_PUBLIC_SUPABASE_URL." };
  }

  if (parsedUrl.protocol !== "https:" || !anon || !service) {
    return {
      success: false,
      error:
        "Please fill in all three Supabase keys (URL must start with https://).",
    };
  }

  const envContent = [
    "# Generated by LuxeStay GUI Setup Wizard",
    `NEXT_PUBLIC_SUPABASE_URL=${parsedUrl.origin}`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${anon}`,
    `SUPABASE_SERVICE_ROLE_KEY=${service}`,
    "",
  ].join("\n");

  await fs.writeFile(path.join(process.cwd(), ".env.local"), envContent, {
    encoding: "utf8",
    mode: 0o600,
  });

  return { success: true };
}
