"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { validateExternalIcalUrl } from "@/lib/services/channelUtils";
import {
  rotateChannelApiKey,
  rotateCronSyncToken,
  rotateIcalSigningSecret,
  signRoomIcalToken,
  syncAllEnabledIcalConnections,
  syncSingleIcalConnection,
} from "@/lib/services/channelService";
import { CHANNEL_PROVIDERS } from "@/lib/types/pms";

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

function revalidateChannelViews() {
  revalidatePath("/admin/channels");
  revalidatePath("/admin/calendar");
  revalidatePath("/admin/reports");
}

const CreateChannelSchema = z.object({
  room_id: z.string().uuid("Select a suite to link."),
  provider: z.enum(CHANNEL_PROVIDERS),
  display_name: z.string().trim().min(2, "Display name is required.").max(100),
  ical_import_url: z.string().trim().min(8, "Enter a valid HTTPS .ics URL.").max(1000),
});

export async function createChannelConnection(input: unknown) {
  try {
    await requireAdmin();
    const parsed = CreateChannelSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid channel connection.",
      };
    }

    const urlCheck = validateExternalIcalUrl(parsed.data.ical_import_url);
    if (!urlCheck.ok) {
      return { success: false, error: urlCheck.error };
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("channel_connections")
      .insert({
        room_id: parsed.data.room_id,
        provider: parsed.data.provider,
        display_name: parsed.data.display_name,
        ical_import_url: urlCheck.url.toString(),
        export_token_hash: "",
        is_enabled: true,
        last_sync_status: "idle",
      })
      .select("*")
      .single();

    if (error || !data) {
      return {
        success: false,
        error: error?.message || "Failed to save channel connection.",
      };
    }

    revalidateChannelViews();
    return { success: true, connection: data };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Failed to create channel connection.",
    };
  }
}

export async function toggleChannelConnection(input: {
  connectionId: string;
  isEnabled: boolean;
}) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin
      .from("channel_connections")
      .update({
        is_enabled: input.isEnabled,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.connectionId);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateChannelViews();
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to update connection.",
    };
  }
}

export async function deleteChannelConnection(connectionId: string) {
  try {
    await requireAdmin();
    const admin = createAdminClient();

    // Remove OTA sync blocks tied to this connection cleanly in both Postgres & Local Dev Mode
    await admin
      .from("room_blocks")
      .delete()
      .eq("channel_connection_id", connectionId);

    const { error } = await admin
      .from("channel_connections")
      .delete()
      .eq("id", connectionId);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateChannelViews();
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to delete connection.",
    };
  }
}

export async function triggerChannelSyncNow(connectionId: string) {
  try {
    await requireAdmin();
    const result = await syncSingleIcalConnection(connectionId);
    revalidateChannelViews();
    return result;
  } catch (err) {
    return {
      connectionId,
      success: false,
      eventsProcessed: 0,
      blocksCreated: 0,
      blocksRemoved: 0,
      message: err instanceof Error ? err.message : "Sync failed.",
    };
  }
}

export async function triggerSyncAllChannels() {
  try {
    await requireAdmin();
    const results = await syncAllEnabledIcalConnections();
    revalidateChannelViews();
    return { success: true, results };
  } catch (err) {
    return {
      success: false,
      results: [],
      error: err instanceof Error ? err.message : "Bulk sync failed.",
    };
  }
}

export async function generateChannelApiKeyAction() {
  try {
    await requireAdmin();
    const plaintextKey = await rotateChannelApiKey();
    revalidatePath("/admin/channels");
    return { success: true, plaintextKey };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Failed to rotate Channel Manager API key.",
    };
  }
}

export async function generateCronSyncTokenAction() {
  try {
    await requireAdmin();
    const plaintextToken = await rotateCronSyncToken();
    revalidatePath("/admin/channels");
    return { success: true, plaintextToken };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Failed to rotate cron sync token.",
    };
  }
}

export async function rotateIcalSigningKeyAction(roomIds: string[]) {
  try {
    await requireAdmin();
    await rotateIcalSigningSecret();
    const tokens: Record<string, string> = {};
    for (const id of roomIds) {
      tokens[id] = await signRoomIcalToken(id);
    }
    revalidatePath("/admin/channels");
    return { success: true, tokens };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Failed to rotate iCal signing key.",
    };
  }
}
