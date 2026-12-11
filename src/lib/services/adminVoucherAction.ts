"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { AdminIssueVoucherSchema } from "@/lib/types/vouchers";
import { createAndDeliverGiftVoucher } from "@/lib/services/voucherService";
import { getPublicHotelSettings } from "@/lib/services/settingsService";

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

export async function issueComplimentaryVoucher(input: unknown) {
  try {
    await requireAdmin();
    const parsed = AdminIssueVoucherSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error:
          parsed.error.issues[0]?.message || "Invalid voucher details.",
      };
    }

    const settings = await getPublicHotelSettings();
    const { voucher, emailStatus } = await createAndDeliverGiftVoucher({
      amountCents: parsed.data.amountCents,
      currency: settings.currency || "CAD",
      purchaserName: `${settings.hotel_name} Concierge (Complimentary)`,
      purchaserEmail: settings.contact_email || "concierge@penderandsilk.ca",
      recipientName: parsed.data.recipientName,
      recipientEmail: parsed.data.recipientEmail,
      personalMessage: parsed.data.personalMessage,
      squarePaymentId: null,
      sendEmail: parsed.data.sendEmail,
    });

    revalidatePath("/admin/pricing");
    return { success: true, voucher, emailStatus };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Could not issue complimentary voucher.",
    };
  }
}

export async function voidGiftVoucher(voucherId: string) {
  try {
    await requireAdmin();
    const admin = createAdminClient();
    const { error } = await admin
      .from("gift_vouchers")
      .update({
        status: "void",
        updated_at: new Date().toISOString(),
      })
      .eq("id", voucherId);

    if (error) return { success: false, error: error.message };

    revalidatePath("/admin/pricing");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Could not void gift voucher.",
    };
  }
}
