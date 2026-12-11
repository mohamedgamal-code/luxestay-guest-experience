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

export async function replyToSuiteReview(params: {
  id: string;
  reply: string;
}) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const trimmed = params.reply.trim().slice(0, 1000);
    const { error } = await admin
      .from("suite_reviews")
      .update({
        owner_reply: trimmed,
        owner_replied_at: trimmed ? new Date().toISOString() : null,
      })
      .eq("id", params.id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/inquiries");
    revalidatePath("/rooms");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Could not save reply.",
    };
  }
}

export async function toggleSuiteReviewPublished(
  id: string,
  isPublished: boolean
) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin
      .from("suite_reviews")
      .update({ is_published: isPublished })
      .eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/inquiries");
    revalidatePath("/rooms");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Could not update review.",
    };
  }
}

export async function deleteSuiteReview(id: string) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin.from("suite_reviews").delete().eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePath("/admin/inquiries");
    revalidatePath("/rooms");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Could not delete review.",
    };
  }
}
