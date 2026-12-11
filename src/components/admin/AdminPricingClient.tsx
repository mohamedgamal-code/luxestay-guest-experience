"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  TrendingUp,
  Tag,
  Gift,
  Plus,
  Trash2,
  Power,
  AlertTriangle,
  Loader2,
  CalendarRange,
} from "lucide-react";
import {
  createRateRule,
  toggleRateRuleActive,
  deleteRateRule,
  createPromoCode,
  togglePromoCodeActive,
  deletePromoCode,
  createStayAddon,
  toggleStayAddonActive,
  deleteStayAddon,
} from "@/lib/services/adminPricingAction";
import {
  issueComplimentaryVoucher,
  voidGiftVoucher,
} from "@/lib/services/adminVoucherAction";
import { formatCurrency } from "@/lib/utils";
import type {
  AddonPricingMode,
  PromoCodeRecord,
  PromoDiscountType,
  RateAdjustmentType,
  RateRuleRecord,
  RateRuleType,
  StayAddonRecord,
} from "@/lib/types/revenue";
import type { GiftVoucherRecord } from "@/lib/types/vouchers";

interface RoomOption {
  id: string;
  name: string;
  category: string;
  price_per_night: number;
}

interface AdminPricingClientProps {
  rooms: RoomOption[];
  initialRateRules: RateRuleRecord[];
  initialPromoCodes: PromoCodeRecord[];
  initialStayAddons: StayAddonRecord[];
  initialGiftVouchers?: GiftVoucherRecord[];
  currency: string;
  schemaReady: boolean;
}

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type TabKey = "rates" | "promos" | "addons" | "vouchers";

export default function AdminPricingClient({
  rooms,
  initialRateRules,
  initialPromoCodes,
  initialStayAddons,
  initialGiftVouchers = [],
  currency,
  schemaReady,
}: AdminPricingClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>("rates");
  const [isPending, startTransition] = useTransition();

  const [rateRules, setRateRules] = useState<RateRuleRecord[]>(initialRateRules);
  const [promoCodes, setPromoCodes] =
    useState<PromoCodeRecord[]>(initialPromoCodes);
  const [stayAddons, setStayAddons] =
    useState<StayAddonRecord[]>(initialStayAddons);
  const [giftVouchers, setGiftVouchers] =
    useState<GiftVoucherRecord[]>(initialGiftVouchers);

  // --- Gift Voucher Form State ---
  const [voucherAmountDollars, setVoucherAmountDollars] = useState("250");
  const [voucherRecipientName, setVoucherRecipientName] = useState("");
  const [voucherRecipientEmail, setVoucherRecipientEmail] = useState("");
  const [voucherMessage, setVoucherMessage] = useState("");

  // --- Rate Rule Form State ---
  const [ruleName, setRuleName] = useState("");
  const [ruleRoomId, setRuleRoomId] = useState("");
  const [ruleType, setRuleType] = useState<RateRuleType>("seasonal");
  const [adjType, setAdjType] = useState<RateAdjustmentType>("percent");
  const [adjInput, setAdjInput] = useState("15");
  const [ruleStartDate, setRuleStartDate] = useState("");
  const [ruleEndDate, setRuleEndDate] = useState("");
  const [ruleDays, setRuleDays] = useState<number[]>([5, 6]);
  const [ruleMinNights, setRuleMinNights] = useState("1");
  const [rulePriority, setRulePriority] = useState("20");

  // --- Promo Code Form State ---
  const [promoCodeInput, setPromoCodeInput] = useState("");
  const [promoDescription, setPromoDescription] = useState("");
  const [promoDiscountType, setPromoDiscountType] =
    useState<PromoDiscountType>("percent");
  const [promoValueInput, setPromoValueInput] = useState("10");
  const [promoMinNights, setPromoMinNights] = useState("1");
  const [promoValidFrom, setPromoValidFrom] = useState("");
  const [promoValidTo, setPromoValidTo] = useState("");
  const [promoMaxUses, setPromoMaxUses] = useState("");

  // --- Stay Add-On Form State ---
  const [addonName, setAddonName] = useState("");
  const [addonDescription, setAddonDescription] = useState("");
  const [addonPriceDollars, setAddonPriceDollars] = useState("45");
  const [addonMode, setAddonMode] = useState<AddonPricingMode>("per_stay");
  const [addonSortOrder, setAddonSortOrder] = useState("10");

  const roomNameById = new Map(rooms.map((r) => [r.id, r.name]));

  const handleIssueVoucher = (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = Math.round(Number(voucherAmountDollars) * 100);
    if (!Number.isFinite(amountCents) || amountCents < 2500) {
      toast.error("Minimum voucher value is CA$25.");
      return;
    }
    startTransition(async () => {
      const res = await issueComplimentaryVoucher({
        amountCents,
        recipientName: voucherRecipientName,
        recipientEmail: voucherRecipientEmail,
        personalMessage: voucherMessage,
        sendEmail: true,
      });
      if (!res.success || !res.voucher) {
        toast.error(res.error || "Could not issue voucher.");
        return;
      }
      setGiftVouchers((prev) => [res.voucher!, ...prev]);
      setVoucherRecipientName("");
      setVoucherRecipientEmail("");
      setVoucherMessage("");
      toast.success(`Issued gift voucher ${res.voucher.code}!`);
      router.refresh();
    });
  };

  const handleVoidVoucher = (id: string, code: string) => {
    if (!confirm(`Void gift voucher ${code}? It can no longer be redeemed.`)) {
      return;
    }
    startTransition(async () => {
      const res = await voidGiftVoucher(id);
      if (!res.success) {
        toast.error(res.error || "Could not void voucher.");
        return;
      }
      setGiftVouchers((prev) =>
        prev.map((v) => (v.id === id ? { ...v, status: "void" } : v))
      );
      toast.success(`Voucher ${code} voided.`);
      router.refresh();
    });
  };

  const toggleRuleDay = (day: number) => {
    setRuleDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()
    );
  };

  // --- Rate Rule Handlers ---
  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    const numericVal = Number(adjInput);
    if (!Number.isFinite(numericVal)) {
      toast.error("Please enter a valid adjustment number.");
      return;
    }

    const adjustment_value =
      adjType === "percent"
        ? Math.round(numericVal)
        : Math.round(numericVal * 100);

    startTransition(async () => {
      const res = await createRateRule({
        name: ruleName.trim(),
        room_id: ruleRoomId || null,
        rule_type: ruleType,
        adjustment_type: adjType,
        adjustment_value,
        start_date: ruleType === "seasonal" && ruleStartDate ? ruleStartDate : null,
        end_date: ruleType === "seasonal" && ruleEndDate ? ruleEndDate : null,
        days_of_week: ruleType === "weekend" ? ruleDays : [],
        min_nights:
          ruleType === "los_discount"
            ? Math.max(2, Number(ruleMinNights) || 2)
            : Math.max(1, Number(ruleMinNights) || 1),
        priority: Number(rulePriority) || 10,
        is_active: true,
      });

      if (!res.success || !res.rule) {
        toast.error(res.error || "Could not create rate rule.");
        return;
      }

      setRateRules((prev) =>
        [res.rule as RateRuleRecord, ...prev].sort(
          (a, b) => b.priority - a.priority
        )
      );
      setRuleName("");
      toast.success("Dynamic rate rule created.");
      router.refresh();
    });
  };

  const handleToggleRule = (rule: RateRuleRecord) => {
    startTransition(async () => {
      const next = !rule.is_active;
      const res = await toggleRateRuleActive(rule.id, next);
      if (!res.success) {
        toast.error(res.error || "Failed to update rate rule.");
        return;
      }
      setRateRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, is_active: next } : r))
      );
      toast.success(next ? "Rate rule activated." : "Rate rule paused.");
      router.refresh();
    });
  };

  const handleDeleteRule = (id: string) => {
    startTransition(async () => {
      const res = await deleteRateRule(id);
      if (!res.success) {
        toast.error(res.error || "Failed to delete rate rule.");
        return;
      }
      setRateRules((prev) => prev.filter((r) => r.id !== id));
      toast.success("Rate rule deleted.");
      router.refresh();
    });
  };

  // --- Promo Code Handlers ---
  const handleCreatePromo = (e: React.FormEvent) => {
    e.preventDefault();
    const numericVal = Number(promoValueInput);
    if (!Number.isFinite(numericVal) || numericVal <= 0) {
      toast.error("Please enter a positive discount value.");
      return;
    }

    const discount_value =
      promoDiscountType === "percent"
        ? Math.round(numericVal)
        : Math.round(numericVal * 100);

    startTransition(async () => {
      const res = await createPromoCode({
        code: promoCodeInput.trim().toUpperCase(),
        description: promoDescription.trim(),
        discount_type: promoDiscountType,
        discount_value,
        min_nights: Math.max(1, Number(promoMinNights) || 1),
        valid_from: promoValidFrom || null,
        valid_to: promoValidTo || null,
        max_uses: promoMaxUses ? Math.max(1, Number(promoMaxUses)) : null,
        is_active: true,
      });

      if (!res.success || !res.promo) {
        toast.error(res.error || "Could not create promo code.");
        return;
      }

      setPromoCodes((prev) => [res.promo as PromoCodeRecord, ...prev]);
      setPromoCodeInput("");
      setPromoDescription("");
      toast.success(`Promo code ${(res.promo as PromoCodeRecord).code} created.`);
      router.refresh();
    });
  };

  const handleTogglePromo = (promo: PromoCodeRecord) => {
    startTransition(async () => {
      const next = !promo.is_active;
      const res = await togglePromoCodeActive(promo.id, next);
      if (!res.success) {
        toast.error(res.error || "Failed to update promo code.");
        return;
      }
      setPromoCodes((prev) =>
        prev.map((p) => (p.id === promo.id ? { ...p, is_active: next } : p))
      );
      toast.success(next ? "Promo code activated." : "Promo code disabled.");
      router.refresh();
    });
  };

  const handleDeletePromo = (id: string) => {
    startTransition(async () => {
      const res = await deletePromoCode(id);
      if (!res.success) {
        toast.error(res.error || "Failed to delete promo code.");
        return;
      }
      setPromoCodes((prev) => prev.filter((p) => p.id !== id));
      toast.success("Promo code deleted.");
      router.refresh();
    });
  };

  // --- Stay Add-On Handlers ---
  const handleCreateAddon = (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(addonPriceDollars);
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      toast.error("Please enter a valid price.");
      return;
    }

    startTransition(async () => {
      const res = await createStayAddon({
        name: addonName.trim(),
        description: addonDescription.trim(),
        price_cents: Math.round(numericPrice * 100),
        pricing_mode: addonMode,
        sort_order: Number(addonSortOrder) || 0,
        is_active: true,
      });

      if (!res.success || !res.addon) {
        toast.error(res.error || "Could not create stay add-on.");
        return;
      }

      setStayAddons((prev) =>
        [...prev, res.addon as StayAddonRecord].sort(
          (a, b) => a.sort_order - b.sort_order
        )
      );
      setAddonName("");
      setAddonDescription("");
      toast.success("Stay add-on added to checkout.");
      router.refresh();
    });
  };

  const handleToggleAddon = (addon: StayAddonRecord) => {
    startTransition(async () => {
      const next = !addon.is_active;
      const res = await toggleStayAddonActive(addon.id, next);
      if (!res.success) {
        toast.error(res.error || "Failed to update add-on.");
        return;
      }
      setStayAddons((prev) =>
        prev.map((a) => (a.id === addon.id ? { ...a, is_active: next } : a))
      );
      toast.success(next ? "Add-on visible at checkout." : "Add-on hidden.");
      router.refresh();
    });
  };

  const handleDeleteAddon = (id: string) => {
    startTransition(async () => {
      const res = await deleteStayAddon(id);
      if (!res.success) {
        toast.error(res.error || "Failed to delete add-on.");
        return;
      }
      setStayAddons((prev) => prev.filter((a) => a.id !== id));
      toast.success("Add-on deleted.");
      router.refresh();
    });
  };

  function formatRuleAdjustment(rule: RateRuleRecord): string {
    if (rule.adjustment_type === "percent") {
      return `${rule.adjustment_value >= 0 ? "+" : ""}${rule.adjustment_value}%`;
    }
    if (rule.adjustment_type === "override_cents") {
      return `${formatCurrency(rule.adjustment_value, currency)} / night`;
    }
    const sign = rule.adjustment_value >= 0 ? "+" : "-";
    return `${sign}${formatCurrency(Math.abs(rule.adjustment_value), currency)} / night`;
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-outline-variant pb-6">
        <div>
          <p className="font-label text-label-sm uppercase text-secondary mb-1">
            Revenue &amp; Yield Controls
          </p>
          <h1 className="font-headline text-display-md-mobile md:text-headline-lg text-on-surface">
            Dynamic Pricing, Promos &amp; Add-Ons
          </h1>
          <p className="font-body text-body-md text-on-surface-variant mt-1">
            Manage seasonal or weekend nightly adjustments, direct-booking promo
            codes, and curated checkout enhancements.
          </p>
        </div>

        {/* Summary Counters */}
        <div className="flex flex-wrap gap-3">
          <div className="rounded-md bg-surface-container-lowest border border-outline-variant px-4 py-2.5">
            <p className="font-label text-[10px] uppercase text-on-surface-variant">
              Active Rules
            </p>
            <p className="font-headline text-headline-md text-primary tabular-nums">
              {rateRules.filter((r) => r.is_active).length}
            </p>
          </div>
          <div className="rounded-md bg-surface-container-lowest border border-outline-variant px-4 py-2.5">
            <p className="font-label text-[10px] uppercase text-on-surface-variant">
              Active Promos
            </p>
            <p className="font-headline text-headline-md text-primary tabular-nums">
              {promoCodes.filter((p) => p.is_active).length}
            </p>
          </div>
          <div className="rounded-md bg-surface-container-lowest border border-outline-variant px-4 py-2.5">
            <p className="font-label text-[10px] uppercase text-on-surface-variant">
              Live Add-Ons
            </p>
            <p className="font-headline text-headline-md text-primary tabular-nums">
              {stayAddons.filter((a) => a.is_active).length}
            </p>
          </div>
        </div>
      </div>

      {!schemaReady && (
        <div className="rounded-md bg-secondary-container/60 border border-secondary/30 p-4 flex items-start gap-3 text-on-secondary-container">
          <AlertTriangle className="h-5 w-5 text-secondary shrink-0 mt-0.5" />
          <div className="font-body text-body-sm">
            <p className="font-semibold">
              Dynamic pricing tables have not been migrated in Supabase yet.
            </p>
            <p className="mt-0.5">
              Run{" "}
              <code className="font-label text-xs">
                supabase/migrations/20261210_dynamic_pricing_promos_addons.sql
              </code>{" "}
              via the Setup Wizard or Supabase SQL editor to enable saving.
            </p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-outline-variant pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("rates")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full font-body text-label-lg transition-colors ${
            activeTab === "rates"
              ? "bg-primary text-on-primary"
              : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          Rate Rules ({rateRules.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("promos")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full font-body text-label-lg transition-colors ${
            activeTab === "promos"
              ? "bg-primary text-on-primary"
              : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
          }`}
        >
          <Tag className="h-4 w-4" />
          Promo Codes ({promoCodes.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("addons")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full font-body text-label-lg transition-colors ${
            activeTab === "addons"
              ? "bg-primary text-on-primary"
              : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
          }`}
        >
          <Gift className="h-4 w-4" />
          Stay Add-Ons ({stayAddons.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("vouchers")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-full font-body text-label-lg transition-colors ${
            activeTab === "vouchers"
              ? "bg-primary text-on-primary"
              : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
          }`}
        >
          <Gift className="h-4 w-4" />
          Gift Vouchers ({giftVouchers.length})
        </button>
      </div>

      {/* TAB 1: DYNAMIC RATE RULES */}
      {activeTab === "rates" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateRule}
            className="lg:col-span-5 bg-surface-container-lowest rounded-md border border-outline-variant p-6 space-y-4"
          >
            <h2 className="font-headline text-headline-md text-on-surface">
              Add Dynamic Rate Rule
            </h2>

            <div className="space-y-1.5">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Rule Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Summer Peak (+20%) or Weekend Fri–Sat"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Rule Type
                </label>
                <select
                  value={ruleType}
                  onChange={(e) => setRuleType(e.target.value as RateRuleType)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                >
                  <option value="seasonal">Seasonal Dates</option>
                  <option value="weekend">Days of Week</option>
                  <option value="los_discount">Length of Stay</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Applies To Suite
                </label>
                <select
                  value={ruleRoomId}
                  onChange={(e) => setRuleRoomId(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                >
                  <option value="">All Suites</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Adjustment Mode
                </label>
                <select
                  value={adjType}
                  onChange={(e) =>
                    setAdjType(e.target.value as RateAdjustmentType)
                  }
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                >
                  <option value="percent">Percent (+/- %)</option>
                  <option value="fixed_cents">Fixed (+/- {currency})</option>
                  <option value="override_cents">
                    Nightly Override ({currency})
                  </option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  {adjType === "percent"
                    ? "Percent (e.g. 15 or -10)"
                    : adjType === "override_cents"
                      ? `Nightly Rate (${currency})`
                      : `Delta (${currency}, e.g. 40 or -25)`}
                </label>
                <input
                  type="number"
                  step={adjType === "percent" ? "1" : "0.01"}
                  required
                  value={adjInput}
                  onChange={(e) => setAdjInput(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            {ruleType === "seasonal" && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={ruleStartDate}
                    onChange={(e) => setRuleStartDate(e.target.value)}
                    className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={ruleEndDate}
                    onChange={(e) => setRuleEndDate(e.target.value)}
                    className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
            )}

            {ruleType === "weekend" && (
              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Nights of Week
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAY_LABELS.map((label, idx) => {
                    const active = ruleDays.includes(idx);
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => toggleRuleDay(idx)}
                        className={`px-2.5 py-1 rounded-sm font-label text-[11px] uppercase border transition-colors ${
                          active
                            ? "bg-primary text-on-primary border-primary"
                            : "bg-surface-bright text-on-surface-variant border-outline-variant hover:border-primary"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Min Nights
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={ruleMinNights}
                  onChange={(e) => setRuleMinNights(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Priority (0–100)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={rulePriority}
                  onChange={(e) => setRulePriority(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isPending}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2.5 font-body text-label-lg transition-colors disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Save Rate Rule
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {rateRules.length === 0 ? (
              <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-8 text-center font-body text-body-md text-on-surface-variant">
                No dynamic rate rules configured yet. Base suite nightly rates
                apply to all dates.
              </div>
            ) : (
              rateRules.map((rule) => (
                <div
                  key={rule.id}
                  className={`rounded-md bg-surface-container-lowest border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    rule.is_active
                      ? "border-outline-variant"
                      : "border-outline-variant/50 opacity-65"
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-body text-title-md text-on-surface">
                        {rule.name}
                      </span>
                      <span
                        className={`font-label text-[10px] uppercase px-2 py-0.5 rounded-full ${
                          rule.adjustment_value < 0
                            ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                            : "bg-secondary-container text-on-secondary-container"
                        }`}
                      >
                        {formatRuleAdjustment(rule)}
                      </span>
                      <span className="font-label text-[10px] uppercase px-2 py-0.5 rounded-sm bg-surface-container-low text-on-surface-variant border border-outline-variant">
                        {rule.rule_type.replace("_", " ")}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 font-label text-[11px] text-on-surface-variant">
                      <span>
                        Scope:{" "}
                        {rule.room_id
                          ? roomNameById.get(rule.room_id) || "Specific Suite"
                          : "All Suites"}
                      </span>
                      {rule.start_date && rule.end_date && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarRange className="h-3 w-3" />
                          {rule.start_date} → {rule.end_date}
                        </span>
                      )}
                      {rule.days_of_week.length > 0 && (
                        <span>
                          Nights:{" "}
                          {rule.days_of_week
                            .map((d) => WEEKDAY_LABELS[d] ?? d)
                            .join(", ")}
                        </span>
                      )}
                      {rule.min_nights > 1 && (
                        <span>Min {rule.min_nights} nights</span>
                      )}
                      <span>Priority {rule.priority}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleToggleRule(rule)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-label text-[10px] uppercase border transition-colors ${
                        rule.is_active
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                          : "border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-primary"
                      }`}
                    >
                      <Power className="h-3 w-3" />
                      {rule.is_active ? "Active" : "Paused"}
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleDeleteRule(rule.id)}
                      aria-label={`Delete ${rule.name}`}
                      className="p-2 rounded-sm border border-outline-variant text-on-surface-variant hover:text-error hover:border-error transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PROMO CODES */}
      {activeTab === "promos" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreatePromo}
            className="lg:col-span-5 bg-surface-container-lowest rounded-md border border-outline-variant p-6 space-y-4"
          >
            <h2 className="font-headline text-headline-md text-on-surface">
              Create Promo Code
            </h2>

            <div className="space-y-1.5">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Code *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. DIRECT10 or WINTER50"
                value={promoCodeInput}
                onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-label text-label-md uppercase text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Guest-Facing Description
              </label>
              <input
                type="text"
                placeholder="e.g. 10% off direct bookings"
                value={promoDescription}
                onChange={(e) => setPromoDescription(e.target.value)}
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Discount Type
                </label>
                <select
                  value={promoDiscountType}
                  onChange={(e) =>
                    setPromoDiscountType(e.target.value as PromoDiscountType)
                  }
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                >
                  <option value="percent">Percent Off (%)</option>
                  <option value="fixed_cents">Fixed Amount ({currency})</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  {promoDiscountType === "percent"
                    ? "Percent (1–80)"
                    : `Amount (${currency})`}
                </label>
                <input
                  type="number"
                  min={1}
                  max={promoDiscountType === "percent" ? 80 : 10000}
                  step={promoDiscountType === "percent" ? "1" : "0.01"}
                  required
                  value={promoValueInput}
                  onChange={(e) => setPromoValueInput(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Min Nights
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={promoMinNights}
                  onChange={(e) => setPromoMinNights(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Max Uses (Blank = ∞)
                </label>
                <input
                  type="number"
                  min={1}
                  placeholder="Unlimited"
                  value={promoMaxUses}
                  onChange={(e) => setPromoMaxUses(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Valid From
                </label>
                <input
                  type="date"
                  value={promoValidFrom}
                  onChange={(e) => setPromoValidFrom(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Valid Until
                </label>
                <input
                  type="date"
                  value={promoValidTo}
                  onChange={(e) => setPromoValidTo(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isPending}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2.5 font-body text-label-lg transition-colors disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Create Promo Code
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {promoCodes.length === 0 ? (
              <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-8 text-center font-body text-body-md text-on-surface-variant">
                No promo codes created yet. Create a direct-booking code such as{" "}
                <strong className="font-label text-primary">DIRECT10</strong>.
              </div>
            ) : (
              promoCodes.map((promo) => (
                <div
                  key={promo.id}
                  className={`rounded-md bg-surface-container-lowest border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    promo.is_active
                      ? "border-outline-variant"
                      : "border-outline-variant/50 opacity-65"
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-label text-title-md uppercase text-primary bg-surface-container-low border border-outline-variant px-2.5 py-0.5 rounded-sm">
                        {promo.code}
                      </span>
                      <span className="font-label text-[10px] uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {promo.discount_type === "percent"
                          ? `${promo.discount_value}% Off`
                          : `${formatCurrency(promo.discount_value, currency)} Off`}
                      </span>
                    </div>
                    {promo.description && (
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {promo.description}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-3 font-label text-[11px] text-on-surface-variant">
                      <span>Min {promo.min_nights} night(s)</span>
                      <span>
                        Redeemed: {promo.times_used}
                        {promo.max_uses !== null ? ` / ${promo.max_uses}` : ""}
                      </span>
                      {(promo.valid_from || promo.valid_to) && (
                        <span>
                          Window: {promo.valid_from || "Any"} →{" "}
                          {promo.valid_to || "Any"}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleTogglePromo(promo)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-label text-[10px] uppercase border transition-colors ${
                        promo.is_active
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                          : "border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-primary"
                      }`}
                    >
                      <Power className="h-3 w-3" />
                      {promo.is_active ? "Active" : "Disabled"}
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleDeletePromo(promo.id)}
                      aria-label={`Delete ${promo.code}`}
                      className="p-2 rounded-sm border border-outline-variant text-on-surface-variant hover:text-error hover:border-error transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: STAY ADD-ONS */}
      {activeTab === "addons" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateAddon}
            className="lg:col-span-5 bg-surface-container-lowest rounded-md border border-outline-variant p-6 space-y-4"
          >
            <h2 className="font-headline text-headline-md text-on-surface">
              Add Stay Enhancement
            </h2>

            <div className="space-y-1.5">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Add-On Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Private YVR Sedan Transfer"
                value={addonName}
                onChange={(e) => setAddonName(e.target.value)}
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Description
              </label>
              <textarea
                rows={2}
                placeholder="Short editorial description shown during guest checkout..."
                value={addonDescription}
                onChange={(e) => setAddonDescription(e.target.value)}
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Price ({currency}) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={addonPriceDollars}
                  onChange={(e) => setAddonPriceDollars(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Pricing Mode
                </label>
                <select
                  value={addonMode}
                  onChange={(e) =>
                    setAddonMode(e.target.value as AddonPricingMode)
                  }
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                >
                  <option value="per_stay">Per Stay</option>
                  <option value="per_night">Per Night</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                  Sort Order
                </label>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={addonSortOrder}
                  onChange={(e) => setAddonSortOrder(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isPending}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2.5 font-body text-label-lg transition-colors disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Add Stay Enhancement
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {stayAddons.length === 0 ? (
              <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-8 text-center font-body text-body-md text-on-surface-variant">
                No checkout add-ons configured yet. Add curated upgrades like
                late check-out, airport transfers, or valet parking.
              </div>
            ) : (
              stayAddons.map((addon) => (
                <div
                  key={addon.id}
                  className={`rounded-md bg-surface-container-lowest border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    addon.is_active
                      ? "border-outline-variant"
                      : "border-outline-variant/50 opacity-65"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-body text-title-md text-on-surface">
                        {addon.name}
                      </span>
                      <span className="font-label text-[11px] uppercase px-2.5 py-0.5 rounded-full bg-surface-container-low border border-outline-variant text-primary tabular-nums">
                        {formatCurrency(addon.price_cents, currency)}{" "}
                        {addon.pricing_mode === "per_night"
                          ? "/ night"
                          : "/ stay"}
                      </span>
                    </div>
                    {addon.description && (
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {addon.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleToggleAddon(addon)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-label text-[10px] uppercase border transition-colors ${
                        addon.is_active
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                          : "border-outline-variant bg-surface-container-low text-on-surface-variant hover:text-primary"
                      }`}
                    >
                      <Power className="h-3 w-3" />
                      {addon.is_active ? "Visible" : "Hidden"}
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleDeleteAddon(addon.id)}
                      aria-label={`Delete ${addon.name}`}
                      className="p-2 rounded-sm border border-outline-variant text-on-surface-variant hover:text-error hover:border-error transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DIGITAL GIFT VOUCHERS */}
      {activeTab === "vouchers" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleIssueVoucher}
            className="lg:col-span-5 rounded-md bg-surface-container-lowest border border-outline-variant p-6 space-y-4 h-fit"
          >
            <div>
              <p className="font-label text-[10px] uppercase text-secondary">
                Complimentary / VIP Certificate
              </p>
              <h2 className="font-headline text-title-lg text-on-surface">
                Issue Gift Voucher
              </h2>
            </div>

            <div className="space-y-1.5">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Voucher Amount ({currency})
              </label>
              <input
                type="number"
                min={25}
                max={5000}
                step="1"
                required
                value={voucherAmountDollars}
                onChange={(e) => setVoucherAmountDollars(e.target.value)}
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-sm text-on-surface"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Recipient Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={voucherRecipientName}
                onChange={(e) => setVoucherRecipientName(e.target.value)}
                placeholder="VIP Guest Name"
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-sm text-on-surface"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Recipient Email
              </label>
              <input
                type="email"
                required
                value={voucherRecipientEmail}
                onChange={(e) => setVoucherRecipientEmail(e.target.value)}
                placeholder="vip@example.ca"
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-sm text-on-surface"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Personal Note (Optional)
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={voucherMessage}
                onChange={(e) => setVoucherMessage(e.target.value)}
                placeholder="Compliments of Pender & Silk..."
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-sm text-on-surface"
              />
            </div>

            <button
              type="submit"
              disabled={isPending}
              className="w-full rounded-full bg-primary hover:bg-primary-container text-on-primary py-2.5 px-5 font-body text-label-lg inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Issue &amp; Email Voucher
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {giftVouchers.length === 0 ? (
              <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-10 text-center font-body text-body-sm text-on-surface-variant">
                No gift vouchers issued yet. Guests can purchase digital
                certificates at <code className="font-mono">/gift-cards</code>,
                or issue a complimentary VIP voucher on the left.
              </div>
            ) : (
              giftVouchers.map((v) => (
                <div
                  key={v.id}
                  className="rounded-md bg-surface-container-lowest border border-outline-variant p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-label text-label-md uppercase text-primary bg-surface-container-low border border-outline-variant px-2.5 py-0.5 rounded-sm">
                        {v.code}
                      </span>
                      <span
                        className={`font-label text-[10px] uppercase px-2.5 py-0.5 rounded-full ${
                          v.status === "active"
                            ? "bg-emerald-100 text-emerald-800"
                            : v.status === "redeemed"
                              ? "bg-surface-container text-on-surface-variant"
                              : "bg-error-container text-on-error-container"
                        }`}
                      >
                        {v.status}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-on-surface">
                      Remaining:{" "}
                      <strong className="tabular-nums text-primary">
                        {formatCurrency(v.remaining_amount_cents, v.currency)}
                      </strong>{" "}
                      <span className="text-on-surface-variant text-xs">
                        / {formatCurrency(v.initial_amount_cents, v.currency)}
                      </span>
                    </p>
                    <p className="font-body text-xs text-on-surface-variant">
                      For <strong>{v.recipient_name}</strong> ({v.recipient_email}
                      ) · From {v.purchaser_name}
                    </p>
                  </div>

                  {v.status === "active" && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleVoidVoucher(v.id, v.code)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-error/40 bg-error-container/40 hover:bg-error-container px-3.5 py-1.5 font-label text-[10px] uppercase text-on-error-container transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Void
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
