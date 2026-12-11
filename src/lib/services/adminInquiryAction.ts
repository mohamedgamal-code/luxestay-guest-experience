"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";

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

export async function updateInquiryStatus(params: {
  id: string;
  status: "new" | "replied" | "archived";
  adminNotes?: string;
}) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const patch: Record<string, unknown> = {
      status: params.status,
      updated_at: new Date().toISOString(),
    };
    if (params.adminNotes !== undefined) {
      patch.admin_notes = params.adminNotes.trim().slice(0, 1000);
    }
    const { error } = await admin
      .from("guest_inquiries")
      .update(patch)
      .eq("id", params.id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/inquiries");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Could not update inquiry.",
    };
  }
}

export async function deleteInquiry(id: string) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin.from("guest_inquiries").delete().eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/inquiries");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Could not delete inquiry.",
    };
  }
}
