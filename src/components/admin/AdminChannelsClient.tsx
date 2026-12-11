"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Activity,
  CalendarSync,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  createChannelConnection,
  deleteChannelConnection,
  generateChannelApiKeyAction,
  generateCronSyncTokenAction,
  rotateIcalSigningKeyAction,
  toggleChannelConnection,
  triggerChannelSyncNow,
  triggerSyncAllChannels,
} from "@/lib/services/adminChannelsAction";
import type {
  ChannelConnectionRecord,
  ChannelProvider,
  ChannelSyncLogRecord,
} from "@/lib/types/pms";

type TabKey = "ical" | "google" | "api" | "logs";

interface ChannelRoomSummary {
  id: string;
  name: string;
  category: string;
  price_per_night: number;
}

const PROVIDER_LABELS: Record<ChannelProvider, string> = {
  airbnb: "Airbnb",
  booking_com: "Booking.com",
  expedia: "Expedia",
  vrbo: "VRBO",
  google_hotels: "Google Hotels",
  custom_ical: "Custom iCal (.ics)",
  channel_api: "Channel Manager API",
};

export default function AdminChannelsClient({
  rooms,
  initialIcalTokens,
  initialConnections,
  initialLogs,
  initialApiKeyReady,
  initialCronTokenReady,
  origin,
  hotelName,
}: {
  rooms: ChannelRoomSummary[];
  initialIcalTokens: Record<string, string>;
  initialConnections: ChannelConnectionRecord[];
  initialLogs: ChannelSyncLogRecord[];
  initialApiKeyReady: boolean;
  initialCronTokenReady: boolean;
  origin: string;
  hotelName: string;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>("ical");
  const [icalTokens, setIcalTokens] =
    useState<Record<string, string>>(initialIcalTokens);
  const [connections, setConnections] =
    useState<ChannelConnectionRecord[]>(initialConnections);

  // New inbound iCal connection form
  const [newRoomId, setNewRoomId] = useState(rooms[0]?.id ?? "");
  const [newProvider, setNewProvider] = useState<ChannelProvider>("airbnb");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newImportUrl, setNewImportUrl] = useState("");
  const [creatingConn, setCreatingConn] = useState(false);

  // Sync & rotate busy states
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [rotatingIcal, setRotatingIcal] = useState(false);

  // Vault API / Cron keys state
  const [apiKeyReady, setApiKeyReady] = useState(initialApiKeyReady);
  const [cronTokenReady, setCronTokenReady] = useState(initialCronTokenReady);
  const [freshApiKey, setFreshApiKey] = useState<string | null>(null);
  const [freshCronToken, setFreshCronToken] = useState<string | null>(null);
  const [rotatingApiKey, setRotatingApiKey] = useState(false);
  const [rotatingCron, setRotatingCron] = useState(false);

  // XML live preview modal
  const [previewTitle, setPreviewTitle] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);

  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  const copyText = async (value: string, label: string) => {
    await navigator.clipboard.writeText(value).catch(() => {});
    toast.success(`${label} copied to clipboard.`);
  };

  const handleCreateConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setCreatingConn(true);
      const displayName =
        newDisplayName.trim() ||
        `${PROVIDER_LABELS[newProvider]} — ${roomMap.get(newRoomId)?.name ?? "Suite"}`;

      const res = await createChannelConnection({
        room_id: newRoomId,
        provider: newProvider,
        display_name: displayName,
        ical_import_url: newImportUrl,
      });

      if (!res.success || !res.connection) {
        toast.error(res.error || "Could not add OTA feed.");
        return;
      }

      setConnections((prev) => [
        res.connection as ChannelConnectionRecord,
        ...prev,
      ]);
      setNewDisplayName("");
      setNewImportUrl("");
      toast.success("Inbound OTA .ics feed added! Click Sync Now to import.");
      router.refresh();
    } finally {
      setCreatingConn(false);
    }
  };

  const handleSyncSingle = async (conn: ChannelConnectionRecord) => {
    try {
      setSyncingId(conn.id);
      const res = await triggerChannelSyncNow(conn.id);
      const nowIso = new Date().toISOString();
      setConnections((prev) =>
        prev.map((c) =>
          c.id === conn.id
            ? {
                ...c,
                last_synced_at: nowIso,
                last_sync_status: res.success ? "success" : "error",
                last_sync_error: res.success ? null : res.message,
              }
            : c
        )
      );
      if (res.success) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
      router.refresh();
    } finally {
      setSyncingId(null);
    }
  };

  const handleSyncAll = async () => {
    try {
      setSyncingAll(true);
      const res = await triggerSyncAllChannels();
      if (!res.success) {
        toast.error(res.error || "Bulk sync failed.");
        return;
      }
      const okCount = res.results.filter((r) => r.success).length;
      const failCount = res.results.length - okCount;
      toast.success(
        `Synced ${okCount} channel(s)${failCount > 0 ? ` (${failCount} error)` : ""}.`
      );
      router.refresh();
    } finally {
      setSyncingAll(false);
    }
  };

  const handleToggleEnabled = async (conn: ChannelConnectionRecord) => {
    const next = !conn.is_enabled;
    const res = await toggleChannelConnection({
      connectionId: conn.id,
      isEnabled: next,
    });
    if (!res.success) {
      toast.error(res.error || "Could not toggle connection.");
      return;
    }
    setConnections((prev) =>
      prev.map((c) => (c.id === conn.id ? { ...c, is_enabled: next } : c))
    );
    toast.success(`${conn.display_name} ${next ? "enabled" : "paused"}.`);
  };

  const handleDeleteConnection = async (conn: ChannelConnectionRecord) => {
    if (
      !confirm(
        `Remove "${conn.display_name}" and clear its imported OTA blackout blocks?`
      )
    ) {
      return;
    }
    const res = await deleteChannelConnection(conn.id);
    if (!res.success) {
      toast.error(res.error || "Could not delete connection.");
      return;
    }
    setConnections((prev) => prev.filter((c) => c.id !== conn.id));
    toast.success("Channel connection removed.");
    router.refresh();
  };

  const handleRotateIcalKey = async () => {
    if (
      !confirm(
        "Rotate the iCal signing secret? Existing export URLs pasted into Airbnb/Booking.com will need to be updated with the new URLs."
      )
    ) {
      return;
    }
    try {
      setRotatingIcal(true);
      const res = await rotateIcalSigningKeyAction(rooms.map((r) => r.id));
      if (!res.success || !res.tokens) {
        toast.error(res.error || "Could not rotate iCal signing key.");
        return;
      }
      setIcalTokens(res.tokens);
      toast.success("Rotated iCal signing key and refreshed all export URLs.");
    } finally {
      setRotatingIcal(false);
    }
  };

  const handleRotateApiKey = async () => {
    try {
      setRotatingApiKey(true);
      const res = await generateChannelApiKeyAction();
      if (!res.success || !res.plaintextKey) {
        toast.error(res.error || "Could not generate API key.");
        return;
      }
      setFreshApiKey(res.plaintextKey);
      setApiKeyReady(true);
      toast.success("New Channel Manager API key saved in Vault!");
    } finally {
      setRotatingApiKey(false);
    }
  };

  const handleRotateCronToken = async () => {
    try {
      setRotatingCron(true);
      const res = await generateCronSyncTokenAction();
      if (!res.success || !res.plaintextToken) {
        toast.error(res.error || "Could not generate cron token.");
        return;
      }
      setFreshCronToken(res.plaintextToken);
      setCronTokenReady(true);
      toast.success("New Cron Sync Bearer token saved in Vault!");
    } finally {
      setRotatingCron(false);
    }
  };

  const openFeedPreview = async (title: string, path: string) => {
    try {
      setPreviewTitle(title);
      setPreviewContent("");
      setLoadingPreview(true);
      const res = await fetch(path, { cache: "no-store" });
      const text = await res.text();
      setPreviewContent(text);
    } catch {
      setPreviewContent("Failed to fetch live feed preview.");
    } finally {
      setLoadingPreview(false);
    }
  };

  const googleHotelListUrl = `${origin}/api/channels/google/hotel-list.xml`;
  const googleAriUrl = `${origin}/api/channels/google/availability.xml?days=90`;
  const sampleRoomId = rooms[0]?.id ?? "<ROOM_UUID>";
  const googlePosTemplate = `${origin}/rooms/${sampleRoomId}?checkin=(CHECKINDAY)&checkout=(CHECKOUTDAY)&source=google_hotels`;

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-amber-600 mb-1">
            <Globe className="h-5 w-5" />
            <span className="text-[11px] font-black uppercase tracking-widest">
              Distribution &amp; OTA Connectivity
            </span>
          </div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">
            Channel Manager &amp; Google Hotel Connector
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Sync availability two-way with Airbnb, Booking.com, Expedia, VRBO,
            Google Hotels, and external channel managers—with zero extra env
            vars.
          </p>
        </div>

        <Button
          type="button"
          onClick={handleSyncAll}
          disabled={syncingAll || connections.length === 0}
          className="rounded-2xl bg-slate-900 hover:bg-amber-600 text-white font-bold px-5 py-5 shadow-md self-start"
        >
          {syncingAll ? (
            <Loader2 className="h-4 w-4 animate-spin mr-2" />
          ) : (
            <RefreshCw className="h-4 w-4 mr-2" />
          )}
          Sync All Inbound Feeds
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            { id: "ical", label: "iCalendar (.ics) Sync", icon: CalendarSync },
            { id: "google", label: "Google Hotel Center", icon: Globe },
            { id: "api", label: "Channel REST API & Cron", icon: Code2 },
            {
              id: "logs",
              label: `Sync Logs (${initialLogs.length})`,
              icon: Activity,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-2 transition-all ${
                active
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: TWO-WAY ICALENDAR SYNC */}
      {activeTab === "ical" && (
        <div className="space-y-6">
          {/* Outbound Signed Export Feeds */}
          <section className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  1. Outbound Suite Export Feeds (LuxeStay → OTAs)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Paste each suite&apos;s signed `.ics` URL into Airbnb,
                  Booking.com, Expedia, or VRBO so direct bookings &amp;
                  maintenance blocks automatically close dates there. Contains
                  zero guest PII.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={rotatingIcal}
                onClick={handleRotateIcalKey}
                className="rounded-xl text-xs font-bold"
              >
                {rotatingIcal ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5 mr-1.5" />
                )}
                Rotate Signing Secret
              </Button>
            </div>

            <div className="divide-y divide-slate-100">
              {rooms.map((room) => {
                const token = icalTokens[room.id] || "";
                const relPath = `/api/channels/ical/${room.id}?token=${token}`;
                const fullUrl = `${origin}${relPath}`;
                return (
                  <div
                    key={room.id}
                    className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {room.name}
                      </p>
                      <p className="text-[11px] font-mono text-slate-400 break-all">
                        {fullUrl}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          openFeedPreview(`${room.name} — .ics Feed`, relPath)
                        }
                        className="rounded-xl text-xs font-bold"
                      >
                        <Eye className="h-3.5 w-3.5 mr-1.5" />
                        Preview
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          copyText(fullUrl, `${room.name} .ics export URL`)
                        }
                        className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white text-xs font-bold"
                      >
                        <Copy className="h-3.5 w-3.5 mr-1.5" />
                        Copy .ics URL
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Inbound OTA Feeds */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleCreateConnection}
              className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4 h-fit"
            >
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  2. Import External OTA Calendar
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Paste an HTTPS `.ics` calendar export URL from Airbnb,
                  Booking.com, Expedia, or VRBO. Protected by strict SSRF &amp;
                  DNS IP filtering.
                </p>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    Target Suite
                  </label>
                  <select
                    value={newRoomId}
                    onChange={(e) => setNewRoomId(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                  >
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    OTA Provider
                  </label>
                  <select
                    value={newProvider}
                    onChange={(e) =>
                      setNewProvider(e.target.value as ChannelProvider)
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                  >
                    <option value="airbnb">Airbnb</option>
                    <option value="booking_com">Booking.com</option>
                    <option value="expedia">Expedia</option>
                    <option value="vrbo">VRBO</option>
                    <option value="custom_ical">Custom iCal (.ics)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    Connection Label (optional)
                  </label>
                  <input
                    type="text"
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder="e.g., Airbnb — Harbour Suite"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    Inbound HTTPS .ics Feed URL *
                  </label>
                  <input
                    type="url"
                    required
                    value={newImportUrl}
                    onChange={(e) => setNewImportUrl(e.target.value)}
                    placeholder="https://www.airbnb.ca/calendar/ical/..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono"
                  />
                </div>
              </div>

              <Button
                type="submit"
                disabled={creatingConn}
                className="w-full rounded-xl bg-slate-900 hover:bg-amber-600 text-white font-bold py-5"
              >
                {creatingConn ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <Plus className="h-4 w-4 mr-2" />
                )}
                Add Inbound OTA Feed
              </Button>
            </form>

            <section className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  Connected Inbound Feeds ({connections.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Imported events appear as cyan OTA Sync blocks on{" "}
                  <strong className="text-slate-700">/admin/calendar</strong>{" "}
                  and block direct checkout immediately.
                </p>
              </div>

              {connections.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                  No inbound OTA feeds linked yet. Add an Airbnb, Booking.com,
                  Expedia, or VRBO `.ics` URL on the left.
                </div>
              ) : (
                <div className="space-y-3">
                  {connections.map((conn) => {
                    const room = conn.room_id
                      ? roomMap.get(conn.room_id)
                      : null;
                    const busy = syncingId === conn.id;

                    return (
                      <div
                        key={conn.id}
                        className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-black text-slate-900">
                                {conn.display_name}
                              </span>
                              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                                {PROVIDER_LABELS[conn.provider] ?? conn.provider}
                              </span>
                              <span
                                className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                  conn.last_sync_status === "success"
                                    ? "bg-emerald-100 text-emerald-700"
                                    : conn.last_sync_status === "error"
                                      ? "bg-red-100 text-red-700"
                                      : "bg-slate-100 text-slate-500"
                                }`}
                              >
                                {conn.last_sync_status}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Suite:{" "}
                              <strong className="text-slate-700">
                                {room?.name ?? "Property-wide"}
                              </strong>
                              {conn.last_synced_at
                                ? ` · Last synced ${new Date(conn.last_synced_at).toLocaleString()}`
                                : " · Never synced"}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              disabled={busy}
                              onClick={() => handleSyncSingle(conn)}
                              className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white text-xs font-bold"
                            >
                              {busy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5 mr-1" />
                              )}
                              Sync Now
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleToggleEnabled(conn)}
                              className="rounded-xl text-xs font-bold"
                            >
                              {conn.is_enabled ? "Pause" : "Resume"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleDeleteConnection(conn)}
                              className="rounded-xl border-red-200 text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        <p className="text-[11px] font-mono text-slate-400 truncate">
                          {conn.ical_import_url}
                        </p>

                        {conn.last_sync_error && (
                          <p className="text-xs font-semibold text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
                            {conn.last_sync_error}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: GOOGLE HOTEL CENTER CONNECTOR */}
      {activeTab === "google" && (
        <div className="space-y-6">
          <section className="bg-white rounded-3xl border border-slate-200 p-6 md:p-8 shadow-sm space-y-6">
            <div>
              <h2 className="text-lg font-black text-slate-900">
                Google Hotel Center XML Feeds &amp; Free Booking Links
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Submit these live XML endpoints in Google Hotel Center to
                publish {hotelName}&apos;s CAD rates, BC taxes, and direct
                availability on Google Search &amp; Google Maps.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Property List Feed */}
              <div className="p-5 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
                <p className="text-xs font-black uppercase tracking-wider text-amber-700">
                  1. Hotel List XML Feed
                </p>
                <p className="text-xs text-slate-600">
                  Dynamic property listing metadata synced from{" "}
                  <strong>/admin/settings</strong> (brand name, Vancouver BC
                  address, phone, tagline).
                </p>
                <code className="block text-[11px] font-mono bg-white border border-slate-200 rounded-xl p-3 break-all text-slate-800">
                  {googleHotelListUrl}
                </code>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      openFeedPreview(
                        "Google Hotel List XML",
                        "/api/channels/google/hotel-list.xml"
                      )
                    }
                    className="rounded-xl text-xs font-bold"
                  >
                    <Eye className="h-3.5 w-3.5 mr-1.5" />
                    Preview XML
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      copyText(googleHotelListUrl, "Google Hotel List XML URL")
                    }
                    className="rounded-xl bg-slate-900 text-white text-xs font-bold"
                  >
                    <Copy className="h-3.5 w-3.5 mr-1.5" />
                    Copy URL
                  </Button>
                </div>
              </div>

              {/* Live ARI Feed */}
              <div className="p-5 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
                <p className="text-xs font-black uppercase tracking-wider text-blue-700">
                  2. Live Pricing &amp; Availability (ARI) XML Feed
                </p>
                <p className="text-xs text-slate-600">
                  Per-suite daily inventory (0 or 1), CAD base rate, and
                  computed BC tax split over a 90-day rolling horizon
                  (`?days=1..365`).
                </p>
                <code className="block text-[11px] font-mono bg-white border border-slate-200 rounded-xl p-3 break-all text-slate-800">
                  {googleAriUrl}
                </code>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      openFeedPreview(
                        "Google ARI Availability XML (Next 7 Days Sample)",
                        "/api/channels/google/availability.xml?days=7"
                      )
                    }
                    className="rounded-xl text-xs font-bold"
                  >
                    <Eye className="h-3.5 w-3.5 mr-1.5" />
                    Preview XML
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      copyText(googleAriUrl, "Google ARI XML URL")
                    }
                    className="rounded-xl bg-slate-900 text-white text-xs font-bold"
                  >
                    <Copy className="h-3.5 w-3.5 mr-1.5" />
                    Copy URL
                  </Button>
                </div>
              </div>
            </div>

            {/* Free Booking Links Point-of-Sale URL Template */}
            <div className="p-5 rounded-2xl border border-emerald-200 bg-emerald-50/50 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <p className="text-xs font-black uppercase tracking-wider text-emerald-800">
                  3. Google Free Booking Links — Point-of-Sale URL Template
                </p>
                <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  Auto-Attributes to Google Hotels in /admin/reports
                </span>
              </div>
              <p className="text-xs text-slate-600">
                When guests click your Free Booking Link on Google, their
                selected dates automatically pre-fill on checkout and the
                completed reservation is attributed to{" "}
                <strong>Google Hotels</strong>.
              </p>
              <code className="block text-[11px] font-mono bg-white border border-emerald-200 rounded-xl p-3 break-all text-slate-800">
                {googlePosTemplate}
              </code>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    copyText(googlePosTemplate, "Google Point-of-Sale template")
                  }
                  className="rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                >
                  <Copy className="h-3.5 w-3.5 mr-1.5" />
                  Copy Landing Template
                </Button>
                {rooms[0] && (
                  <a
                    href={`/rooms/${rooms[0].id}?source=google_hotels`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-emerald-200 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    Test Landing Link <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: CHANNEL MANAGER REST API & CRON */}
      {activeTab === "api" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Channel Manager API Key Card */}
            <section className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-black text-slate-900">
                    Channel Manager REST API Key
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Used by Channex, Beds24, SiteMinder, or custom bridges to
                    read availability and push OTA bookings into{" "}
                    <code>/api/channels/v1/*</code>. Stored as a SHA-256 hash in
                    Vault.
                  </p>
                </div>
                <span
                  className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full shrink-0 ${
                    apiKeyReady
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {apiKeyReady ? "Configured" : "Not Generated"}
                </span>
              </div>

              {freshApiKey && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 space-y-2">
                  <p className="text-[11px] font-black uppercase text-amber-800 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" />
                    Copy Now — Shown Only Once
                  </p>
                  <code className="block text-xs font-mono bg-white border border-amber-200 rounded-xl p-2.5 break-all text-slate-900">
                    {freshApiKey}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      copyText(freshApiKey, "Channel Manager API key")
                    }
                    className="rounded-xl bg-slate-900 text-white text-xs font-bold"
                  >
                    <Copy className="h-3.5 w-3.5 mr-1.5" />
                    Copy Bearer Key
                  </Button>
                </div>
              )}

              <Button
                type="button"
                disabled={rotatingApiKey}
                onClick={handleRotateApiKey}
                className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white font-bold"
              >
                {rotatingApiKey ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <KeyRound className="h-4 w-4 mr-2" />
                )}
                {apiKeyReady ? "Rotate API Key" : "Generate API Key"}
              </Button>
            </section>

            {/* Scheduled Cron Token Card */}
            <section className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-black text-slate-900">
                    Scheduled Sync Cron Token
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Use this Bearer token in a Vercel Cron job or Fedora systemd
                    timer every 15 minutes to call{" "}
                    <code>POST /api/channels/sync</code> and refresh all inbound
                    `.ics` feeds automatically.
                  </p>
                </div>
                <span
                  className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full shrink-0 ${
                    cronTokenReady
                      ? "bg-emerald-100 text-emerald-700"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {cronTokenReady ? "Configured" : "Not Generated"}
                </span>
              </div>

              {freshCronToken && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 space-y-2">
                  <p className="text-[11px] font-black uppercase text-amber-800 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4" />
                    Copy Now — Shown Only Once
                  </p>
                  <code className="block text-xs font-mono bg-white border border-amber-200 rounded-xl p-2.5 break-all text-slate-900">
                    {freshCronToken}
                  </code>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      copyText(freshCronToken, "Scheduled cron sync token")
                    }
                    className="rounded-xl bg-slate-900 text-white text-xs font-bold"
                  >
                    <Copy className="h-3.5 w-3.5 mr-1.5" />
                    Copy Cron Token
                  </Button>
                </div>
              )}

              <Button
                type="button"
                disabled={rotatingCron}
                onClick={handleRotateCronToken}
                className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white font-bold"
              >
                {rotatingCron ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <KeyRound className="h-4 w-4 mr-2" />
                )}
                {cronTokenReady ? "Rotate Cron Token" : "Generate Cron Token"}
              </Button>
            </section>
          </div>

          {/* API Reference Examples */}
          <section className="bg-slate-950 text-slate-100 rounded-3xl p-6 md:p-8 space-y-5">
            <h3 className="text-base font-black text-amber-400 uppercase tracking-wider">
              Channel Manager REST API v1 — Quick Reference
            </h3>

            <div className="space-y-4 text-xs font-mono">
              <div className="space-y-1.5">
                <p className="text-slate-400 font-sans font-bold">
                  1. Pull Live Availability &amp; CAD Rates
                </p>
                <pre className="bg-slate-900 border border-slate-800 rounded-2xl p-4 overflow-x-auto text-emerald-300">
{`curl -H "Authorization: Bearer ${freshApiKey || "<YOUR_API_KEY>"}" \\
  "${origin}/api/channels/v1/availability"`}
                </pre>
              </div>

              <div className="space-y-1.5">
                <p className="text-slate-400 font-sans font-bold">
                  2. Push an Idempotent OTA Reservation (Returns 409 on Overlap)
                </p>
                <pre className="bg-slate-900 border border-slate-800 rounded-2xl p-4 overflow-x-auto text-amber-200">
{`curl -X POST "${origin}/api/channels/v1/bookings" \\
  -H "Authorization: Bearer ${freshApiKey || "<YOUR_API_KEY>"}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "room_id": "${sampleRoomId}",
    "check_in": "2026-12-20",
    "check_out": "2026-12-23",
    "external_reservation_id": "BDC-992841",
    "source_code": "booking_com",
    "guest_name": "Jordan Taylor",
    "guest_email": "jordan@example.ca"
  }'`}
                </pre>
              </div>

              <div className="space-y-1.5">
                <p className="text-slate-400 font-sans font-bold">
                  3. Cancel or Modify an OTA Reservation
                </p>
                <pre className="bg-slate-900 border border-slate-800 rounded-2xl p-4 overflow-x-auto text-sky-300">
{`curl -X PATCH "${origin}/api/channels/v1/bookings/BDC-992841" \\
  -H "Authorization: Bearer ${freshApiKey || "<YOUR_API_KEY>"}" \\
  -H "Content-Type: application/json" \\
  -d '{"status": "cancelled", "cancellation_reason": "Guest cancelled on Booking.com"}'`}
                </pre>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: SYNC ACTIVITY LOGS */}
      {activeTab === "logs" && (
        <section className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-black text-slate-900">
                Channel Sync &amp; API Activity Log
              </h2>
              <p className="text-xs text-slate-500">
                Most recent 50 inbound iCal syncs and Channel Manager API
                events.
              </p>
            </div>
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          </div>

          {initialLogs.length === 0 ? (
            <div className="p-14 text-center text-sm text-slate-400">
              No sync events recorded yet. Run an inbound `.ics` sync or push a
              booking via `/api/channels/v1/bookings`.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-xs">
                <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-6 py-3.5 text-left">Timestamp</th>
                    <th className="px-4 py-3.5 text-left">Direction</th>
                    <th className="px-4 py-3.5 text-left">Status</th>
                    <th className="px-4 py-3.5 text-right">Events / Blocks</th>
                    <th className="px-6 py-3.5 text-left">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {initialLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3.5 font-mono text-slate-500 whitespace-nowrap">
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-3.5 font-bold uppercase text-slate-700">
                        {log.direction}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-full font-black uppercase text-[10px] ${
                            log.status === "success"
                              ? "bg-emerald-100 text-emerald-700"
                              : log.status === "warning"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-red-100 text-red-700"
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-slate-600 whitespace-nowrap">
                        {log.events_processed} ev · +{log.blocks_created}/-
                        {log.blocks_removed}
                      </td>
                      <td className="px-6 py-3.5 text-slate-700">
                        {log.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Live Feed Preview Modal */}
      {previewTitle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-3xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900">
                {previewTitle}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewTitle(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-5 bg-slate-950 text-emerald-300 font-mono text-xs">
              {loadingPreview ? (
                <div className="flex items-center gap-2 text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading live feed...
                </div>
              ) : (
                <pre className="whitespace-pre-wrap break-all">
                  {previewContent}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
