import { redirect } from "next/navigation";
import BootstrapSetupClient from "@/components/setup/BootstrapSetupClient";

export const dynamic = "force-dynamic";

export default function PublicSetupPage() {
  const hasSupabaseUrl = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      !process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder")
  );
  const hasSupabaseAnonKey = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY.includes("placeholder")
  );
  const hasServiceRoleKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

  if (hasSupabaseUrl && hasSupabaseAnonKey && hasServiceRoleKey) {
    redirect("/admin/setup");
  }

  return (
    <BootstrapSetupClient
      isDev={process.env.NODE_ENV === "development"}
      hasSupabaseUrl={hasSupabaseUrl}
      hasSupabaseAnonKey={hasSupabaseAnonKey}
      hasServiceRoleKey={hasServiceRoleKey}
    />
  );
}
