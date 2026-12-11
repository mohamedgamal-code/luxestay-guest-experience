/** @format */

"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import {
  isLocalDevMode,
  LOCAL_SESSION_COOKIE,
} from "@/lib/localDevMode";

function getSafePath(nextPath: string | undefined, fallback: string): string {
  if (nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")) {
    return nextPath;
  }
  return fallback;
}

export async function localDevSignInAction(
  role: "admin" | "guest",
  nextPath?: string
) {
  if (!isLocalDevMode()) {
    throw new Error("Local dev sign-in is disabled when Supabase is configured or in production.");
  }

  const cookieStore = await cookies();
  cookieStore.set(LOCAL_SESSION_COOKIE, role, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });

  const fallback = role === "admin" ? "/admin/setup" : "/";
  redirect(getSafePath(nextPath, fallback));
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
