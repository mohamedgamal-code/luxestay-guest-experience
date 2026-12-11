import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isLocalDevMode } from "@/lib/localDevMode";
import { createLocalSupabaseAdapter } from "@/lib/localSupabaseAdapter";

let adminClient: SupabaseClient | null = null;

/**
 * Server-only Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * In local development without Supabase keys, automatically falls back to the local JSON store (.local-data/).
 */
export function createAdminClient(): SupabaseClient {
  if (isLocalDevMode()) {
    return createLocalSupabaseAdapter({ sessionRole: "admin" });
  }

  if (adminClient) return adminClient;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment."
    );
  }

  adminClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return adminClient;
}
