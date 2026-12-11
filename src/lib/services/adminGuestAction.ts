"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { UpsertGuestProfileSchema } from "@/lib/types/crm";

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Authentication required.");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (profile?.role !== "admin") {
    throw new Error("Administrator privileges required.");
  }
}

export async function upsertGuestCrmProfile(input: unknown) {
  try {
    await requireAdmin();
    const parsed = UpsertGuestProfileSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error:
          parsed.error.issues[0]?.message || "Invalid guest profile details.",
      };
    }

    const email = parsed.data.email.trim().toLowerCase();
    const now = new Date().toISOString();
    const admin = createAdminClient();

    const { data, error } = await admin
      .from("guest_profiles")
      .upsert(
        {
          email,
          full_name: parsed.data.full_name,
          phone: parsed.data.phone,
          vip_tier: parsed.data.vip_tier,
          preferences_notes: parsed.data.preferences_notes,
          updated_at: now,
        },
        { onConflict: "email" }
      )
      .select("id")
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/admin/guests");
    return { success: true, id: data?.id };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Could not save guest CRM profile.",
    };
  }
}
