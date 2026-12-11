/** @format */

import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { isLocalDevMode, LOCAL_SESSION_COOKIE } from "@/lib/localDevMode";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import NavbarClient from "./NavbarClient";

async function resolveNavbarSession(): Promise<{
  safeUser: { email: string | null; avatarUrl: string | null } | null;
  isAdmin: boolean;
}> {
  const localDev = isLocalDevMode();
  if (
    !localDev &&
    (!process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  ) {
    return { safeUser: null, isAdmin: false };
  }

  // Fast-path: anonymous visitors have no session cookie, so skip the Supabase Auth round-trip
  try {
    const cookieStore = await cookies();
    const allCookies = cookieStore.getAll();
    const hasSessionCookie = localDev
      ? allCookies.some(
          (c) => c.name === LOCAL_SESSION_COOKIE && Boolean(c.value)
        )
      : allCookies.some(
          (c) =>
            c.name.startsWith("sb-") &&
            c.name.includes("auth-token") &&
            Boolean(c.value)
        );
    if (!hasSessionCookie) {
      return { safeUser: null, isAdmin: false };
    }
  } catch {
    return { safeUser: null, isAdmin: false };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { safeUser: null, isAdmin: false };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  return {
    safeUser: {
      email: user.email ?? null,
      avatarUrl:
        typeof user.user_metadata?.avatar_url === "string"
          ? user.user_metadata.avatar_url
          : typeof user.user_metadata?.picture === "string"
            ? user.user_metadata.picture
            : null,
    },
    isAdmin: profile?.role === "admin",
  };
}

export default async function Navbar() {
  const [settings, { safeUser, isAdmin }] = await Promise.all([
    getPublicHotelSettings(),
    resolveNavbarSession(),
  ]);
  const hotelName = settings.hotel_name || "Pender & Silk";
  const brandSubtitle = settings.brand_subtitle;

  return (
    <NavbarClient
      user={safeUser}
      isAdmin={isAdmin}
      hotelName={hotelName}
      brandSubtitle={brandSubtitle}
    />
  );
}