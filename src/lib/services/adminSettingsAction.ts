"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  AdminSecretsUpdateSchema,
  AdminSettingsUpdateSchema,
  type SecretHints,
  type SquareEnvironmentMode,
} from "@/lib/types/payments";
import {
  HOTEL_SETTINGS_CACHE_TAG,
  readVaultSecret,
  upsertVaultSecret,
} from "@/lib/services/settingsService";
import {
  createSquareClientFromCredentials,
  formatSquareError,
} from "@/lib/square";

async function requireAdminUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("Authentication required.");
  }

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

function getLast4Hint(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 4) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

export async function saveAdminHotelSettings(input: unknown) {
  try {
    const user = await requireAdminUser();
    const parsed = AdminSettingsUpdateSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid settings payload.",
      };
    }

    const admin = createAdminClient();
    const { error } = await admin.from("hotel_settings").upsert(
      {
        id: 1,
        ...parsed.data,
        updated_at: new Date().toISOString(),
        updated_by: user.id,
      },
      { onConflict: "id" }
    );

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateTag(HOTEL_SETTINGS_CACHE_TAG, "max");
    revalidatePath("/", "layout");
    revalidatePath("/admin/settings");
    revalidatePath("/admin/dashboard");
    revalidatePath("/checkout/[id]", "page");
    revalidatePath("/profile");

    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to save settings.",
    };
  }
}

export async function saveAdminSquareSecrets(input: unknown) {
  try {
    const user = await requireAdminUser();
    const parsed = AdminSecretsUpdateSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid secrets payload.",
      };
    }

    const admin = createAdminClient();
    const { data: currentRow } = await admin
      .from("hotel_settings")
      .select("secret_hints")
      .eq("id", 1)
      .maybeSingle();

    const nextHints: SecretHints = {
      ...((currentRow?.secret_hints as SecretHints) || {}),
    };

    const {
      sandbox_access_token,
      sandbox_webhook_signature_key,
      production_access_token,
      production_webhook_signature_key,
      resend_api_key,
    } = parsed.data;

    let updatedCount = 0;

    if (sandbox_access_token) {
      await upsertVaultSecret(
        "sandbox_access_token",
        sandbox_access_token,
        "Square Sandbox Access Token"
      );
      nextHints.sandbox_access_token_last4 = getLast4Hint(sandbox_access_token);
      updatedCount++;
    }

    if (sandbox_webhook_signature_key) {
      await upsertVaultSecret(
        "sandbox_webhook_signature_key",
        sandbox_webhook_signature_key,
        "Square Sandbox Webhook Signature Key"
      );
      nextHints.sandbox_webhook_signature_key_last4 = getLast4Hint(
        sandbox_webhook_signature_key
      );
      updatedCount++;
    }

    if (production_access_token) {
      await upsertVaultSecret(
        "production_access_token",
        production_access_token,
        "Square Production Access Token"
      );
      nextHints.production_access_token_last4 = getLast4Hint(
        production_access_token
      );
      updatedCount++;
    }

    if (production_webhook_signature_key) {
      await upsertVaultSecret(
        "production_webhook_signature_key",
        production_webhook_signature_key,
        "Square Production Webhook Signature Key"
      );
      nextHints.production_webhook_signature_key_last4 = getLast4Hint(
        production_webhook_signature_key
      );
      updatedCount++;
    }

    if (resend_api_key) {
      await upsertVaultSecret(
        "resend_api_key",
        resend_api_key,
        "Resend Transactional Email API Key"
      );
      nextHints.resend_api_key_last4 = getLast4Hint(resend_api_key);
      updatedCount++;
    }

    if (updatedCount > 0) {
      const { error } = await admin.from("hotel_settings").upsert(
        {
          id: 1,
          secret_hints: nextHints,
          updated_at: new Date().toISOString(),
          updated_by: user.id,
        },
        { onConflict: "id" }
      );

      if (error) {
        return { success: false, error: error.message };
      }
    }

    revalidateTag(HOTEL_SETTINGS_CACHE_TAG, "max");
    revalidatePath("/admin/settings");

    return {
      success: true,
      updatedCount,
      secretHints: nextHints,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to save secrets to Vault.",
    };
  }
}

export async function sendAdminTestEmail(recipientEmail: string) {
  try {
    await requireAdminUser();
    const { dispatchTransactionalEmail } = await import(
      "@/lib/services/emailService"
    );
    const trimmed = recipientEmail.trim();
    if (!trimmed || !trimmed.includes("@")) {
      return { success: false, error: "Please enter a valid recipient email." };
    }
    const res = await dispatchTransactionalEmail({
      template: "test",
      recipientEmail: trimmed,
      subject: "Pender & Silk — Transactional Email Test",
      html: `<div style="font-family:sans-serif;padding:24px;color:#0D1E34;"><h2>Transactional Email Verified</h2><p>Your Pender &amp; Silk property email pipeline is active and ready to send reservation confirmations, cancellation receipts, and pre-arrival concierge notes.</p></div>`,
      text: "Transactional Email Verified — Your Pender & Silk property email pipeline is active.",
    });
    revalidatePath("/admin/housekeeping");
    if (!res.success) {
      return { success: false, error: res.error || "Test email failed." };
    }
    return { success: true, status: res.status, provider: res.provider };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to send test email.",
    };
  }
}

export async function testSquareConnection(params: {
  environment: SquareEnvironmentMode;
  accessToken?: string;
}): Promise<{
  success: boolean;
  locations?: Array<{
    id: string;
    name: string;
    currency: string;
    status: string;
    country: string;
  }>;
  error?: string;
}> {
  try {
    await requireAdminUser();

    let token = params.accessToken?.trim();
    if (!token) {
      const stored = await readVaultSecret(
        params.environment === "production"
          ? "production_access_token"
          : "sandbox_access_token"
      );
      token = stored ?? "";
    }

    if (!token) {
      return {
        success: false,
        error: `Enter or save a Square ${params.environment} Access Token first.`,
      };
    }

    const client = createSquareClientFromCredentials({
      accessToken: token,
      environment: params.environment,
    });

    const response = await client.locations.list();
    const locations = (response.locations ?? []).map((loc) => ({
      id: loc.id ?? "",
      name: loc.name ?? "Unnamed Location",
      currency: String(loc.currency ?? "CAD"),
      status: String(loc.status ?? "ACTIVE"),
      country: String(loc.country ?? "CA"),
    }));

    return {
      success: true,
      locations,
    };
  } catch (err) {
    const formatted = formatSquareError(err);
    return {
      success: false,
      error: formatted.message,
    };
  }
}
