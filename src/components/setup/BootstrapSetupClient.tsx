"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowRight,
  CheckCircle2,
  Database,
  ExternalLink,
  Loader2,
  Rocket,
  Save,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { writeLocalEnvFromSetupGui } from "@/lib/services/setupAction";
import { localDevSignInAction } from "@/app/(auth)/login/actions";

interface BootstrapSetupClientProps {
  isDev: boolean;
  hasSupabaseUrl: boolean;
  hasSupabaseAnonKey: boolean;
  hasServiceRoleKey: boolean;
}

export default function BootstrapSetupClient({
  isDev,
  hasSupabaseUrl,
  hasSupabaseAnonKey,
  hasServiceRoleKey,
}: BootstrapSetupClientProps) {
  const [supabaseUrl, setSupabaseUrl] = useState("");
  const [supabaseAnonKey, setSupabaseAnonKey] = useState("");
  const [supabaseServiceRoleKey, setSupabaseServiceRoleKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [startingLocal, setStartingLocal] = useState(false);
  const [savedLocal, setSavedLocal] = useState(false);

  const allReady = hasSupabaseUrl && hasSupabaseAnonKey && hasServiceRoleKey;

  const handleSaveLocal = async () => {
    setSaving(true);
    try {
      const res = await writeLocalEnvFromSetupGui({
        supabaseUrl,
        supabaseAnonKey,
        supabaseServiceRoleKey,
      });
      if (res.success) {
        setSavedLocal(true);
        toast.success(
          "Saved .env.local! Restart `npm run dev` once, then open /admin/setup."
        );
      } else {
        toast.error(res.error || "Could not write .env.local.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleStartLocalMode = async () => {
    setStartingLocal(true);
    await localDevSignInAction("admin", "/admin/setup");
  };

  return (
    <main className="min-h-screen bg-slate-50 pt-28 pb-24 px-4">
      <div className="max-w-2xl mx-auto bg-white rounded-[2.5rem] shadow-xl border border-slate-100 p-8 md:p-12 space-y-8">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-amber-600 text-[10px] font-black uppercase tracking-[0.25em]">
            <Rocket className="h-4 w-4" /> First-Time Platform Bootstrap
          </div>
          <h1 className="text-3xl font-black text-slate-950 tracking-tight">
            Connect Supabase or Test Locally
          </h1>
          <p className="text-sm text-slate-500">
            Test everything on your machine immediately with the built-in{" "}
            <strong className="text-slate-800">Local JSON Store</strong> (no
            Supabase account needed), or connect your 3 Supabase keys for
            production.
          </p>
        </div>

        {/* Instant Non-Supabase Local Dev Fallback */}
        {isDev && !allReady && (
          <div className="rounded-3xl bg-slate-950 text-white p-6 space-y-4">
            <div className="space-y-1">
              <p className="text-[10px] font-black uppercase tracking-[0.25em] text-amber-400">
                Fastest Local Test Option (No Supabase Required)
              </p>
              <h2 className="text-lg font-black">
                Launch Local Test Mode with 3 Pre-Seeded Luxury Suites
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Stores suites, bookings, settings, and Square Sandbox keys
                locally in <code>.local-data/</code> (gitignored). Full Square
                Web Payments SDK, Checkout Links, Balance Links, and Refunds
                work live against Square Sandbox!
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                onClick={handleStartLocalMode}
                disabled={startingLocal}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider px-6 py-5 rounded-xl"
              >
                {startingLocal ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                ) : (
                  <Rocket className="h-4 w-4 mr-2" />
                )}
                Sign In as Local Admin &amp; Open Square Wizard
              </Button>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white"
              >
                Browse Demo Suites <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        )}

        {/* Step-by-Step Supabase Guide */}
        <div className="rounded-3xl bg-slate-50 border border-slate-200 p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-black uppercase tracking-widest text-slate-700">
              Quick Supabase Setup (4 Simple Steps)
            </h2>
            <a
              href="https://supabase.com/dashboard/projects"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-bold text-amber-700 hover:underline inline-flex items-center gap-1"
            >
              Open Supabase Dashboard <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <ol className="space-y-2.5 text-xs text-slate-600 list-decimal pl-5 leading-relaxed">
            <li>
              <strong>Create a free project</strong> at{" "}
              <a
                href="https://supabase.com/dashboard/projects"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-slate-900"
              >
                supabase.com
              </a>{" "}
              (pick Canada Central <code>ca-central-1</code> if hosting in
              Canada).
            </li>
            <li>
              <strong>Copy your 3 API keys</strong> from{" "}
              <span className="font-semibold text-slate-900">
                Project Settings → API Keys / Data API
              </span>
              :
              <ul className="list-disc pl-5 mt-1 space-y-0.5 text-[11px] text-slate-500">
                <li>
                  <code>Project URL</code> → <strong>NEXT_PUBLIC_SUPABASE_URL</strong>
                </li>
                <li>
                  <code>anon / publishable key</code> →{" "}
                  <strong>NEXT_PUBLIC_SUPABASE_ANON_KEY</strong>
                </li>
                <li>
                  <code>service_role / secret key</code> →{" "}
                  <strong>SUPABASE_SERVICE_ROLE_KEY</strong>
                </li>
              </ul>
            </li>
            <li>
              <strong>Enable Google Sign-In:</strong> Go to{" "}
              <span className="font-semibold text-slate-900">
                Authentication → Sign In / Providers → Google
              </span>{" "}
              and toggle it on (paste your Google Client ID &amp; Secret). Then
              under{" "}
              <span className="font-semibold text-slate-900">
                Authentication → URL Configuration → Redirect URLs
              </span>
              , add{" "}
              <code className="bg-white px-1.5 py-0.5 rounded border border-slate-200 font-bold text-slate-800">
                http://localhost:3000/auth/callback
              </code>{" "}
              (plus your production domain later).
            </li>
            <li>
              <strong>Paste the 3 keys below</strong>, restart{" "}
              <code>npm run dev</code> once, sign in (the first user to sign in
              is made <strong>Admin</strong> automatically once the DB migration
              runs), and finish Square setup in <strong>/admin/setup</strong>.
            </li>
          </ol>
        </div>

        {/* Status pills */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { label: "Supabase URL", ok: hasSupabaseUrl },
            { label: "Anon Public Key", ok: hasSupabaseAnonKey },
            { label: "Service Role Key", ok: hasServiceRoleKey },
          ].map((item) => (
            <div
              key={item.label}
              className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
                item.ok
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-slate-50 border-slate-200 text-slate-500"
              }`}
            >
              <CheckCircle2
                className={`h-4 w-4 ${
                  item.ok ? "text-emerald-600" : "text-slate-300"
                }`}
              />
              {item.label}
            </div>
          ))}
        </div>

        {allReady ? (
          <div className="rounded-3xl bg-emerald-50 border border-emerald-200 p-6 space-y-4 text-center">
            <p className="text-sm font-bold text-emerald-900">
              Supabase is connected! Continue to the interactive 4-step Square
              Setup Wizard.
            </p>
            <Link
              href="/admin/setup"
              className="inline-flex items-center gap-2 bg-slate-950 hover:bg-amber-600 text-white px-8 py-4 rounded-2xl font-black text-xs uppercase tracking-widest transition"
            >
              Open Admin Setup Wizard <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : isDev ? (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
                <Database className="h-4 w-4 text-amber-600" /> Local Dev
                Auto-Configure (.env.local)
              </p>
              <a
                href="https://supabase.com/dashboard/project/_/settings/api"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-bold text-amber-700 hover:underline inline-flex items-center gap-1"
              >
                Find keys in Supabase <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  NEXT_PUBLIC_SUPABASE_URL
                </label>
                <input
                  type="url"
                  value={supabaseUrl}
                  onChange={(e) => setSupabaseUrl(e.target.value)}
                  placeholder="https://your-project-ref.supabase.co"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  NEXT_PUBLIC_SUPABASE_ANON_KEY
                </label>
                <input
                  type="password"
                  value={supabaseAnonKey}
                  onChange={(e) => setSupabaseAnonKey(e.target.value)}
                  placeholder="eyJ..."
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  SUPABASE_SERVICE_ROLE_KEY
                </label>
                <input
                  type="password"
                  value={supabaseServiceRoleKey}
                  onChange={(e) => setSupabaseServiceRoleKey(e.target.value)}
                  placeholder="eyJ... (required for Supabase Vault & webhooks)"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono"
                />
              </div>
            </div>

            <Button
              type="button"
              onClick={handleSaveLocal}
              disabled={saving}
              className="w-full bg-slate-950 hover:bg-amber-600 text-white py-6 rounded-2xl font-black text-xs uppercase tracking-widest"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Save className="h-4 w-4 mr-2" />
              )}
              Write .env.local Automatically
            </Button>

            {savedLocal && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs font-semibold text-amber-900">
                <code>.env.local</code> written! Restart <code>npm run dev</code>{" "}
                once so Next.js loads the new Supabase keys, then visit{" "}
                <Link href="/admin/setup" className="underline font-black">
                  /admin/setup
                </Link>
                .
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-6 text-xs text-amber-900 space-y-2 leading-relaxed">
            <p className="font-black uppercase tracking-wider">
              Add these 3 keys in your hosting provider (e.g. Vercel → Settings
              → Environment Variables):
            </p>
            <ul className="list-disc pl-5 font-mono space-y-1">
              <li>NEXT_PUBLIC_SUPABASE_URL</li>
              <li>NEXT_PUBLIC_SUPABASE_ANON_KEY</li>
              <li>SUPABASE_SERVICE_ROLE_KEY</li>
            </ul>
            <p className="pt-2">
              Redeploy once, then open <strong>/admin/setup</strong> to finish
              everything else (DB migration, Square keys, Webhooks, Taxes) in
              the browser GUI.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
