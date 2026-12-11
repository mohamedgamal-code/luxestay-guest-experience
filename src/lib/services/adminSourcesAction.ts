"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  BOOKING_SOURCE_CATEGORIES,
  CreateBookingSourceSchema,
  DIRECT_WEB_SOURCE_ID,
} from "@/lib/types/pms";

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

  return user;
}

function revalidateSourceViews() {
  revalidatePath("/admin/reports");
  revalidatePath("/admin/calendar");
  revalidatePath("/admin/bookings");
  revalidatePath("/admin/dashboard");
}

export async function createBookingSource(input: unknown) {
  try {
    await requireAdmin();
    const parsed = CreateBookingSourceSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid booking source.",
      };
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("booking_sources")
      .insert(parsed.data)
      .select("*")
      .single();

    if (error || !data) {
      if (error?.code === "23505") {
        return {
          success: false,
          error: "A booking source with that code already exists.",
        };
      }
      return {
        success: false,
        error: error?.message || "Failed to create booking source.",
      };
    }

    revalidateSourceViews();
    return { success: true, source: data };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to create booking source.",
    };
  }
}

const UpdateBookingSourceSchema = z.object({
  id: z.string().uuid("Valid source ID required."),
  name: z.string().trim().min(2).max(80),
  category: z.enum(BOOKING_SOURCE_CATEGORIES),
  commission_rate: z.number().min(0).max(0.5),
  color_hex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a 6-digit hex code."),
  is_active: z.boolean(),
});

export async function updateBookingSource(input: unknown) {
  try {
    await requireAdmin();
    const parsed = UpdateBookingSourceSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid booking source update.",
      };
    }

    const { id, ...patch } = parsed.data;
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("booking_sources")
      .update(patch)
      .eq("id", id)
      .select("*")
      .single();

    if (error || !data) {
      return {
        success: false,
        error: error?.message || "Failed to update booking source.",
      };
    }

    revalidateSourceViews();
    return { success: true, source: data };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to update booking source.",
    };
  }
}

export async function deleteBookingSource(sourceId: string) {
  try {
    await requireAdmin();
    if (!sourceId) {
      return { success: false, error: "Source ID is required." };
    }
    if (sourceId === DIRECT_WEB_SOURCE_ID) {
      return {
        success: false,
        error: "The default Direct Website source cannot be deleted.",
      };
    }

    const admin = createAdminClient();
    const { error } = await admin
      .from("booking_sources")
      .delete()
      .eq("id", sourceId);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateSourceViews();
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to delete booking source.",
    };
  }
}
