import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import {
  hasChannelApiKey,
  hasCronSyncToken,
  signRoomIcalToken,
} from "@/lib/services/channelService";
import AdminChannelsClient from "@/components/admin/AdminChannelsClient";
import type {
  ChannelConnectionRecord,
  ChannelSyncLogRecord,
} from "@/lib/types/pms";

export const dynamic = "force-dynamic";

async function resolveDisplayOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("host") || "localhost:3000";
  const proto = host.startsWith("localhost") || host.startsWith("127.0.0.1")
    ? "http"
    : "https";
  return `${proto}://${host}`;
}

export default async function AdminChannelsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/channels");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  const admin = createAdminClient();
  const [roomsRes, connRes, logsRes, settings, apiKeyReady, cronTokenReady, origin] =
    await Promise.all([
      admin
        .from("rooms")
        .select("id, name, category, price_per_night")
        .order("created_at", { ascending: false }),
      admin
        .from("channel_connections")
        .select("*")
        .order("created_at", { ascending: false }),
      admin
        .from("channel_sync_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50),
      getPublicHotelSettings(),
      hasChannelApiKey(),
      hasCronSyncToken(),
      resolveDisplayOrigin(),
    ]);

  const rooms = (
    (roomsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    category: String(r.category ?? "Luxury"),
    price_per_night: Number(r.price_per_night ?? 0),
  }));

  const icalTokens: Record<string, string> = {};
  for (const r of rooms) {
    icalTokens[r.id] = await signRoomIcalToken(r.id);
  }

  const connections: ChannelConnectionRecord[] = connRes.error
    ? []
    : ((connRes.data ?? []) as ChannelConnectionRecord[]);

  const logs: ChannelSyncLogRecord[] = logsRes.error
    ? []
    : ((logsRes.data ?? []) as ChannelSyncLogRecord[]);

  return (
    <AdminChannelsClient
      rooms={rooms}
      initialIcalTokens={icalTokens}
      initialConnections={connections}
      initialLogs={logs}
      initialApiKeyReady={apiKeyReady}
      initialCronTokenReady={cronTokenReady}
      origin={origin}
      hotelName={settings.hotel_name}
    />
  );
}
