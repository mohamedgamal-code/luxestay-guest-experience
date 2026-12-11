import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { isLocalDevMode } from "@/lib/localDevMode";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { getSetupDiagnostics } from "@/lib/services/setupAction";
import SetupWizardClient from "@/components/admin/SetupWizardClient";

export const dynamic = "force-dynamic";

export default async function AdminSetupPage() {
  if (
    !isLocalDevMode() &&
    (!process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  ) {
    redirect("/setup");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/setup");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  const [diagnostics, settings, reqHeaders] = await Promise.all([
    getSetupDiagnostics(),
    getPublicHotelSettings(),
    headers(),
  ]);

  const host =
    reqHeaders.get("x-forwarded-host") ||
    reqHeaders.get("host") ||
    "localhost:3000";
  const proto =
    reqHeaders.get("x-forwarded-proto") ||
    (host.startsWith("localhost") ? "http" : "https");

  return (
    <SetupWizardClient
      initialDiagnostics={diagnostics}
      initialSettings={settings}
      defaultOrigin={`${proto}://${host}`}
    />
  );
}
