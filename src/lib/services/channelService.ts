import "server-only";

import crypto from "node:crypto";
import dns from "node:dns/promises";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  isPrivateOrReservedIp,
  parseIcalEvents,
  validateExternalIcalUrl,
} from "@/lib/services/channelUtils";
import type { ChannelConnectionRecord } from "@/lib/types/pms";

const CHANNEL_VAULT_KEYS = {
  ical_hmac_secret: "luxestay_channel_ical_hmac_secret",
  api_key_hash: "luxestay_channel_api_key_hash",
  cron_token_hash: "luxestay_channel_cron_token_hash",
} as const;

const MAX_ICAL_BYTES = 2 * 1024 * 1024; // 2 MB
const FETCH_TIMEOUT_MS = 10_000;

async function readNamedSecret(name: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("read_hotel_secret", {
    p_name: name,
  });
  if (error || typeof data !== "string" || !data) return null;
  return data;
}

async function upsertNamedSecret(
  name: string,
  secret: string,
  description: string
): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.rpc("upsert_hotel_secret", {
    p_name: name,
    p_secret: secret,
    p_description: description,
  });
  if (error) {
    throw new Error(`Failed to store secret in Vault: ${error.message}`);
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

/**
 * Returns the Vault-stored HMAC signing key for per-suite .ics export URLs,
 * generating one automatically on first use.
 */
export async function getOrCreateIcalSigningSecret(): Promise<string> {
  const existing = await readNamedSecret(CHANNEL_VAULT_KEYS.ical_hmac_secret);
  if (existing) return existing;

  const generated = crypto.randomBytes(32).toString("hex");
  await upsertNamedSecret(
    CHANNEL_VAULT_KEYS.ical_hmac_secret,
    generated,
    "LuxeStay iCal export URL HMAC signing key"
  );
  return generated;
}

export async function rotateIcalSigningSecret(): Promise<void> {
  const generated = crypto.randomBytes(32).toString("hex");
  await upsertNamedSecret(
    CHANNEL_VAULT_KEYS.ical_hmac_secret,
    generated,
    "LuxeStay iCal export URL HMAC signing key (rotated)"
  );
}

export async function signRoomIcalToken(roomId: string): Promise<string> {
  const secret = await getOrCreateIcalSigningSecret();
  return crypto
    .createHmac("sha256", secret)
    .update(`ical:room:${roomId}`)
    .digest("hex")
    .slice(0, 32);
}

export async function verifyRoomIcalToken(
  roomId: string,
  providedToken: string | null
): Promise<boolean> {
  if (!providedToken) return false;
  const expected = await signRoomIcalToken(roomId);
  return timingSafeHexEqual(expected, providedToken.trim());
}

/**
 * Generates & stores a new SHA-256 hashed Bearer API key for /api/channels/v1/*.
 * Returns the plaintext key ONCE so the admin can copy it.
 */
export async function rotateChannelApiKey(): Promise<string> {
  const rawKey = `lx_cm_${crypto.randomBytes(24).toString("hex")}`;
  await upsertNamedSecret(
    CHANNEL_VAULT_KEYS.api_key_hash,
    sha256Hex(rawKey),
    "LuxeStay Channel Manager REST API Bearer key (SHA-256 hash)"
  );
  return rawKey;
}

export async function hasChannelApiKey(): Promise<boolean> {
  const hash = await readNamedSecret(CHANNEL_VAULT_KEYS.api_key_hash);
  return Boolean(hash);
}

export async function verifyChannelApiBearer(
  authHeader: string | null
): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  const storedHash = await readNamedSecret(CHANNEL_VAULT_KEYS.api_key_hash);
  if (!storedHash) return false;
  return timingSafeHexEqual(storedHash, sha256Hex(token));
}

/**
 * Generates & stores a new SHA-256 hashed Bearer token for POST /api/channels/sync (cron triggers).
 */
export async function rotateCronSyncToken(): Promise<string> {
  const rawToken = `lx_cron_${crypto.randomBytes(24).toString("hex")}`;
  await upsertNamedSecret(
    CHANNEL_VAULT_KEYS.cron_token_hash,
    sha256Hex(rawToken),
    "LuxeStay scheduled iCal sync cron Bearer token (SHA-256 hash)"
  );
  return rawToken;
}

export async function hasCronSyncToken(): Promise<boolean> {
  const hash = await readNamedSecret(CHANNEL_VAULT_KEYS.cron_token_hash);
  return Boolean(hash);
}

export async function verifyCronSyncBearer(
  authHeader: string | null
): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;

  const envCronSecret = process.env.CRON_SECRET?.trim();
  if (
    envCronSecret &&
    timingSafeHexEqual(sha256Hex(envCronSecret), sha256Hex(token))
  ) {
    return true;
  }

  const storedHash = await readNamedSecret(CHANNEL_VAULT_KEYS.cron_token_hash);
  if (!storedHash) return false;
  return timingSafeHexEqual(storedHash, sha256Hex(token));
}

export async function logChannelEvent(params: {
  channelConnectionId?: string | null;
  direction: "import" | "export" | "webhook" | "api";
  status: "success" | "warning" | "error";
  eventsProcessed?: number;
  blocksCreated?: number;
  blocksRemoved?: number;
  message: string;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin.from("channel_sync_logs").insert({
      channel_connection_id: params.channelConnectionId ?? null,
      direction: params.direction,
      status: params.status,
      events_processed: params.eventsProcessed ?? 0,
      blocks_created: params.blocksCreated ?? 0,
      blocks_removed: params.blocksRemoved ?? 0,
      message: params.message.slice(0, 500),
    });
  } catch (err) {
    console.warn("logChannelEvent skipped:", err);
  }
}

/**
 * SSRF-hardened outbound iCal fetcher:
 * 1. Validates HTTPS URL & rejects local/private hostnames.
 * 2. Resolves DNS and ensures EVERY returned IP is a public unicast address.
 * 3. Disables redirects (`redirect: "error"`) so redirects cannot hop to internal IPs.
 * 4. Enforces a 10s timeout and 2 MB body cap.
 */
async function fetchExternalIcalSafely(rawUrl: string): Promise<string> {
  const validated = validateExternalIcalUrl(rawUrl);
  if (!validated.ok) {
    throw new Error(validated.error);
  }

  const hostname = validated.url.hostname.replace(/^\[|\]$/g, "");
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname '${hostname}'.`);
  }

  if (!records || records.length === 0) {
    throw new Error(`Hostname '${hostname}' did not resolve to an IP address.`);
  }

  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error(
        `Blocked outbound sync: '${hostname}' resolved to a private or reserved IP address.`
      );
    }
  }

  const res = await fetch(validated.url.toString(), {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      Accept: "text/calendar, text/plain;q=0.9",
      "User-Agent": "LuxeStay-PMS-iCalSync/1.0",
    },
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`External iCal feed responded with HTTP ${res.status}.`);
  }

  const contentLength = Number(res.headers.get("content-length") || 0);
  if (contentLength > MAX_ICAL_BYTES) {
    throw new Error("External iCal feed exceeds 2 MB safety limit.");
  }

  const reader = res.body?.getReader();
  if (!reader) {
    return await res.text();
  }

  const chunks: Uint8Array[] = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      received += value.byteLength;
      if (received > MAX_ICAL_BYTES) {
        await reader.cancel();
        throw new Error("External iCal feed exceeded 2 MB safety limit.");
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(chunks).toString("utf8");
}

export interface SyncRunResult {
  connectionId: string;
  success: boolean;
  eventsProcessed: number;
  blocksCreated: number;
  blocksRemoved: number;
  message: string;
}

/**
 * Syncs a single inbound iCalendar (.ics) connection into `room_blocks` (`block_type = 'ota_sync'`).
 */
export async function syncSingleIcalConnection(
  connectionId: string
): Promise<SyncRunResult> {
  const admin = createAdminClient();
  const { data: connRow, error: connErr } = await admin
    .from("channel_connections")
    .select("*")
    .eq("id", connectionId)
    .single();

  if (connErr || !connRow) {
    return {
      connectionId,
      success: false,
      eventsProcessed: 0,
      blocksCreated: 0,
      blocksRemoved: 0,
      message: "Channel connection not found.",
    };
  }

  const conn = connRow as ChannelConnectionRecord;
  if (!conn.room_id || !conn.ical_import_url) {
    return {
      connectionId,
      success: false,
      eventsProcessed: 0,
      blocksCreated: 0,
      blocksRemoved: 0,
      message: "Connection has no suite or inbound .ics URL configured.",
    };
  }

  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);

  try {
    const rawIcs = await fetchExternalIcalSafely(conn.ical_import_url);
    const parsedEvents = parseIcalEvents(rawIcs).filter(
      (ev) => ev.endDate >= todayIso
    );

    const { data: existingRows } = await admin
      .from("room_blocks")
      .select("id, external_uid, start_date, end_date, reason")
      .eq("channel_connection_id", conn.id)
      .eq("block_type", "ota_sync");

    const existingList = (existingRows ?? []) as Array<{
      id: string;
      external_uid: string | null;
      start_date: string;
      end_date: string;
      reason: string;
    }>;

    const existingByUid = new Map<string, (typeof existingList)[number]>();
    for (const row of existingList) {
      if (row.external_uid) existingByUid.set(row.external_uid, row);
    }

    const incomingUids = new Set(parsedEvents.map((e) => e.uid));
    let blocksCreated = 0;
    let blocksRemoved = 0;

    // Insert or update incoming events
    for (const ev of parsedEvents) {
      const reason = `${conn.display_name}: ${ev.summary}`.slice(0, 220);
      const existing = existingByUid.get(ev.uid);
      if (existing) {
        if (
          existing.start_date.slice(0, 10) !== ev.startDate ||
          existing.end_date.slice(0, 10) !== ev.endDate ||
          existing.reason !== reason
        ) {
          await admin
            .from("room_blocks")
            .update({
              start_date: ev.startDate,
              end_date: ev.endDate,
              reason,
            })
            .eq("id", existing.id);
        }
      } else {
        const { error: insErr } = await admin.from("room_blocks").insert({
          room_id: conn.room_id,
          start_date: ev.startDate,
          end_date: ev.endDate,
          block_type: "ota_sync",
          reason,
          channel_connection_id: conn.id,
          external_uid: ev.uid,
          created_by: null,
        });
        if (!insErr) blocksCreated++;
      }
    }

    // Remove blocks whose UID disappeared from the remote .ics feed
    for (const row of existingList) {
      if (row.external_uid && !incomingUids.has(row.external_uid)) {
        const { error: delErr } = await admin
          .from("room_blocks")
          .delete()
          .eq("id", row.id);
        if (!delErr) blocksRemoved++;
      }
    }

    const msg = `Synced ${parsedEvents.length} active OTA event(s): +${blocksCreated} added, -${blocksRemoved} removed.`;
    await admin
      .from("channel_connections")
      .update({
        last_synced_at: nowIso,
        last_sync_status: "success",
        last_sync_error: null,
        updated_at: nowIso,
      })
      .eq("id", conn.id);

    await logChannelEvent({
      channelConnectionId: conn.id,
      direction: "import",
      status: "success",
      eventsProcessed: parsedEvents.length,
      blocksCreated,
      blocksRemoved,
      message: msg,
    });

    return {
      connectionId: conn.id,
      success: true,
      eventsProcessed: parsedEvents.length,
      blocksCreated,
      blocksRemoved,
      message: msg,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : "Failed to sync external .ics feed.";

    await admin
      .from("channel_connections")
      .update({
        last_synced_at: nowIso,
        last_sync_status: "error",
        last_sync_error: errMsg,
        updated_at: nowIso,
      })
      .eq("id", conn.id);

    await logChannelEvent({
      channelConnectionId: conn.id,
      direction: "import",
      status: "error",
      message: errMsg,
    });

    return {
      connectionId: conn.id,
      success: false,
      eventsProcessed: 0,
      blocksCreated: 0,
      blocksRemoved: 0,
      message: errMsg,
    };
  }
}

export async function syncAllEnabledIcalConnections(): Promise<SyncRunResult[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("channel_connections")
    .select("id, ical_import_url")
    .eq("is_enabled", true);

  const eligible = (data ?? []).filter(
    (row) => typeof row.ical_import_url === "string" && row.ical_import_url.trim().length > 0
  );

  const results: SyncRunResult[] = [];
  for (const row of eligible) {
    results.push(await syncSingleIcalConnection(String(row.id)));
  }
  return results;
}
