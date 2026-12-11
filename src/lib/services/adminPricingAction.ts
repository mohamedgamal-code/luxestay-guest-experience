"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { REVENUE_CONFIG_CACHE_TAG } from "@/lib/services/revenueService";
import {
  CreatePromoCodeSchema,
  CreateRateRuleSchema,
  CreateStayAddonSchema,
} from "@/lib/types/revenue";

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
  return { userId: user.id };
}

function revalidatePricingViews() {
  revalidateTag(REVENUE_CONFIG_CACHE_TAG, "max");
  revalidatePath("/admin/pricing");
  revalidatePath("/rooms");
}

// --- RATE RULES ---

export async function createRateRule(input: unknown) {
  try {
    await requireAdmin();
    const parsed = CreateRateRuleSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid rate rule.",
      };
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("rate_rules")
      .insert(parsed.data)
      .select("*")
      .single();

    if (error) return { success: false, error: error.message };
    revalidatePricingViews();
    return { success: true, rule: data };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to create rate rule.",
    };
  }
}

export async function toggleRateRuleActive(id: string, isActive: boolean) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin
      .from("rate_rules")
      .update({ is_active: isActive })
      .eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePricingViews();
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update rate rule.",
    };
  }
}

export async function deleteRateRule(id: string) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin.from("rate_rules").delete().eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePricingViews();
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete rate rule.",
    };
  }
}

// --- PROMO CODES ---

export async function createPromoCode(input: unknown) {
  try {
    await requireAdmin();
    const parsed = CreatePromoCodeSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid promo code.",
      };
    }

    const payload = {
      ...parsed.data,
      code: parsed.data.code.toUpperCase(),
      discount_value:
        parsed.data.discount_type === "percent"
          ? Math.min(80, Math.max(1, parsed.data.discount_value))
          : parsed.data.discount_value,
    };

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("promo_codes")
      .insert(payload)
      .select("*")
      .single();

    if (error) return { success: false, error: error.message };
    revalidatePricingViews();
    return { success: true, promo: data };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to create promo code.",
    };
  }
}

export async function togglePromoCodeActive(id: string, isActive: boolean) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin
      .from("promo_codes")
      .update({ is_active: isActive })
      .eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePricingViews();
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update promo code.",
    };
  }
}

export async function deletePromoCode(id: string) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin.from("promo_codes").delete().eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePricingViews();
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete promo code.",
    };
  }
}

// --- STAY ADD-ONS ---

export async function createStayAddon(input: unknown) {
  try {
    await requireAdmin();
    const parsed = CreateStayAddonSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid add-on.",
      };
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("stay_addons")
      .insert(parsed.data)
      .select("*")
      .single();

    if (error) return { success: false, error: error.message };
    revalidatePricingViews();
    return { success: true, addon: data };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to create add-on.",
    };
  }
}

export async function toggleStayAddonActive(id: string, isActive: boolean) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin
      .from("stay_addons")
      .update({ is_active: isActive })
      .eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePricingViews();
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to update add-on.",
    };
  }
}

export async function deleteStayAddon(id: string) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin.from("stay_addons").delete().eq("id", id);
    if (error) return { success: false, error: error.message };
    revalidatePricingViews();
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete add-on.",
    };
  }
}
