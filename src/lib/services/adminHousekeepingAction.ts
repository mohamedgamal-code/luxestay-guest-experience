"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  TriggerBookingEmailSchema,
  UpdateHousekeepingSchema,
} from "@/lib/types/operations";
import {
  sendBookingConfirmationEmail,
  sendPreArrivalEmail,
} from "@/lib/services/emailService";
import {
  notifyCleanerRoomNeedsCleaning,
  sendDailyHousekeepingDigest,
} from "@/lib/services/cleanerNotificationService";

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

export async function updateRoomHousekeeping(input: unknown) {
  try {
    await requireAdmin();
    const parsed = UpdateHousekeepingSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error:
          parsed.error.issues[0]?.message || "Invalid housekeeping update.",
      };
    }

    const {
      roomId,
      status,
      assignedTo,
      assignedCleanerEmail,
      notes,
      notifyCleaner,
    } = parsed.data;
    const admin = createAdminClient();
    const now = new Date().toISOString();

    const { error } = await admin
      .from("rooms")
      .update({
        housekeeping_status: status,
        housekeeping_assigned_to: assignedTo,
        assigned_cleaner_email: assignedCleanerEmail,
        housekeeping_notes: notes,
        housekeeping_updated_at: now,
      })
      .eq("id", roomId);

    if (error) {
      return { success: false, error: error.message };
    }

    let cleanerNotified = false;
    let cleanerAlertStatus: string | undefined;
    if (notifyCleaner || status === "dirty") {
      try {
        const alertRes = await notifyCleanerRoomNeedsCleaning({
          roomId,
          reason: "manual",
          ignoreToggle: true,
          ignoreCooldown: notifyCleaner,
        });
        if (alertRes.success && !alertRes.skipped) {
          cleanerNotified = true;
          cleanerAlertStatus = alertRes.status;
        }
      } catch (alertErr) {
        console.warn("Cleaner notification skipped:", alertErr);
      }
    }

    revalidatePath("/admin/housekeeping");
    revalidatePath("/admin/dashboard");
    return {
      success: true,
      updatedAt: now,
      cleanerNotified,
      cleanerAlertStatus,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Could not update housekeeping status.",
    };
  }
}

export async function bulkMarkDeparturesDirty(roomIds: string[]) {
  try {
    await requireAdmin();
    if (!Array.isArray(roomIds) || roomIds.length === 0) {
      return { success: false, error: "No departing suites selected." };
    }

    const admin = createAdminClient();
    const now = new Date().toISOString();
    const { error } = await admin
      .from("rooms")
      .update({
        housekeeping_status: "dirty",
        housekeeping_updated_at: now,
      })
      .in("id", roomIds);

    if (error) return { success: false, error: error.message };

    const alertResults = await Promise.allSettled(
      roomIds.map((roomId) =>
        notifyCleanerRoomNeedsCleaning({
          roomId,
          reason: "bulk_departure",
        })
      )
    );
    const alertedCount = alertResults.filter(
      (r) => r.status === "fulfilled" && r.value.success && !r.value.skipped
    ).length;

    revalidatePath("/admin/housekeeping");
    return {
      success: true,
      count: roomIds.length,
      alertedCount,
      updatedAt: now,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Could not update departing suites.",
    };
  }
}

export async function notifyCleanerForRoom(roomId: string) {
  try {
    await requireAdmin();
    if (!roomId) return { success: false, error: "Missing suite ID." };

    const result = await notifyCleanerRoomNeedsCleaning({
      roomId,
      reason: "manual",
      ignoreToggle: true,
      ignoreCooldown: true,
    });

    revalidatePath("/admin/housekeeping");

    if (result.skipped) {
      return {
        success: false,
        error: result.reason || "No cleaner email configured.",
      };
    }

    if (!result.success) {
      return {
        success: false,
        error: result.reason || "Could not dispatch cleaner alert.",
      };
    }

    return {
      success: true,
      recipientCount: result.recipientCount ?? 1,
      status: result.status ?? "logged",
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to notify cleaner.",
    };
  }
}

export async function triggerDailyHousekeepingDigest() {
  try {
    await requireAdmin();
    const result = await sendDailyHousekeepingDigest({ ignoreToggle: true });
    revalidatePath("/admin/housekeeping");

    if (result.skipped) {
      return {
        success: false,
        error: result.reason || "No digest sent.",
      };
    }

    if (!result.success) {
      return {
        success: false,
        error: result.reason || "Failed to send daily housekeeping digest.",
      };
    }

    return {
      success: true,
      suiteCount: result.suiteCount ?? 0,
      recipientCount: result.recipientCount ?? 0,
      status: result.status ?? "logged",
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Failed to trigger daily housekeeping digest.",
    };
  }
}

export async function triggerBookingEmail(input: unknown) {
  try {
    await requireAdmin();
    const parsed = TriggerBookingEmailSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid email request.",
      };
    }

    const { bookingId, template } = parsed.data;
    const result =
      template === "pre_arrival"
        ? await sendPreArrivalEmail(bookingId)
        : await sendBookingConfirmationEmail(bookingId, { ignoreToggle: true });

    revalidatePath("/admin/housekeeping");
    revalidatePath("/admin/bookings");

    if (!result.success) {
      return {
        success: false,
        error: result.error || "Email dispatch failed.",
      };
    }

    return {
      success: true,
      status: result.status,
      provider: result.provider,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to trigger email.",
    };
  }
}
