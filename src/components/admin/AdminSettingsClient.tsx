"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Building2,
  CheckCircle2,
  Copy,
  CreditCard,
  DollarSign,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Sliders,
  Trash2,
  Webhook,
  Mail,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  saveAdminHotelSettings,
  saveAdminSquareSecrets,
  sendAdminTestEmail,
  testSquareConnection,
} from "@/lib/services/adminSettingsAction";
import { splitInclusiveTotalCents } from "@/lib/services/pricing";
import { formatCurrency } from "@/lib/utils";
import {
  CANADIAN_PROVINCE_TAX_PRESETS,
  type PublicHotelSettings,
  type SecretHints,
  type SquareEnvironmentMode,
  type TaxAndFeeItem,
} from "@/lib/types/payments";

interface AdminSettingsClientProps {
  initialSettings: PublicHotelSettings;
  defaultWebhookOrigin: string;
}

type TabKey = "square" | "taxes" | "policy" | "methods" | "email" | "branding";

interface SquareLocationOption {
  id: string;
  name: string;
  currency: string;
  status: string;
  country: string;
}

export default function AdminSettingsClient({
  initialSettings,
  defaultWebhookOrigin,
}: AdminSettingsClientProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("square");
  const [settings, setSettings] =
    useState<PublicHotelSettings>(initialSettings);
  const [secretHints, setSecretHints] = useState<SecretHints>(
    initialSettings.secret_hints || {}
  );

  // Write-only secret input fields (never pre-populated from server)
  const [sandboxToken, setSandboxToken] = useState("");
  const [sandboxWebhookKey, setSandboxWebhookKey] = useState("");
  const [prodToken, setProdToken] = useState("");
  const [prodWebhookKey, setProdWebhookKey] = useState("");
  const [resendApiKey, setResendApiKey] = useState("");
  const [testEmailRecipient, setTestEmailRecipient] = useState(
    initialSettings.contact_email || ""
  );
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  const [savingSettings, setSavingSettings] = useState(false);
  const [savingSecrets, setSavingSecrets] = useState(false);
  const [testingEnv, setTestingEnv] = useState<SquareEnvironmentMode | null>(
    null
  );
  const [locationsByEnv, setLocationsByEnv] = useState<
    Record<SquareEnvironmentMode, SquareLocationOption[]>
  >({
    sandbox: [],
    production: [],
  });

  const computedWebhookEndpoint = `${defaultWebhookOrigin.replace(/\/$/, "")}/api/webhooks/square`;

  // Live preview of a CA$300.00/night inclusive suite using the current tax/fee list
  const samplePreview = useMemo(
    () =>
      splitInclusiveTotalCents(
        30000,
        settings.tax_and_fee_items,
        "Room Base Subtotal"
      ),
    [settings.tax_and_fee_items]
  );

  const handleSavePublicSettings = async () => {
    try {
      setSavingSettings(true);
      const { secret_hints: _unused, ...payload } = settings;
      void _unused;
      const res = await saveAdminHotelSettings(payload);
      if (res.success) {
        toast.success("Settings saved and applied immediately.");
      } else {
        toast.error(res.error || "Could not save settings.");
      }
    } catch {
      toast.error("Unexpected error saving settings.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveVaultSecrets = async () => {
    if (!sandboxToken && !sandboxWebhookKey && !prodToken && !prodWebhookKey) {
      toast.info("Enter at least one Square secret key to update in Vault.");
      return;
    }

    try {
      setSavingSecrets(true);
      const res = await saveAdminSquareSecrets({
        sandbox_access_token: sandboxToken || undefined,
        sandbox_webhook_signature_key: sandboxWebhookKey || undefined,
        production_access_token: prodToken || undefined,
        production_webhook_signature_key: prodWebhookKey || undefined,
      });

      if (res.success) {
        if (res.secretHints) {
          setSecretHints(res.secretHints);
        }
        setSandboxToken("");
        setSandboxWebhookKey("");
        setProdToken("");
        setProdWebhookKey("");
        toast.success(
          `Encrypted ${res.updatedCount} secret(s) securely in Supabase Vault.`
        );
      } else {
        toast.error(res.error || "Failed to save secrets to Supabase Vault.");
      }
    } catch {
      toast.error("Unexpected error saving Vault secrets.");
    } finally {
      setSavingSecrets(false);
    }
  };

  const handleTestConnection = async (env: SquareEnvironmentMode) => {
    try {
      setTestingEnv(env);
      const typedToken = env === "production" ? prodToken : sandboxToken;
      const res = await testSquareConnection({
        environment: env,
        accessToken: typedToken || undefined,
      });

      if (!res.success || !res.locations) {
        toast.error(res.error || `Square ${env} connection failed.`);
        return;
      }

      setLocationsByEnv((prev) => ({ ...prev, [env]: res.locations! }));
      if (res.locations.length > 0) {
        const firstActive =
          res.locations.find((l) => l.status === "ACTIVE") || res.locations[0];
        if (env === "sandbox" && !settings.square_sandbox_location_id) {
          setSettings((prev) => ({
            ...prev,
            square_sandbox_location_id: firstActive.id,
          }));
        }
        if (env === "production" && !settings.square_production_location_id) {
          setSettings((prev) => ({
            ...prev,
            square_production_location_id: firstActive.id,
          }));
        }
      }

      toast.success(
        `Connected to Square ${env}! Loaded ${res.locations.length} location(s).`
      );
    } finally {
      setTestingEnv(null);
    }
  };

  const applyProvincePreset = (code: string) => {
    const preset = CANADIAN_PROVINCE_TAX_PRESETS[code];
    if (!preset) return;
    setSettings((prev) => ({
      ...prev,
      currency: "CAD",
      timezone: preset.timezone,
      tax_and_fee_items: preset.items.map((item) => ({ ...item })),
    }));
    toast.success(`Applied ${preset.label} preset. Click Save to publish.`);
  };

  const updateTaxItem = (
    idx: number,
    patch: Partial<TaxAndFeeItem>
  ) => {
    setSettings((prev) => {
      const next = [...prev.tax_and_fee_items];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, tax_and_fee_items: next };
    });
  };

  const addTaxItem = () => {
    setSettings((prev) => ({
      ...prev,
      tax_and_fee_items: [
        ...prev.tax_and_fee_items,
        {
          id: `item_${Date.now()}`,
          name: "New Tax or Fee",
          rate: 0.05,
          kind: "tax",
          active: true,
        },
      ],
    }));
  };

  const removeTaxItem = (idx: number) => {
    setSettings((prev) => ({
      ...prev,
      tax_and_fee_items: prev.tax_and_fee_items.filter((_, i) => i !== idx),
    }));
  };

  const copyToClipboard = async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast.success("Copied webhook URL to clipboard.");
  };

  const handleSaveResendSecret = async () => {
    if (!resendApiKey.trim()) {
      toast.warning("Enter a Resend API key first.");
      return;
    }
    try {
      setSavingSecrets(true);
      const res = await saveAdminSquareSecrets({
        resend_api_key: resendApiKey.trim(),
      });
      if (!res.success) {
        toast.error(res.error || "Failed to save Resend API key.");
        return;
      }
      if (res.secretHints) setSecretHints(res.secretHints);
      setResendApiKey("");
      toast.success("Resend API key encrypted and saved in Vault.");
    } finally {
      setSavingSecrets(false);
    }
  };

  const handleSendTestEmail = async () => {
    if (!testEmailRecipient.trim()) {
      toast.warning("Enter a recipient email address first.");
      return;
    }
    try {
      setSendingTestEmail(true);
      const res = await sendAdminTestEmail(testEmailRecipient.trim());
      if (!res.success) {
        toast.error(res.error || "Test email failed.");
        return;
      }
      toast.success(
        res.status === "sent"
          ? `Test email delivered via Resend to ${testEmailRecipient.trim()}.`
          : `Test email recorded in local Outbox for ${testEmailRecipient.trim()}.`
      );
    } finally {
      setSendingTestEmail(false);
    }
  };

  const tabs: Array<{ key: TabKey; label: string; icon: typeof KeyRound }> = [
    { key: "square", label: "Square Credentials", icon: KeyRound },
    { key: "taxes", label: "Currency, Taxes & Fees", icon: DollarSign },
    { key: "policy", label: "Deposit & Cancellation", icon: Sliders },
    { key: "methods", label: "Payment Methods", icon: CreditCard },
    { key: "email", label: "Transactional Email", icon: Mail },
    { key: "branding", label: "Branding & Contact", icon: Building2 },
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-20">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">
            Platform & Square Settings
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Configure Square keys (encrypted in Supabase Vault), Canadian
            inclusive taxes & fees, and booking policies — zero env vars needed.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span
            className={`px-3.5 py-1.5 rounded-full text-[11px] font-black uppercase tracking-wider border ${
              settings.square_environment === "production"
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-amber-50 text-amber-800 border-amber-200"
            }`}
          >
            {settings.square_environment === "production"
              ? "Live Production"
              : "Sandbox Mode"}
          </span>
          <Button
            onClick={handleSavePublicSettings}
            disabled={savingSettings}
            className="bg-slate-950 hover:bg-amber-600 text-white rounded-xl px-6 py-5 font-bold text-xs uppercase tracking-wider flex items-center gap-2"
          >
            {savingSettings ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Settings
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 p-1.5 bg-white border border-slate-200 rounded-2xl shadow-sm">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex-1 min-w-[150px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-bold transition-all ${
                isActive
                  ? "bg-slate-950 text-white shadow-sm"
                  : "text-slate-500 hover:text-slate-900 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SQUARE CREDENTIALS */}
      {activeTab === "square" && (
        <div className="space-y-6">
          {/* Active Environment Switch */}
          <section className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Active Square Environment
                </h2>
                <p className="text-xs text-slate-500">
                  Switch between Sandbox testing and Live Production instantly —
                  no restart required.
                </p>
              </div>
              <div className="inline-flex p-1 bg-slate-100 rounded-xl">
                {(["sandbox", "production"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() =>
                      setSettings((p) => ({ ...p, square_environment: mode }))
                    }
                    className={`px-5 py-2.5 rounded-lg text-xs font-black uppercase tracking-wider transition ${
                      settings.square_environment === mode
                        ? mode === "production"
                          ? "bg-emerald-600 text-white shadow"
                          : "bg-amber-500 text-white shadow"
                        : "text-slate-500 hover:text-slate-900"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {/* Webhook Endpoint Helper */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <Webhook className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-slate-800">
                    Your Square Webhook Endpoint URL
                  </p>
                  <p className="text-xs font-mono text-slate-600 break-all mt-0.5">
                    {computedWebhookEndpoint}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Register this exact URL in Square Developer Console for{" "}
                    <code>payment.updated</code>, <code>refund.updated</code>,
                    and <code>dispute.state.updated</code>.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => copyToClipboard(computedWebhookEndpoint)}
                className="shrink-0 rounded-xl text-xs font-bold"
              >
                <Copy className="h-3.5 w-3.5 mr-1.5" /> Copy URL
              </Button>
            </div>
          </section>

          {/* Sandbox & Production Credential Cards */}
          {(["sandbox", "production"] as const).map((env) => {
            const isProd = env === "production";
            const appIdField = isProd
              ? "square_production_app_id"
              : "square_sandbox_app_id";
            const locIdField = isProd
              ? "square_production_location_id"
              : "square_sandbox_location_id";
            const webhookUrlField = isProd
              ? "square_production_webhook_url"
              : "square_sandbox_webhook_url";
            const tokenHint = isProd
              ? secretHints.production_access_token_last4
              : secretHints.sandbox_access_token_last4;
            const sigHint = isProd
              ? secretHints.production_webhook_signature_key_last4
              : secretHints.sandbox_webhook_signature_key_last4;

            const locs = locationsByEnv[env];

            return (
              <section
                key={env}
                className={`bg-white rounded-3xl p-6 md:p-8 border shadow-sm space-y-5 ${
                  settings.square_environment === env
                    ? "border-amber-400 ring-1 ring-amber-200"
                    : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
                      {isProd ? "Production Credentials" : "Sandbox Credentials"}
                      {settings.square_environment === env && (
                        <span className="text-[10px] bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full">
                          Active
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Secret keys are encrypted in Supabase Vault and never sent
                      back to the browser.
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    disabled={testingEnv === env}
                    onClick={() => handleTestConnection(env)}
                    className="rounded-xl text-xs font-bold"
                  >
                    {testingEnv === env ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Test Connection & Load Locations
                  </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">
                      Application ID
                    </label>
                    <input
                      type="text"
                      value={settings[appIdField]}
                      onChange={(e) =>
                        setSettings((p) => ({
                          ...p,
                          [appIdField]: e.target.value,
                        }))
                      }
                      placeholder={
                        isProd ? "sq0idp-..." : "sandbox-sq0idb-..."
                      }
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                      <span>Access Token (Vault Encrypted)</span>
                      {tokenHint && (
                        <span className="text-[10px] font-bold text-emerald-700 flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" /> Saved {tokenHint}
                        </span>
                      )}
                    </label>
                    <input
                      type="password"
                      value={isProd ? prodToken : sandboxToken}
                      onChange={(e) =>
                        isProd
                          ? setProdToken(e.target.value)
                          : setSandboxToken(e.target.value)
                      }
                      placeholder={
                        tokenHint
                          ? "Leave blank to keep saved token, or paste new token"
                          : "EAAAl..."
                      }
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">
                      Location ID
                    </label>
                    {locs.length > 0 ? (
                      <select
                        value={settings[locIdField]}
                        onChange={(e) =>
                          setSettings((p) => ({
                            ...p,
                            [locIdField]: e.target.value,
                          }))
                        }
                        className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold focus:ring-2 focus:ring-amber-500 outline-none"
                      >
                        <option value="">Select a Square Location...</option>
                        {locs.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name} ({loc.currency} • {loc.country}) —{" "}
                            {loc.id}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={settings[locIdField]}
                        onChange={(e) =>
                          setSettings((p) => ({
                            ...p,
                            [locIdField]: e.target.value,
                          }))
                        }
                        placeholder="Click 'Test Connection' or paste Location ID"
                        className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono focus:ring-2 focus:ring-amber-500 outline-none"
                      />
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                      <span>Webhook Signature Key (Vault Encrypted)</span>
                      {sigHint && (
                        <span className="text-[10px] font-bold text-emerald-700 flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" /> Saved {sigHint}
                        </span>
                      )}
                    </label>
                    <input
                      type="password"
                      value={isProd ? prodWebhookKey : sandboxWebhookKey}
                      onChange={(e) =>
                        isProd
                          ? setProdWebhookKey(e.target.value)
                          : setSandboxWebhookKey(e.target.value)
                      }
                      placeholder={
                        sigHint
                          ? "Leave blank to keep saved key, or paste new key"
                          : "Square subscription Signature Key"
                      }
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  </div>

                  <div className="md:col-span-2 space-y-1.5">
                    <label className="text-xs font-bold text-slate-700">
                      Registered Webhook URL Override (Optional)
                    </label>
                    <input
                      type="url"
                      value={settings[webhookUrlField]}
                      onChange={(e) =>
                        setSettings((p) => ({
                          ...p,
                          [webhookUrlField]: e.target.value,
                        }))
                      }
                      placeholder={`Leave empty to use ${computedWebhookEndpoint}`}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  </div>
                </div>
              </section>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900 text-white rounded-3xl p-6">
            <div className="flex items-center gap-3">
              <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0" />
              <p className="text-xs text-slate-300">
                Save newly pasted Access Tokens / Webhook Signature Keys to
                Supabase Vault, then click{" "}
                <strong className="text-white">Save Settings</strong> above for
                App IDs & Location IDs.
              </p>
            </div>
            <Button
              type="button"
              onClick={handleSaveVaultSecrets}
              disabled={savingSecrets}
              className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl px-6 py-5"
            >
              {savingSecrets ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <KeyRound className="h-4 w-4 mr-2" />
              )}
              Save Secrets to Vault
            </Button>
          </div>
        </div>
      )}

      {/* TAB 2: CURRENCY, TAXES & FEES */}
      {activeTab === "taxes" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-6">
            <section className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200 shadow-sm space-y-5">
              <h2 className="text-lg font-bold text-slate-900">
                Currency, Timezone & Hours
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Currency (ISO Code)
                  </label>
                  <select
                    value={settings.currency}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, currency: e.target.value }))
                    }
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                  >
                    <option value="CAD">CAD — Canadian Dollar (CA$)</option>
                    <option value="USD">USD — US Dollar ($)</option>
                    <option value="EUR">EUR — Euro (€)</option>
                    <option value="GBP">GBP — British Pound (£)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Hotel Timezone
                  </label>
                  <select
                    value={settings.timezone}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, timezone: e.target.value }))
                    }
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                  >
                    <option value="America/Vancouver">
                      America/Vancouver (PT — BC)
                    </option>
                    <option value="America/Toronto">
                      America/Toronto (ET — ON/QC)
                    </option>
                    <option value="America/Edmonton">
                      America/Edmonton (MT — AB)
                    </option>
                    <option value="America/Winnipeg">
                      America/Winnipeg (CT — MB)
                    </option>
                    <option value="America/Halifax">
                      America/Halifax (AT — NS/NB)
                    </option>
                    <option value="America/St_Johns">
                      America/St_Johns (NT — NL)
                    </option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Standard Check-in Hour (0–23)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={settings.checkin_hour}
                    onChange={(e) =>
                      setSettings((p) => ({
                        ...p,
                        checkin_hour: Number(e.target.value),
                      }))
                    }
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Standard Check-out Hour (0–23)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={23}
                    value={settings.checkout_hour}
                    onChange={(e) =>
                      setSettings((p) => ({
                        ...p,
                        checkout_hour: Number(e.target.value),
                      }))
                    }
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                  />
                </div>
              </div>
            </section>

            <section className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Inclusive Tax & Fee Line Items
                  </h2>
                  <p className="text-xs text-slate-500">
                    Back-calculated inclusively from advertised room rates and
                    itemized separately on checkout & Square Orders.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={addTaxItem}
                  className="rounded-xl text-xs font-bold"
                >
                  <Plus className="h-4 w-4 mr-1" /> Add Line Item
                </Button>
              </div>

              {/* Canadian Province Presets */}
              <div className="flex flex-wrap gap-2">
                {Object.entries(CANADIAN_PROVINCE_TAX_PRESETS).map(
                  ([code, preset]) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => applyProvincePreset(code)}
                      className="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-amber-100 hover:text-amber-900 text-slate-700 transition"
                    >
                      {code}: {preset.label.split("(")[1]?.replace(")", "")}
                    </button>
                  )
                )}
              </div>

              <div className="space-y-3">
                {settings.tax_and_fee_items.map((item, idx) => (
                  <div
                    key={item.id}
                    className="grid grid-cols-12 gap-3 items-center p-3.5 rounded-2xl bg-slate-50 border border-slate-200"
                  >
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) =>
                        updateTaxItem(idx, { name: e.target.value })
                      }
                      className="col-span-12 sm:col-span-5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                    />
                    <div className="col-span-5 sm:col-span-3 flex items-center gap-1">
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        max={50}
                        value={Number((item.rate * 100).toFixed(4))}
                        onChange={(e) =>
                          updateTaxItem(idx, {
                            rate: Math.max(0, Number(e.target.value) / 100),
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                      />
                      <span className="text-xs font-bold text-slate-400">%</span>
                    </div>
                    <select
                      value={item.kind}
                      onChange={(e) =>
                        updateTaxItem(idx, {
                          kind: e.target.value === "fee" ? "fee" : "tax",
                        })
                      }
                      className="col-span-4 sm:col-span-2 px-2 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                    >
                      <option value="tax">Tax</option>
                      <option value="fee">Fee</option>
                    </select>
                    <div className="col-span-3 sm:col-span-2 flex items-center justify-end gap-2">
                      <input
                        type="checkbox"
                        checked={item.active}
                        onChange={(e) =>
                          updateTaxItem(idx, { active: e.target.checked })
                        }
                        title="Active"
                        className="h-4 w-4 accent-amber-600"
                      />
                      <button
                        type="button"
                        onClick={() => removeTaxItem(idx)}
                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Live Calculation Preview */}
          <div className="lg:col-span-4">
            <div className="bg-slate-950 text-white rounded-3xl p-6 space-y-5 sticky top-28">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                  Live Inclusive Math Preview
                </p>
                <h3 className="text-lg font-bold mt-1">
                  Sample {formatCurrency(30000, settings.currency)} / Night
                </h3>
              </div>
              <div className="space-y-2.5 text-xs">
                {samplePreview.lineItems.map((line) => (
                  <div
                    key={line.id}
                    className="flex justify-between text-slate-300"
                  >
                    <span>
                      {line.name}
                      {line.rate !== undefined
                        ? ` (${Number((line.rate * 100).toFixed(3))}%)`
                        : ""}
                    </span>
                    <span className="font-bold text-white">
                      {formatCurrency(line.amountCents, settings.currency)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="pt-3 border-t border-white/10 flex justify-between items-baseline">
                <span className="text-xs font-bold text-slate-400">
                  Guest Total
                </span>
                <span className="text-xl font-black text-amber-400">
                  {formatCurrency(30000, settings.currency)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: DEPOSIT & CANCELLATION POLICY */}
      {activeTab === "policy" && (
        <section className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200 shadow-sm space-y-6">
          <h2 className="text-lg font-bold text-slate-900">
            Deposit, Holds & Cancellation Rules
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Free Cancellation Window (Hours before Check-In)
              </label>
              <input
                type="number"
                min={0}
                max={720}
                value={settings.free_cancellation_hours}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    free_cancellation_hours: Number(e.target.value),
                  }))
                }
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
              />
              <p className="text-[11px] text-slate-400">
                Cancellations ≥ this window auto-refund 100%. Inside this
                window, the 1-night deposit is retained.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Checkout Room Hold TTL (Minutes)
              </label>
              <input
                type="number"
                min={5}
                max={120}
                value={settings.hold_ttl_minutes}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    hold_ttl_minutes: Number(e.target.value),
                  }))
                }
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
              />
              <p className="text-[11px] text-slate-400">
                Abandoned Square Hosted Checkout sessions release inventory
                automatically after this duration.
              </p>
            </div>
          </div>

          <div className="space-y-3 pt-2">
            <label className="flex items-center justify-between p-4 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
              <div>
                <p className="text-sm font-bold text-slate-900">
                  Require 1-Night Square Deposit Upfront
                </p>
                <p className="text-xs text-slate-500">
                  Secures every multi-night reservation with at least 1 night
                  paid via Square.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.require_one_night_deposit}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    require_one_night_deposit: e.target.checked,
                  }))
                }
                className="h-5 w-5 accent-amber-600"
              />
            </label>

            <label className="flex items-center justify-between p-4 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
              <div>
                <p className="text-sm font-bold text-slate-900">
                  Allow &ldquo;Pay Full Stay Now&rdquo; Option on Multi-Night
                  Checkout
                </p>
                <p className="text-xs text-slate-500">
                  Lets guests choose between paying the 1-night deposit or
                  settling 100% upfront.
                </p>
              </div>
              <input
                type="checkbox"
                checked={settings.allow_full_payment_at_checkout}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    allow_full_payment_at_checkout: e.target.checked,
                  }))
                }
                className="h-5 w-5 accent-amber-600"
              />
            </label>
          </div>
        </section>
      )}

      {/* TAB 4: PAYMENT METHODS */}
      {activeTab === "methods" && (
        <section className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200 shadow-sm space-y-4">
          <h2 className="text-lg font-bold text-slate-900">
            Enabled Square Payment Methods
          </h2>
          <p className="text-xs text-slate-500">
            Toggle which Square checkout surfaces and digital wallets are
            offered to guests.
          </p>

          {[
            {
              key: "enable_web_payments_sdk" as const,
              title: "Embedded Web Payments SDK (On-Site Card Form)",
              desc: "Keep guests on LuxeStay's luxury checkout page with Square's PCI-compliant card iframes and 3DS.",
            },
            {
              key: "enable_apple_pay" as const,
              title: "Apple Pay (Express Wallet)",
              desc: "Displayed automatically on supported Safari/Apple devices (requires domain verification in production).",
            },
            {
              key: "enable_google_pay" as const,
              title: "Google Pay (Express Wallet)",
              desc: "Displayed automatically on supported Chrome/Android browsers.",
            },
            {
              key: "enable_hosted_checkout" as const,
              title: "Square Hosted Checkout (Payment Links)",
              desc: "Allow guests to check out on Square's official hosted checkout page.",
            },
            {
              key: "enable_guest_balance_links" as const,
              title: "Self-Service Remaining Balance Payment Links (/profile)",
              desc: "Let guests settle remaining balances after a 1-night deposit directly from their My Stays dashboard.",
            },
          ].map((opt) => (
            <label
              key={opt.key}
              className="flex items-center justify-between p-4 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer"
            >
              <div>
                <p className="text-sm font-bold text-slate-900">{opt.title}</p>
                <p className="text-xs text-slate-500">{opt.desc}</p>
              </div>
              <input
                type="checkbox"
                checked={settings[opt.key]}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, [opt.key]: e.target.checked }))
                }
                className="h-5 w-5 accent-amber-600"
              />
            </label>
          ))}
        </section>
      )}

      {/* TAB 5: BRANDING & CONTACT */}
      {activeTab === "branding" && (
        <section className="bg-white rounded-3xl p-6 md:p-8 border border-slate-200 shadow-sm space-y-6">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Hotel Branding &amp; Footer Contact Details
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Customize the brand name, English footer tagline, and contact info
              displayed across the site. Click <strong>Save Settings</strong>{" "}
              above to publish immediately.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Hotel Brand Name
              </label>
              <input
                type="text"
                value={settings.hotel_name}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, hotel_name: e.target.value }))
                }
                placeholder="Keefer Suites"
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Navbar Brand Subtitle
              </label>
              <input
                type="text"
                value={settings.brand_subtitle}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    brand_subtitle: e.target.value,
                  }))
                }
                placeholder="East Pender · Vancouver (leave blank to hide)"
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Location / Address
              </label>
              <input
                type="text"
                value={settings.contact_address}
                onChange={(e) =>
                  setSettings((p) => ({
                    ...p,
                    contact_address: e.target.value,
                  }))
                }
                placeholder="Vancouver, BC, Canada"
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Contact Phone
              </label>
              <input
                type="text"
                value={settings.contact_phone}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, contact_phone: e.target.value }))
                }
                placeholder="+1 (604) 555-0199"
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Concierge Email
              </label>
              <input
                type="email"
                value={settings.contact_email}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, contact_email: e.target.value }))
                }
                placeholder="concierge@luxestay.ca"
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="md:col-span-2 space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Footer Brand Tagline
              </label>
              <textarea
                rows={3}
                value={settings.hotel_tagline}
                onChange={(e) =>
                  setSettings((p) => ({ ...p, hotel_tagline: e.target.value }))
                }
                placeholder="An intimate boutique sanctuary where timeless luxury meets effortless modern comfort."
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>
        </section>
      )}

      {/* TAB: TRANSACTIONAL EMAIL */}
      {activeTab === "email" && (
        <div className="space-y-6">
          <section className="bg-white rounded-3xl border border-slate-200 p-6 md:p-8 space-y-6 shadow-sm">
            <div>
              <h2 className="text-lg font-black text-slate-900">
                Transactional Email Delivery
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Automatically send branded reservation confirmations,
                cancellation receipts, and pre-arrival concierge notes. Works
                zero-config in Outbox mode, or connect Resend via Vault.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Delivery Mode
                </label>
                <select
                  value={settings.email_provider}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      email_provider:
                        e.target.value === "resend" ? "resend" : "outbox_only",
                    }))
                  }
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold outline-none focus:ring-2 focus:ring-amber-500"
                >
                  <option value="outbox_only">
                    Local Audit Outbox Only (No external provider)
                  </option>
                  <option value="resend">Resend API (Live Email Delivery)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Sender Name
                </label>
                <input
                  type="text"
                  value={settings.email_from_name}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      email_from_name: e.target.value,
                    }))
                  }
                  placeholder="Pender & Silk"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="md:col-span-2 space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Sender Email Address (Verified domain in Resend)
                </label>
                <input
                  type="email"
                  value={settings.email_from_address}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      email_from_address: e.target.value,
                    }))
                  }
                  placeholder="concierge@penderandsilk.ca"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <label className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Booking Confirmation Emails
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Auto-send upon Square payment completion.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.email_send_confirmations}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      email_send_confirmations: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-slate-900"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Cancellation &amp; Refund Receipts
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Auto-send itemized refund summary upon cancellation.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.email_send_cancellations}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      email_send_cancellations: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-slate-900"
                />
              </label>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Automated Cleaner Turnover Alerts
                </h3>
                <p className="text-xs text-slate-500">
                  Automatically email housekeeping staff when suites check out,
                  are flagged Dirty, or for the daily morning turnover digest.
                  Include a one-tap mobile link to mark suites Ready for
                  Inspection.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Housekeeping / Cleaner Email Recipients (comma-separated)
                </label>
                <input
                  type="text"
                  value={settings.housekeeping_notify_emails}
                  onChange={(e) =>
                    setSettings((p) => ({
                      ...p,
                      housekeeping_notify_emails: e.target.value,
                    }))
                  }
                  placeholder="housekeeping@penderandsilk.ca, cleaner2@penderandsilk.ca"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Auto-Notify Cleaner on Checkout
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Immediately alert cleaner(s) when a guest checks out and
                      the suite is marked Dirty.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.housekeeping_notify_on_checkout}
                    onChange={(e) =>
                      setSettings((p) => ({
                        ...p,
                        housekeeping_notify_on_checkout: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-slate-900"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Daily Morning Turnover Digest
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Scheduled daily summary of dirty suites, departures, and
                      same-day turnarounds.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.housekeeping_daily_digest_enabled}
                    onChange={(e) =>
                      setSettings((p) => ({
                        ...p,
                        housekeeping_daily_digest_enabled: e.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-slate-900"
                  />
                </label>
              </div>
            </div>
          </section>

          <section className="bg-white rounded-3xl border border-slate-200 p-6 md:p-8 space-y-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  Resend API Key (Encrypted in Vault)
                </h3>
                <p className="text-xs text-slate-500">
                  Write-only secret storage. Remember to click &ldquo;Save
                  Settings&rdquo; above after changing delivery mode or sender.
                </p>
              </div>
              {secretHints.resend_api_key_last4 && (
                <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                  Saved ({secretHints.resend_api_key_last4})
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="password"
                value={resendApiKey}
                onChange={(e) => setResendApiKey(e.target.value)}
                placeholder="re_xxxxxxxxxxxxxxxxxxxxxxxx"
                className="flex-1 px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono outline-none focus:ring-2 focus:ring-amber-500"
              />
              <Button
                type="button"
                disabled={savingSecrets}
                onClick={handleSaveResendSecret}
                className="bg-slate-950 hover:bg-amber-600 text-white rounded-xl px-6 py-5 font-bold text-xs uppercase tracking-wider"
              >
                {savingSecrets ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                ) : (
                  <KeyRound className="h-4 w-4 mr-1.5" />
                )}
                Save API Key
              </Button>
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
              <input
                type="email"
                value={testEmailRecipient}
                onChange={(e) => setTestEmailRecipient(e.target.value)}
                placeholder="recipient@example.com"
                className="flex-1 px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
              <Button
                type="button"
                variant="outline"
                disabled={sendingTestEmail}
                onClick={handleSendTestEmail}
                className="rounded-xl px-5 py-5 font-bold text-xs uppercase tracking-wider"
              >
                {sendingTestEmail ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                ) : (
                  <Send className="h-4 w-4 mr-1.5" />
                )}
                Send Test Email
              </Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
