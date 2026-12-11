"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Copy,
  Database,
  ExternalLink,
  KeyRound,
  Loader2,
  MapPin,
  Play,
  RefreshCw,
  Rocket,
  Sparkles,
  Webhook,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  applyProvincePresetAction,
  autoRegisterSquareWebhook,
  getSetupDiagnostics,
  oneClickConnectSquare,
  runMigrationFromGui,
  sendTestSquareWebhook,
  type SetupDiagnostics,
} from "@/lib/services/setupAction";
import {
  CANADIAN_PROVINCE_TAX_PRESETS,
  type PublicHotelSettings,
  type SquareEnvironmentMode,
} from "@/lib/types/payments";

interface SetupWizardClientProps {
  initialDiagnostics: SetupDiagnostics;
  initialSettings: PublicHotelSettings;
  defaultOrigin: string;
}

export default function SetupWizardClient({
  initialDiagnostics,
  initialSettings,
  defaultOrigin,
}: SetupWizardClientProps) {
  const [diag, setDiag] = useState<SetupDiagnostics>(initialDiagnostics);
  const [refreshing, setRefreshing] = useState(false);

  // Step 1: 1-click DB Migration
  const [dbUri, setDbUri] = useState("");
  const [runningMigration, setRunningMigration] = useState(false);
  const [showManualSql, setShowManualSql] = useState(false);

  // Step 2: 1-click Square Connect
  const [envMode, setEnvMode] = useState<SquareEnvironmentMode>(
    initialSettings.square_environment
  );
  const [appId, setAppId] = useState(
    initialSettings.square_environment === "production"
      ? initialSettings.square_production_app_id
      : initialSettings.square_sandbox_app_id
  );
  const [accessToken, setAccessToken] = useState("");
  const [selectedLocationId, setSelectedLocationId] = useState(
    initialSettings.square_environment === "production"
      ? initialSettings.square_production_location_id
      : initialSettings.square_sandbox_location_id
  );
  const [locations, setLocations] = useState<
    Array<{ id: string; name: string; currency: string; country: string }>
  >([]);
  const [connectingSquare, setConnectingSquare] = useState(false);

  // Step 3: 1-click Auto-Register Webhook
  const defaultWebhookUrl = `${defaultOrigin.replace(/\/$/, "")}/api/webhooks/square`;
  const [webhookUrl, setWebhookUrl] = useState(
    diag.square.webhookUrl || defaultWebhookUrl
  );
  const [registeringWebhook, setRegisteringWebhook] = useState(false);
  const [lastSubscriptionId, setLastSubscriptionId] = useState<string | null>(
    null
  );
  const [testingWebhook, setTestingWebhook] = useState(false);

  // Step 4: Province Preset
  const [applyingProvince, setApplyingProvince] = useState<string | null>(null);

  const completedSteps = [
    diag.database.allReady,
    diag.square.isReady,
    diag.square.hasWebhookKey,
    diag.taxesConfigured,
  ].filter(Boolean).length;

  const refreshDiagnostics = async () => {
    setRefreshing(true);
    try {
      const fresh = await getSetupDiagnostics();
      setDiag(fresh);
    } finally {
      setRefreshing(false);
    }
  };

  const handleRunMigration = async () => {
    if (!dbUri.trim()) {
      toast.warning("Paste your Supabase PostgreSQL URI first, or use Copy SQL.");
      return;
    }
    setRunningMigration(true);
    try {
      const res = await runMigrationFromGui(dbUri);
      if (res.success) {
        setDbUri(""); // Clear sensitive URI immediately
        toast.success("Database tables & Supabase Vault RPCs installed!");
        await refreshDiagnostics();
      } else {
        toast.error(res.error || "Migration failed.");
      }
    } finally {
      setRunningMigration(false);
    }
  };

  const handleCopySql = async () => {
    await navigator.clipboard.writeText(diag.migrationSql);
    toast.success("Migration SQL copied! Paste and click Run in Supabase SQL Editor.");
  };

  const handleConnectSquare = async (overrideLocId?: string) => {
    setConnectingSquare(true);
    try {
      const res = await oneClickConnectSquare({
        environment: envMode,
        appId,
        accessToken: accessToken || undefined,
        selectedLocationId: overrideLocId ?? selectedLocationId,
      });

      if (!res.success) {
        toast.error(res.error || "Could not connect to Square.");
        return;
      }

      setAccessToken(""); // Never keep raw token in state
      if (res.locations) setLocations(res.locations);
      if (res.selectedLocation) setSelectedLocationId(res.selectedLocation.id);

      toast.success(
        `Square ${envMode} connected! Using location "${res.selectedLocation?.name}" (${res.selectedLocation?.currency}).`
      );
      await refreshDiagnostics();
    } finally {
      setConnectingSquare(false);
    }
  };

  const handleAutoWebhook = async () => {
    setRegisteringWebhook(true);
    try {
      const res = await autoRegisterSquareWebhook({
        environment: envMode,
        notificationUrl: webhookUrl,
      });
      if (!res.success) {
        toast.error(res.error || "Could not register webhook.");
        return;
      }
      if (res.subscriptionId) setLastSubscriptionId(res.subscriptionId);
      toast.success(
        "Square webhook registered & signature key saved to Supabase Vault!"
      );
      await refreshDiagnostics();
    } finally {
      setRegisteringWebhook(false);
    }
  };

  const handleTestWebhook = async () => {
    if (!lastSubscriptionId) return;
    setTestingWebhook(true);
    try {
      const res = await sendTestSquareWebhook({
        environment: envMode,
        subscriptionId: lastSubscriptionId,
      });
      if (res.success) {
        toast.success(
          `Square webhook test ping passed (HTTP ${res.statusCode})!`
        );
      } else {
        toast.error(res.error || "Webhook test ping failed.");
      }
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleApplyProvince = async (code: string) => {
    setApplyingProvince(code);
    try {
      const res = await applyProvincePresetAction(code);
      if (res.success) {
        toast.success(`Applied ${res.label} (CAD inclusive)!`);
        await refreshDiagnostics();
      } else {
        toast.error(res.error || "Failed to apply province preset.");
      }
    } finally {
      setApplyingProvince(null);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-24">
      {/* Header + Progress Bar */}
      <div className="bg-slate-950 text-white rounded-[2rem] p-8 shadow-xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-amber-400 text-[10px] font-black uppercase tracking-[0.25em] mb-2">
              <Rocket className="h-4 w-4" /> All-GUI Setup Wizard
            </div>
            <h1 className="text-3xl font-black tracking-tight">
              Launch Square Payments in Minutes
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Install tables, encrypt Square credentials in Supabase Vault,
              auto-register webhooks, and pick Canadian taxes — right here.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={refreshDiagnostics}
            disabled={refreshing}
            className="bg-white/10 border-white/20 text-white hover:bg-white/20 rounded-xl shrink-0"
          >
            <RefreshCw
              className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`}
            />
            Re-Check Status
          </Button>
        </div>

        {/* Progress Meter */}
        <div className="space-y-2">
          <div className="flex justify-between text-xs font-bold">
            <span className="text-slate-300">Setup Progress</span>
            <span className="text-amber-400">{completedSteps} / 4 Ready</span>
          </div>
          <div className="h-2.5 w-full bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-400 to-emerald-400 transition-all duration-500"
              style={{ width: `${(completedSteps / 4) * 100}%` }}
            />
          </div>
        </div>

        {completedSteps === 4 && (
          <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-emerald-300 text-sm font-bold">
              <Sparkles className="h-5 w-5 shrink-0" />
              Everything is configured and ready to take CAD Square payments!
            </div>
            <div className="flex items-center gap-2">
              {diag.sampleRoomId && (
                <Link
                  href={`/checkout/${diag.sampleRoomId}`}
                  className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider px-4 py-2.5 rounded-xl flex items-center gap-1.5"
                >
                  Test Checkout <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
              <Link
                href="/admin/settings"
                className="bg-white/10 hover:bg-white/20 text-white font-bold text-xs px-4 py-2.5 rounded-xl"
              >
                Advanced Settings
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* STEP 1: DATABASE & VAULT */}
      <StepCard
        number={1}
        title="Install Database Tables & Supabase Vault"
        subtitle="Creates hotel_settings, booking_payments, booking_refunds, overlap locks, and encrypted Vault RPCs."
        done={diag.database.allReady}
        icon={Database}
      >
        {/* Live Component Status Pills */}
        <div className="flex flex-wrap gap-2">
          {[
            { label: "hotel_settings", ok: diag.database.hotelSettingsReady },
            { label: "booking_payments", ok: diag.database.bookingPaymentsReady },
            { label: "booking_refunds", ok: diag.database.bookingRefundsReady },
            {
              label: "square_webhook_events",
              ok: diag.database.webhookEventsReady,
            },
            { label: "Supabase Vault RPCs", ok: diag.database.vaultRpcReady },
            {
              label: "PMS & OTA Tables",
              ok: diag.database.pmsOperationsReady,
            },
          ].map((item) => (
            <span
              key={item.label}
              className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-full border ${
                item.ok
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-slate-50 text-slate-500 border-slate-200"
              }`}
            >
              {item.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Circle className="h-3.5 w-3.5 text-slate-300" />
              )}
              {item.label}
            </span>
          ))}
        </div>

        {!diag.database.allReady && (
          <div className="space-y-4 pt-2">
            {/* Option A: 1-click Auto-Run via temporary Postgres URI */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-5 space-y-3">
              <p className="text-xs font-black uppercase tracking-wider text-slate-700">
                Option A — 1-Click Automatic Install (Recommended)
              </p>
              <p className="text-xs text-slate-500">
                Paste your Supabase PostgreSQL Connection String (from Supabase
                Dashboard → <strong>Connect</strong> → URI). It is used{" "}
                <strong>once in memory</strong> to run the migration and is
                never saved.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={dbUri}
                  onChange={(e) => setDbUri(e.target.value)}
                  placeholder="postgresql://postgres.[ref]:[password]@aws-0-ca-central-1.pooler.supabase.com:6543/postgres"
                  className="flex-1 px-4 py-3 rounded-xl border border-slate-200 bg-white text-xs font-mono outline-none focus:ring-2 focus:ring-amber-500"
                />
                <Button
                  type="button"
                  onClick={handleRunMigration}
                  disabled={runningMigration}
                  className="bg-slate-950 hover:bg-amber-600 text-white rounded-xl px-5 font-bold text-xs shrink-0"
                >
                  {runningMigration ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  Run Migration Now
                </Button>
              </div>
            </div>

            {/* Option B: 2-click Copy SQL + Deep Link */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleCopySql}
                className="rounded-xl text-xs font-bold"
              >
                <Copy className="h-3.5 w-3.5 mr-1.5" /> Copy Migration SQL
              </Button>
              {diag.env.sqlEditorUrl && (
                <a
                  href={diag.env.sqlEditorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
                >
                  Open Supabase SQL Editor <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setShowManualSql((v) => !v)}
                className="text-xs font-bold text-slate-400 hover:text-slate-700 px-2"
              >
                {showManualSql ? "Hide SQL" : "Preview SQL"}
              </button>
            </div>

            {showManualSql && (
              <pre className="max-h-60 overflow-auto rounded-2xl bg-slate-950 text-slate-200 p-4 text-[11px] font-mono">
                {diag.migrationSql}
              </pre>
            )}
          </div>
        )}
      </StepCard>

      {/* STEP 2: CONNECT SQUARE */}
      <StepCard
        number={2}
        title="Connect Square & Auto-Pick CAD Location"
        subtitle="Paste your Square Application ID & Access Token. Token is encrypted in Supabase Vault and your active CAD Location is selected automatically."
        done={diag.square.isReady}
        icon={KeyRound}
      >
        <div className="space-y-4">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl">
            {(["sandbox", "production"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setEnvMode(mode);
                  setAppId(
                    mode === "production"
                      ? initialSettings.square_production_app_id
                      : initialSettings.square_sandbox_app_id
                  );
                  setSelectedLocationId(
                    mode === "production"
                      ? initialSettings.square_production_location_id
                      : initialSettings.square_sandbox_location_id
                  );
                }}
                className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition ${
                  envMode === mode
                    ? mode === "production"
                      ? "bg-emerald-600 text-white shadow"
                      : "bg-amber-500 text-white shadow"
                    : "text-slate-500"
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700">
                Square {envMode === "production" ? "Production" : "Sandbox"}{" "}
                Application ID
              </label>
              <input
                type="text"
                value={appId}
                onChange={(e) => setAppId(e.target.value)}
                placeholder={
                  envMode === "production" ? "sq0idp-..." : "sandbox-sq0idb-..."
                }
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700">
                Square {envMode === "production" ? "Production" : "Sandbox"}{" "}
                Access Token (Vault Encrypted)
              </label>
              <input
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder={
                  diag.square.hasAccessToken
                    ? "Saved in Vault — leave blank to keep or paste new"
                    : "EAAAl..."
                }
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>

          {locations.length > 0 && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-amber-600" /> Active Square
                Location
              </label>
              <select
                value={selectedLocationId}
                onChange={(e) => {
                  setSelectedLocationId(e.target.value);
                  void handleConnectSquare(e.target.value);
                }}
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-white text-xs font-bold"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name} ({loc.currency} • {loc.country}) — {loc.id}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={() => handleConnectSquare()}
              disabled={connectingSquare || !diag.database.allReady}
              className="bg-slate-950 hover:bg-amber-600 text-white rounded-xl px-6 py-5 font-bold text-xs uppercase tracking-wider"
            >
              {connectingSquare ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <KeyRound className="h-4 w-4 mr-2" />
              )}
              Connect Square & Save to Vault
            </Button>
            <a
              href="https://developer.squareup.com/apps"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-bold text-amber-700 hover:underline inline-flex items-center gap-1"
            >
              Open Square Developer Console <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </StepCard>

      {/* STEP 3: 1-CLICK AUTO-REGISTER SQUARE WEBHOOK */}
      <StepCard
        number={3}
        title="1-Click Auto-Register Square Webhook"
        subtitle="Automatically creates the Square webhook subscription for payment, refund & dispute events and saves the signature key into Supabase Vault."
        done={diag.square.hasWebhookKey}
        icon={Webhook}
      >
        <div className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-700">
              HTTPS Webhook Notification URL
            </label>
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://your-domain.vercel.app/api/webhooks/square"
              className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono outline-none focus:ring-2 focus:ring-amber-500"
            />
            {!webhookUrl.startsWith("https://") && (
              <p className="text-[11px] text-amber-700 font-medium">
                Square requires HTTPS for webhooks. On localhost, paste your
                HTTPS tunnel URL (ngrok/cloudflared), or click once deployed on
                Vercel.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={handleAutoWebhook}
              disabled={registeringWebhook || !diag.square.isReady}
              className="bg-slate-950 hover:bg-amber-600 text-white rounded-xl px-6 py-5 font-bold text-xs uppercase tracking-wider"
            >
              {registeringWebhook ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Webhook className="h-4 w-4 mr-2" />
              )}
              Auto-Create Square Webhook
            </Button>

            {lastSubscriptionId && (
              <Button
                type="button"
                variant="outline"
                onClick={handleTestWebhook}
                disabled={testingWebhook}
                className="rounded-xl text-xs font-bold"
              >
                {testingWebhook ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : (
                  <Play className="h-3.5 w-3.5 mr-1.5" />
                )}
                Send Live Webhook Test Ping
              </Button>
            )}
          </div>
        </div>
      </StepCard>

      {/* STEP 4: 1-CLICK CANADIAN PROVINCE TAX PRESET */}
      <StepCard
        number={4}
        title="Pick Your Canadian Province Tax & Fee Preset"
        subtitle="Configures CAD currency, hotel timezone, and itemized tax-inclusive line items in one click (editable anytime in Settings)."
        done={diag.taxesConfigured}
        icon={Sparkles}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {Object.entries(CANADIAN_PROVINCE_TAX_PRESETS).map(
            ([code, preset]) => (
              <button
                key={code}
                type="button"
                disabled={applyingProvince === code || !diag.database.allReady}
                onClick={() => handleApplyProvince(code)}
                className="text-left p-4 rounded-2xl border border-slate-200 bg-slate-50 hover:border-amber-500 hover:bg-amber-50/40 transition space-y-1 disabled:opacity-50"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                    {code}
                  </span>
                  {applyingProvince === code && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600" />
                  )}
                </div>
                <p className="text-xs font-semibold text-slate-600">
                  {preset.label}
                </p>
                <p className="text-[10px] text-slate-400">{preset.timezone}</p>
              </button>
            )
          )}
        </div>
      </StepCard>
    </div>
  );
}

function StepCard({
  number,
  title,
  subtitle,
  done,
  icon: Icon,
  children,
}: {
  number: number;
  title: string;
  subtitle: string;
  done: boolean;
  icon: typeof Database;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`bg-white rounded-3xl p-6 md:p-8 border shadow-sm space-y-5 transition ${
        done ? "border-emerald-200" : "border-slate-200"
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div
            className={`h-11 w-11 rounded-2xl flex items-center justify-center shrink-0 ${
              done
                ? "bg-emerald-100 text-emerald-700"
                : "bg-amber-100 text-amber-700"
            }`}
          >
            {done ? (
              <CheckCircle2 className="h-6 w-6" />
            ) : (
              <Icon className="h-5 w-5" />
            )}
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              Step {number}
            </p>
            <h2 className="text-lg font-black text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
          </div>
        </div>
        <span
          className={`text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full shrink-0 ${
            done
              ? "bg-emerald-100 text-emerald-800"
              : "bg-slate-100 text-slate-500"
          }`}
        >
          {done ? "Complete" : "Action Needed"}
        </span>
      </div>
      <div>{children}</div>
    </section>
  );
}
