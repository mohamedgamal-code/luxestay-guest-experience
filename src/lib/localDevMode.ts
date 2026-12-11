export const LOCAL_SESSION_COOKIE = "luxestay_local_session";

export const LOCAL_USERS = {
  admin: {
    id: "00000000-0000-4000-8000-000000000001",
    email: "admin@luxestay.local",
    role: "admin" as const,
    user_metadata: {
      full_name: "Local Hotel Admin",
      name: "Local Hotel Admin",
      avatar_url: null,
    },
  },
  guest: {
    id: "00000000-0000-4000-8000-000000000002",
    email: "guest@luxestay.local",
    role: "user" as const,
    user_metadata: {
      full_name: "Local Test Guest",
      name: "Local Test Guest",
      avatar_url: null,
    },
  },
};

export function hasSupabaseEnv(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(
    url &&
      anon &&
      !url.includes("placeholder") &&
      !anon.includes("placeholder")
  );
}

/**
 * Local non-Supabase testing mode is STRICTLY restricted to local development
 * (NODE_ENV === "development") when Supabase environment variables are not configured.
 * In production builds it always returns false.
 */
export function isLocalDevMode(): boolean {
  return process.env.NODE_ENV === "development" && !hasSupabaseEnv();
}
