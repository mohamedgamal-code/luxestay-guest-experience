import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import AdminPricingClient from "@/components/admin/AdminPricingClient";
import type {
  AddonPricingMode,
  PromoCodeRecord,
  PromoDiscountType,
  RateAdjustmentType,
  RateRuleRecord,
  RateRuleType,
  StayAddonRecord,
} from "@/lib/types/revenue";
import type {
  GiftVoucherRecord,
  GiftVoucherStatus,
} from "@/lib/types/vouchers";

export const dynamic = "force-dynamic";

export default async function AdminPricingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/pricing");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  const admin = createAdminClient();
  const [roomsRes, rulesRes, promosRes, addonsRes, vouchersRes, settings] =
    await Promise.all([
      admin
        .from("rooms")
        .select("id, name, category, price_per_night")
        .order("name", { ascending: true }),
      admin
        .from("rate_rules")
        .select("*")
        .order("priority", { ascending: false }),
      admin
        .from("promo_codes")
        .select("*")
        .order("created_at", { ascending: false }),
      admin
        .from("stay_addons")
        .select("*")
        .order("sort_order", { ascending: true }),
      admin
        .from("gift_vouchers")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500),
      getPublicHotelSettings(),
    ]);

  const rooms = (roomsRes.data ?? []).map((r: Record<string, unknown>) => ({
    id: String(r.id),
    name: String(r.name ?? "Suite"),
    category: String(r.category ?? "Suite"),
    price_per_night: Number(r.price_per_night ?? 0),
  }));

  const rateRules: RateRuleRecord[] = rulesRes.error
    ? []
    : ((rulesRes.data ?? []) as Array<Record<string, unknown>>).map((raw) => ({
        id: String(raw.id),
        name: String(raw.name ?? "Rate Rule"),
        room_id: raw.room_id ? String(raw.room_id) : null,
        rule_type: String(raw.rule_type ?? "seasonal") as RateRuleType,
        adjustment_type: String(
          raw.adjustment_type ?? "percent"
        ) as RateAdjustmentType,
        adjustment_value: Number(raw.adjustment_value ?? 0),
        start_date: raw.start_date ? String(raw.start_date).slice(0, 10) : null,
        end_date: raw.end_date ? String(raw.end_date).slice(0, 10) : null,
        days_of_week: Array.isArray(raw.days_of_week)
          ? raw.days_of_week
              .map((n) => Number(n))
              .filter((n) => Number.isInteger(n))
          : [],
        min_nights: Math.max(1, Number(raw.min_nights ?? 1) || 1),
        priority: Number(raw.priority ?? 10) || 10,
        is_active: Boolean(raw.is_active ?? true),
        created_at: raw.created_at ? String(raw.created_at) : undefined,
      }));

  const promoCodes: PromoCodeRecord[] = promosRes.error
    ? []
    : ((promosRes.data ?? []) as Array<Record<string, unknown>>).map((raw) => ({
        id: String(raw.id),
        code: String(raw.code ?? "").toUpperCase(),
        description: String(raw.description ?? ""),
        discount_type: String(
          raw.discount_type ?? "percent"
        ) as PromoDiscountType,
        discount_value: Number(raw.discount_value ?? 0),
        min_nights: Math.max(1, Number(raw.min_nights ?? 1) || 1),
        valid_from: raw.valid_from ? String(raw.valid_from).slice(0, 10) : null,
        valid_to: raw.valid_to ? String(raw.valid_to).slice(0, 10) : null,
        max_uses:
          raw.max_uses === null || raw.max_uses === undefined
            ? null
            : Number(raw.max_uses),
        times_used: Math.max(0, Number(raw.times_used ?? 0) || 0),
        is_active: Boolean(raw.is_active ?? true),
        created_at: raw.created_at ? String(raw.created_at) : undefined,
      }));

  const stayAddons: StayAddonRecord[] = addonsRes.error
    ? []
    : ((addonsRes.data ?? []) as Array<Record<string, unknown>>).map((raw) => ({
        id: String(raw.id),
        name: String(raw.name ?? "Add-On"),
        description: String(raw.description ?? ""),
        price_cents: Math.max(0, Number(raw.price_cents ?? 0) || 0),
        pricing_mode: String(raw.pricing_mode ?? "per_stay") as AddonPricingMode,
        is_active: Boolean(raw.is_active ?? true),
        sort_order: Number(raw.sort_order ?? 0) || 0,
        created_at: raw.created_at ? String(raw.created_at) : undefined,
      }));

  const giftVouchers: GiftVoucherRecord[] = vouchersRes.error
    ? []
    : ((vouchersRes.data ?? []) as Array<Record<string, unknown>>).map(
        (raw) => ({
          id: String(raw.id),
          code: String(raw.code ?? "").toUpperCase(),
          initial_amount_cents: Math.max(
            0,
            Number(raw.initial_amount_cents ?? 0) || 0
          ),
          remaining_amount_cents: Math.max(
            0,
            Number(raw.remaining_amount_cents ?? 0) || 0
          ),
          currency: String(raw.currency ?? "CAD").toUpperCase(),
          purchaser_name: String(raw.purchaser_name ?? ""),
          purchaser_email: String(raw.purchaser_email ?? ""),
          recipient_name: String(raw.recipient_name ?? ""),
          recipient_email: String(raw.recipient_email ?? ""),
          personal_message: String(raw.personal_message ?? ""),
          square_payment_id: raw.square_payment_id
            ? String(raw.square_payment_id)
            : null,
          status: (raw.status === "pending" ||
          raw.status === "redeemed" ||
          raw.status === "void"
            ? raw.status
            : "active") as GiftVoucherStatus,
          created_at: String(raw.created_at ?? ""),
        })
      );

  const schemaReady = !rulesRes.error && !promosRes.error && !addonsRes.error;

  return (
    <AdminPricingClient
      rooms={rooms}
      initialRateRules={rateRules}
      initialPromoCodes={promoCodes}
      initialStayAddons={stayAddons}
      initialGiftVouchers={giftVouchers}
      currency={settings.currency || "CAD"}
      schemaReady={schemaReady}
    />
  );
}
