import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import {
  isLocalDevMode,
  LOCAL_SESSION_COOKIE,
} from "@/lib/localDevMode";
import { createLocalSupabaseAdapter } from "@/lib/localSupabaseAdapter";

export async function createClient() {
  const cookieStore = await cookies();

  if (isLocalDevMode()) {
    const rawRole = cookieStore.get(LOCAL_SESSION_COOKIE)?.value;
    const sessionRole =
      rawRole === "admin" ? "admin" : rawRole === "guest" ? "guest" : null;
    return createLocalSupabaseAdapter({
      sessionRole,
      onSignOut: () => {
        try {
          cookieStore.delete(LOCAL_SESSION_COOKIE);
        } catch {
          // Ignored in read-only server contexts
        }
      },
    });
  }

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Ignored in Server Components
          }
        },
      },
    }
  );
}