import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { isLocalDevMode } from "@/lib/localDevMode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const localDevMode = isLocalDevMode();

  try {
    if (
      !localDevMode &&
      (!process.env.NEXT_PUBLIC_SUPABASE_URL ||
        !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
    ) {
      return NextResponse.json({ localDevMode: false, user: null });
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ localDevMode, user: null });
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    return NextResponse.json({
      localDevMode,
      user: {
        id: user.id,
        email: user.email ?? null,
        role: profile?.role === "admin" ? "admin" : "user",
      },
    });
  } catch {
    return NextResponse.json({ localDevMode, user: null });
  }
}
