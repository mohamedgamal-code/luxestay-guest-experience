"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { sendManualWaitlistAlert } from "@/lib/services/waitlistService";
import type { WaitlistStatus } from "@/lib/types/operations";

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

export async function updateWaitlistEntryStatus(
  id: string,
  status: WaitlistStatus
) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin
      .from("availability_waitlist")
      .update({ status })
      .eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/inquiries");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Could not update waitlist entry.",
    };
  }
}

export async function deleteWaitlistEntry(id: string) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin
      .from("availability_waitlist")
      .delete()
      .eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/inquiries");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Could not delete waitlist entry.",
    };
  }
}

export async function notifyWaitlistEntryNow(id: string) {
  try {
    await requireAdmin();
    const res = await sendManualWaitlistAlert(id);
    revalidatePath("/admin/inquiries");
    return res;
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Could not send waitlist availability alert.",
    };
  }
}
