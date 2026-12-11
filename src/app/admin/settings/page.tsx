import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import AdminSettingsClient from "@/components/admin/AdminSettingsClient";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/settings");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  const [settings, reqHeaders] = await Promise.all([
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
  const origin = `${proto}://${host}`;

  return (
    <AdminSettingsClient
      initialSettings={settings}
      defaultWebhookOrigin={origin}
    />
  );
}
