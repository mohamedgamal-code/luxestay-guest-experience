/** @format */
"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  Loader2,
  Calendar,
  ShieldCheck,
  CreditCard,
  ExternalLink,
  CheckCircle,
  AlertTriangle,
  Lock,
  Sparkles,
  LogIn,
  User,
  Tag,
  Gift,
  Check,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import AvailabilityDatePicker from "@/components/rooms/AvailabilityDatePicker";
import WaitlistInlineForm from "@/components/rooms/WaitlistInlineForm";

const SquarePaymentForm = dynamic(
  () => import("@/components/checkout/SquarePaymentForm"),
  {
    ssr: false,
    loading: () => (
      <div className="h-44 rounded-md bg-surface-container-low border border-outline-variant flex items-center justify-center gap-2 font-label text-label-sm uppercase text-on-surface-variant">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        Loading Secure Square Payment Fields...
      </div>
    ),
  }
);
import { formatShortDisplayDate } from "@/lib/services/searchUtils";
import {
  ARRIVAL_TIME_OPTIONS,
  GuestDetailsSchema,
  validateSuiteOccupancy,
  type GuestDetailsInput,
} from "@/lib/services/guestBookingUtils";
import { formatCurrency } from "@/lib/utils";
import type {
  ActiveSquarePublicConfig,
  PaymentPlan,
  StayPricingBreakdown,
} from "@/lib/types/payments";
import type {
  DynamicPricingSummary,
  StayAddonRecord,
} from "@/lib/types/revenue";
import type { RatePlanKey } from "@/lib/services/ratePlanUtils";

interface RatePlanQuote {
  key: RatePlanKey;
  label: string;
  badge: string;
  description: string;
  isRefundable: boolean;
  requiresFullPayment: boolean;
  totalCents: number;
  nightlyRateCents: number;
}

interface RoomSnapshot {
  id: string;
  name: string;
  image_url: string;
  price_per_night: number;
  category?: string;
  min_nights?: number;
  max_nights?: number;
  max_adults?: number;
  max_children?: number;
  capacity?: number;
}

interface AvailabilityResponse {
  room: RoomSnapshot;
  available: boolean;
  dateError: string | null;
  blockedRanges: Array<{ checkIn: string; checkOut: string }>;
  pricing: StayPricingBreakdown;
  dynamicPricing?: DynamicPricingSummary;
  ratePlanQuotes?: RatePlanQuote[];
  availableAddons?: StayAddonRecord[];
  policy: {
    currency: string;
    timezone: string;
    checkinHour: number;
    checkoutHour: number;
    freeCancellationHours: number;
    requireOneNightDeposit: boolean;
    allowFullPaymentAtCheckout: boolean;
  };
  square: ActiveSquarePublicConfig;
}

function formatHour(hour: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}:00 ${period}`;
}

function CheckoutPageContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();

  const roomId = params.id as string;

  const [checkIn, setCheckIn] = useState(
    searchParams.get("checkIn") || searchParams.get("checkin") || ""
  );
  const [checkOut, setCheckOut] = useState(
    searchParams.get("checkOut") || searchParams.get("checkout") || ""
  );
  const bookingSourceCode = searchParams.get("source")?.trim() || undefined;
  const [paymentPlan, setPaymentPlan] = useState<PaymentPlan>("deposit");
  const [ratePlan, setRatePlan] = useState<RatePlanKey>("flexible");
  const [paymentMode, setPaymentMode] = useState<"embedded" | "hosted">(
    "embedded"
  );

  // Guest Details & Special Requests (enables frictionless Guest Checkout without OAuth)
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [adults, setAdults] = useState(
    Math.max(1, Number(searchParams.get("adults") || 2) || 2)
  );
  const [children, setChildren] = useState(
    Math.max(0, Number(searchParams.get("children") || 0) || 0)
  );
  const [estimatedArrivalTime, setEstimatedArrivalTime] = useState<string>(
    ARRIVAL_TIME_OPTIONS[0]
  );
  const [specialRequests, setSpecialRequests] = useState("");

  // Promo code, gift voucher & curated stay add-ons
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromoCode, setAppliedPromoCode] = useState("");
  const [voucherInput, setVoucherInput] = useState("");
  const [appliedVoucher, setAppliedVoucher] = useState<{
    code: string;
    availableBalanceCents: number;
    currency: string;
  } | null>(null);
  const [voucherError, setVoucherError] = useState<string | null>(null);
  const [checkingVoucher, setCheckingVoucher] = useState(false);
  const [redeemingVoucherOnly, setRedeemingVoucherOnly] = useState(false);
  const addonQueryKey = selectedAddonIds.join(",");

  const [data, setData] = useState<AvailabilityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [redirectingHosted, setRedirectingHosted] = useState(false);
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null);

  const toggleAddon = (addonId: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(addonId)
        ? prev.filter((id) => id !== addonId)
        : [...prev, addonId]
    );
  };

  const handleApplyPromo = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = promoInput.trim().toUpperCase();
    setAppliedPromoCode(cleaned);
    if (!cleaned) {
      toast.info("Promo code cleared.");
    }
  };

  const handleApplyVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = voucherInput.trim().toUpperCase();
    if (!cleaned) {
      setAppliedVoucher(null);
      setVoucherError(null);
      return;
    }
    setVoucherError(null);
    setCheckingVoucher(true);
    try {
      const res = await fetch("/api/gift-vouchers/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: cleaned,
          chargeNowCents: data?.pricing?.chargeNowCents ?? 0,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.valid) {
        setAppliedVoucher(null);
        setVoucherError(json.error || "Invalid gift voucher code.");
        return;
      }
      setAppliedVoucher({
        code: json.code,
        availableBalanceCents: Number(json.availableBalanceCents || 0),
        currency: String(json.currency || "CAD"),
      });
      toast.success(`Gift voucher ${json.code} applied!`);
    } catch {
      setVoucherError("Could not validate gift voucher right now.");
    } finally {
      setCheckingVoucher(false);
    }
  };

  const handleClearVoucher = () => {
    setVoucherInput("");
    setAppliedVoucher(null);
    setVoucherError(null);
  };

  const handleClearPromo = () => {
    setPromoInput("");
    setAppliedPromoCode("");
  };

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (json?.user) {
          const email = json.user.email ?? undefined;
          setUser({ id: json.user.id, email });
          if (email) {
            setGuestEmail((prev) => prev || email);
          }
        } else {
          setUser(null);
        }
      })
      .catch(() => setUser(null));
  }, []);

  useEffect(() => {
    if (!roomId) return;
    let active = true;

    async function fetchAvailabilityAndPricing() {
      setRefreshing(true);
      try {
        const qs = new URLSearchParams();
        if (checkIn) qs.set("checkIn", checkIn);
        if (checkOut) qs.set("checkOut", checkOut);
        qs.set("paymentPlan", paymentPlan);
        qs.set("ratePlan", ratePlan);
        if (appliedPromoCode) qs.set("promoCode", appliedPromoCode);
        if (addonQueryKey) qs.set("addons", addonQueryKey);

        const res = await fetch(
          `/api/rooms/${roomId}/availability?${qs.toString()}`,
          { cache: "no-store" }
        );
        if (!res.ok) {
          if (res.status === 404 && active) {
            setData(null);
          }
          return;
        }

        const json = (await res.json()) as AvailabilityResponse;
        if (!active) return;
        setData(json);

        // Auto-select hosted mode if embedded Web Payments SDK is disabled in /admin/settings
        if (!json.square.enableWebPaymentsSdk && json.square.enableHostedCheckout) {
          setPaymentMode("hosted");
        }
      } catch {
        if (active) {
          toast.error("Unable to verify suite pricing and availability.");
        }
      } finally {
        if (active) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    }

    fetchAvailabilityAndPricing();
    return () => {
      active = false;
    };
  }, [
    roomId,
    checkIn,
    checkOut,
    paymentPlan,
    ratePlan,
    appliedPromoCode,
    addonQueryKey,
  ]);

  const guestDetailsPayload = useMemo<GuestDetailsInput>(
    () => ({
      guestName: guestName.trim(),
      guestEmail: guestEmail.trim(),
      guestPhone: guestPhone.trim(),
      adults,
      children,
      estimatedArrivalTime,
      specialRequests: specialRequests.trim(),
    }),
    [
      guestName,
      guestEmail,
      guestPhone,
      adults,
      children,
      estimatedArrivalTime,
      specialRequests,
    ]
  );

  const guestValidation = useMemo(
    () => GuestDetailsSchema.safeParse(guestDetailsPayload),
    [guestDetailsPayload]
  );

  const occupancyCheck = useMemo(() => {
    if (!data?.room) return { ok: true as const };
    return validateSuiteOccupancy({
      adults,
      children,
      maxAdults: data.room.max_adults ?? data.room.capacity ?? 2,
      maxChildren: data.room.max_children ?? 0,
      capacity: data.room.capacity ?? 2,
    });
  }, [data, adults, children]);

  const datesSelected = Boolean(checkIn && checkOut);
  const canPay =
    datesSelected &&
    guestValidation.success &&
    occupancyCheck.ok &&
    Boolean(data?.available) &&
    !data?.dateError &&
    Boolean(data?.square.isConfigured) &&
    !refreshing;

  const loginReturnHref = useMemo(() => {
    const nextUrl = new URLSearchParams();
    if (checkIn) nextUrl.set("checkIn", checkIn);
    if (checkOut) nextUrl.set("checkOut", checkOut);
    const qs = nextUrl.toString();
    const target = `/checkout/${roomId}${qs ? `?${qs}` : ""}`;
    return `/login?next=${encodeURIComponent(target)}`;
  }, [roomId, checkIn, checkOut]);

  const handleHostedCheckout = async () => {
    if (!datesSelected) {
      toast.warning("Please select available check-in and check-out dates first.");
      return;
    }
    if (!guestValidation.success) {
      toast.warning(
        guestValidation.error.issues[0]?.message ||
          "Please complete your guest contact details first."
      );
      return;
    }
    if (!occupancyCheck.ok) {
      toast.warning(occupancyCheck.error);
      return;
    }
    if (!canPay || !data) {
      toast.warning("Please check your dates and guest details first.");
      return;
    }

    try {
      setRedirectingHosted(true);
      const validPromo =
        appliedPromoCode && !data.dynamicPricing?.promoError
          ? appliedPromoCode
          : undefined;
      const res = await fetch("/api/payments/square/checkout-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId: data.room.id,
          checkIn,
          checkOut,
          paymentPlan: data.pricing.paymentPlan,
          ratePlan,
          bookingSourceCode,
          promoCode: validPromo,
          addonIds: selectedAddonIds,
          guestDetails: guestValidation.data,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.url) {
        throw new Error(json.error || "Could not create Square Checkout link.");
      }

      window.location.assign(json.url);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Square Hosted Checkout failed."
      );
      setRedirectingHosted(false);
    }
  };

  if (loading) return <LoadingState />;
  if (!data?.room) return <ErrorState />;

  const { room, pricing, policy, square } = data;
  const dynamicPricing = data.dynamicPricing;
  const availableAddons = data.availableAddons ?? [];
  const validPromoForCharge =
    appliedPromoCode && !dynamicPricing?.promoError
      ? appliedPromoCode
      : undefined;
  const currency = pricing.currency || "CAD";
  const isMultiNight = datesSelected && pricing.nights > 1;

  return (
    <main className="min-h-screen bg-surface pt-28 pb-20 text-on-surface">
      <div className="max-w-6xl mx-auto px-4 md:px-8">
        {/* Navigation Breadcrumb */}
        <div className="flex items-center gap-2 font-label text-label-sm uppercase text-on-surface-variant mb-8">
          <Link href="/rooms" className="hover:text-secondary transition-colors">
            Suites
          </Link>
          <ChevronRight size={12} />
          <Link
            href={`/rooms/${room.id}`}
            className="hover:text-secondary transition-colors"
          >
            {room.name}
          </Link>
          <ChevronRight size={12} />
          <span className="text-primary">Checkout</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Side: Stay Dates, Payment Plan & Square Checkout */}
          <div className="lg:col-span-8 space-y-6">
            {/* 1. Stay Details */}
            <section className="bg-surface-container-lowest rounded-md p-6 md:p-8 border border-outline-variant space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="bg-secondary-container p-2 rounded-sm text-secondary">
                    <Calendar size={18} />
                  </div>
                  <div>
                    <h2 className="font-headline text-headline-md text-on-surface">
                      Stay Dates
                    </h2>
                    <p className="font-label text-[10px] uppercase text-on-surface-variant">
                      Check-in {formatHour(policy.checkinHour)} · Check-out{" "}
                      {formatHour(policy.checkoutHour)} ({policy.timezone})
                    </p>
                  </div>
                </div>
                {datesSelected && !refreshing && (
                  <span
                    className={`font-label text-[10px] uppercase px-3 py-1 rounded-full border ${
                      data.available && !data.dateError
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                        : "bg-error-container text-on-error-container border-error/30"
                    }`}
                  >
                    {data.available && !data.dateError
                      ? "Available"
                      : "Unavailable"}
                  </span>
                )}
              </div>

              {/* Selected Dates Summary Tiles */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-sm bg-surface-container-low border border-outline-variant px-4 py-3">
                  <p className="font-label text-[10px] uppercase text-on-surface-variant">
                    Check-In
                  </p>
                  <p className="font-body text-title-md text-primary mt-0.5 tabular-nums">
                    {checkIn ? formatShortDisplayDate(checkIn) : "Select date"}
                  </p>
                </div>
                <div className="rounded-sm bg-surface-container-low border border-outline-variant px-4 py-3">
                  <p className="font-label text-[10px] uppercase text-on-surface-variant">
                    Check-Out
                  </p>
                  <p className="font-body text-title-md text-primary mt-0.5 tabular-nums">
                    {checkOut
                      ? formatShortDisplayDate(checkOut)
                      : "Select date"}
                  </p>
                </div>
              </div>

              {/* Visual 2-Month Blocked-Date Calendar Picker */}
              <div className="rounded-md border border-outline-variant bg-surface-bright p-4 md:p-5">
                <AvailabilityDatePicker
                  checkIn={checkIn}
                  checkOut={checkOut}
                  onChange={({ checkIn: nextIn, checkOut: nextOut }) => {
                    setCheckIn(nextIn);
                    setCheckOut(nextOut);
                  }}
                  blockedRanges={data.blockedRanges}
                  nightlyRate={room.price_per_night}
                  currency={currency}
                  minNights={room.min_nights ?? 1}
                  maxNights={room.max_nights ?? 60}
                  monthsToShow={2}
                />
              </div>

              {data.dateError && (
                <div className="space-y-3">
                  <div className="flex items-center gap-3 rounded-sm bg-error-container border border-error/30 p-3.5 font-body text-body-sm text-on-error-container">
                    <AlertTriangle className="h-4 w-4 text-error shrink-0" />
                    <span>{data.dateError}</span>
                  </div>
                  <WaitlistInlineForm
                    roomId={room.id}
                    roomName={room.name}
                    checkIn={checkIn}
                    checkOut={checkOut}
                    defaultName={guestName}
                    defaultEmail={guestEmail}
                  />
                </div>
              )}
            </section>

            {/* 2. Guest Details & Special Requests (No Account Required) */}
            <section className="bg-surface-container-lowest rounded-md p-6 md:p-8 border border-outline-variant space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="bg-secondary-container p-2 rounded-sm text-secondary">
                    <User size={18} />
                  </div>
                  <div>
                    <h2 className="font-headline text-headline-md text-on-surface">
                      Guest Details &amp; Requests
                    </h2>
                    <p className="font-label text-[10px] uppercase text-on-surface-variant">
                      No account required — confirmation code issued immediately
                    </p>
                  </div>
                </div>

                {!user && (
                  <Link
                    href={loginReturnHref}
                    className="inline-flex items-center gap-1.5 font-label text-label-sm uppercase text-primary hover:text-secondary transition-colors"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    Returning guest? Sign in
                  </Link>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="guest-name"
                    className="font-label text-[10px] uppercase text-on-surface-variant block"
                  >
                    Primary Guest Full Name *
                  </label>
                  <input
                    id="guest-name"
                    type="text"
                    required
                    placeholder="e.g. Claire Tremblay"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="guest-email"
                    className="font-label text-[10px] uppercase text-on-surface-variant block"
                  >
                    Email Address (for receipt &amp; lookup) *
                  </label>
                  <input
                    id="guest-email"
                    type="email"
                    required
                    placeholder="you@example.ca"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="guest-phone"
                    className="font-label text-[10px] uppercase text-on-surface-variant block"
                  >
                    Mobile Phone *
                  </label>
                  <input
                    id="guest-phone"
                    type="tel"
                    required
                    placeholder="+1 604 555 0199"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="arrival-time"
                    className="font-label text-[10px] uppercase text-on-surface-variant block"
                  >
                    Estimated Arrival Time
                  </label>
                  <select
                    id="arrival-time"
                    value={estimatedArrivalTime}
                    onChange={(e) => setEstimatedArrivalTime(e.target.value)}
                    className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                  >
                    {ARRIVAL_TIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="guest-adults"
                    className="font-label text-[10px] uppercase text-on-surface-variant block"
                  >
                    Adults (Max {room.max_adults ?? room.capacity ?? 2})
                  </label>
                  <input
                    id="guest-adults"
                    type="number"
                    min={1}
                    max={room.max_adults ?? room.capacity ?? 2}
                    value={adults}
                    onChange={(e) =>
                      setAdults(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="guest-children"
                    className="font-label text-[10px] uppercase text-on-surface-variant block"
                  >
                    Children (Max {room.max_children ?? 0})
                  </label>
                  <input
                    id="guest-children"
                    type="number"
                    min={0}
                    max={room.max_children ?? 0}
                    disabled={(room.max_children ?? 0) === 0}
                    value={children}
                    onChange={(e) =>
                      setChildren(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="special-requests"
                  className="font-label text-[10px] uppercase text-on-surface-variant block"
                >
                  Special Requests (Optional)
                </label>
                <textarea
                  id="special-requests"
                  rows={3}
                  maxLength={600}
                  placeholder="Pillow preferences, dietary notes, anniversary setup, accessibility needs, or YVR transfer inquiry..."
                  value={specialRequests}
                  onChange={(e) => setSpecialRequests(e.target.value)}
                  className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              {!occupancyCheck.ok && (
                <div className="flex items-center gap-2.5 rounded-sm bg-error-container border border-error/30 p-3 text-xs text-on-error-container">
                  <AlertTriangle className="h-4 w-4 text-error shrink-0" />
                  <span>{occupancyCheck.error}</span>
                </div>
              )}
            </section>

            {/* 2b. Curated Stay Add-Ons */}
            {availableAddons.length > 0 && (
              <section className="bg-surface-container-lowest rounded-md p-6 md:p-8 border border-outline-variant space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="bg-secondary-container p-2 rounded-sm text-secondary">
                      <Gift size={18} />
                    </div>
                    <div>
                      <h2 className="font-headline text-headline-md text-on-surface">
                        Curated Stay Enhancements
                      </h2>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        Personalize your arrival with private transfers, late
                        departure, or in-suite offerings.
                      </p>
                    </div>
                  </div>
                  {selectedAddonIds.length > 0 && (
                    <span className="font-label text-[10px] uppercase px-2.5 py-1 rounded-full bg-secondary-container text-on-secondary-container">
                      {selectedAddonIds.length} Selected
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {availableAddons.map((addon) => {
                    const isSelected = selectedAddonIds.includes(addon.id);
                    const unitLabel =
                      addon.pricing_mode === "per_night"
                        ? "/ night"
                        : "/ stay";
                    const estimatedTotal =
                      addon.pricing_mode === "per_night" && datesSelected
                        ? addon.price_cents * pricing.nights
                        : addon.price_cents;

                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() => toggleAddon(addon.id)}
                        className={`text-left p-4 rounded-md border transition-all flex flex-col justify-between gap-3 ${
                          isSelected
                            ? "border-primary bg-surface-container-low ring-1 ring-primary"
                            : "border-outline-variant bg-surface-bright hover:border-primary/60"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <p className="font-body text-title-md text-on-surface">
                              {addon.name}
                            </p>
                            {addon.description && (
                              <p className="font-body text-body-sm text-on-surface-variant leading-snug">
                                {addon.description}
                              </p>
                            )}
                          </div>
                          <span
                            className={`w-5 h-5 rounded-sm border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                              isSelected
                                ? "bg-primary border-primary text-on-primary"
                                : "border-outline bg-surface-container-lowest"
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5" />}
                          </span>
                        </div>

                        <div className="flex items-baseline justify-between pt-2 border-t border-outline-variant/60">
                          <span className="font-label text-label-sm uppercase text-primary tabular-nums">
                            +{formatCurrency(addon.price_cents, currency)}{" "}
                            <span className="text-on-surface-variant">
                              {unitLabel}
                            </span>
                          </span>
                          {isSelected &&
                            addon.pricing_mode === "per_night" &&
                            datesSelected &&
                            pricing.nights > 1 && (
                              <span className="font-label text-[10px] uppercase text-secondary tabular-nums">
                                {formatCurrency(estimatedTotal, currency)} total
                              </span>
                            )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 2c. Choose Your Rate Plan */}
            {datesSelected &&
              data.ratePlanQuotes &&
              data.ratePlanQuotes.length > 0 && (
                <section className="bg-surface-container-lowest rounded-md p-6 md:p-8 border border-outline-variant space-y-5">
                  <div className="flex items-center gap-3">
                    <div className="bg-secondary-container p-2 rounded-sm text-secondary">
                      <Tag size={18} />
                    </div>
                    <div>
                      <h2 className="font-headline text-headline-md text-on-surface">
                        Choose Your Rate Plan
                      </h2>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        Select flexible cancellation, save 12% with Advance
                        Purchase, or include daily dim sum breakfast.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                    {data.ratePlanQuotes.map((plan) => {
                      const active = ratePlan === plan.key;
                      return (
                        <button
                          key={plan.key}
                          type="button"
                          onClick={() => {
                            setRatePlan(plan.key);
                            if (plan.requiresFullPayment) {
                              setPaymentPlan("full");
                            }
                          }}
                          className={`text-left p-4 rounded-md border transition-all flex flex-col justify-between gap-3 ${
                            active
                              ? "border-primary bg-surface-container-low ring-1 ring-primary"
                              : "border-outline-variant bg-surface-bright hover:border-primary/60"
                          }`}
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`font-label text-[10px] uppercase px-2 py-0.5 rounded-full ${
                                  plan.key === "non_refundable"
                                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                                    : plan.key === "breakfast_included"
                                      ? "bg-secondary-container text-on-secondary-container"
                                      : "bg-surface-container text-primary"
                                }`}
                              >
                                {plan.badge}
                              </span>
                              {active && (
                                <Check className="h-4 w-4 text-primary shrink-0" />
                              )}
                            </div>
                            <p className="font-body text-title-md text-on-surface pt-0.5">
                              {plan.label}
                            </p>
                            <p className="font-body text-body-sm text-on-surface-variant leading-snug">
                              {plan.description}
                            </p>
                          </div>

                          <div className="pt-2.5 border-t border-outline-variant/60">
                            <p className="font-headline text-title-lg text-primary tabular-nums">
                              {formatCurrency(plan.totalCents, currency)}
                            </p>
                            <p className="font-label text-[10px] uppercase text-on-surface-variant tabular-nums">
                              {formatCurrency(plan.nightlyRateCents, currency)}{" "}
                              / night incl. tax
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

            {/* 3. Deposit vs Full Stay Choice (shown for refundable multi-night stays) */}
            {isMultiNight &&
              ratePlan !== "non_refundable" &&
              policy.requireOneNightDeposit &&
              policy.allowFullPaymentAtCheckout && (
                <section className="bg-surface-container-lowest rounded-md p-6 md:p-8 border border-outline-variant">
                  <div className="flex items-center gap-3 mb-6">
                    <div className="bg-secondary-container p-2 rounded-sm text-secondary">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <h2 className="font-headline text-headline-md text-on-surface">
                        Payment Schedule
                      </h2>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        A 1-night deposit secures your suite. Settle any remaining
                        balance online anytime or upon arrival.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() => setPaymentPlan("deposit")}
                      className={`text-left p-5 rounded-md border-2 transition-all ${
                        paymentPlan === "deposit"
                          ? "border-primary bg-surface-container-low"
                          : "border-outline-variant bg-surface-bright hover:border-primary/60"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-body text-title-md text-on-surface">
                          Pay 1-Night Deposit Now
                        </span>
                        <span className="font-label text-[10px] uppercase px-2 py-0.5 rounded-sm bg-secondary-container text-on-secondary-container">
                          Default
                        </span>
                      </div>
                      <p className="font-headline text-headline-md text-primary tabular-nums">
                        {formatCurrency(pricing.depositCents, currency)}
                      </p>
                      <p className="font-body text-body-sm text-on-surface-variant mt-1">
                        Remaining{" "}
                        {formatCurrency(
                          Math.max(0, pricing.totalCents - pricing.depositCents),
                          currency
                        )}{" "}
                        due at property or via Square link.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPaymentPlan("full")}
                      className={`text-left p-5 rounded-md border-2 transition-all ${
                        paymentPlan === "full"
                          ? "border-primary bg-surface-container-low"
                          : "border-outline-variant bg-surface-bright hover:border-primary/60"
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-body text-title-md text-on-surface">
                          Pay Full Stay Now
                        </span>
                        <span className="font-label text-[10px] uppercase px-2 py-0.5 rounded-sm bg-emerald-100 text-emerald-800">
                          {pricing.nights} Nights
                        </span>
                      </div>
                      <p className="font-headline text-headline-md text-primary tabular-nums">
                        {formatCurrency(pricing.totalCents, currency)}
                      </p>
                      <p className="font-body text-body-sm text-on-surface-variant mt-1">
                        Zero balance remaining at check-in.
                      </p>
                    </button>
                  </div>
                </section>
              )}

            {/* 4. Payment Method Section */}
            <section className="bg-surface-container-lowest rounded-md p-6 md:p-8 border border-outline-variant overflow-hidden relative">
              <div className="flex items-center justify-between gap-3 mb-6">
                <div className="flex items-center gap-3">
                  <div className="bg-on-primary-container p-2 rounded-sm text-primary">
                    <CreditCard size={18} />
                  </div>
                  <div>
                    <h2 className="font-headline text-headline-md text-on-surface">
                      Secure Square Payment
                    </h2>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      All amounts billed in {currency} with taxes &amp; fees
                      included.
                    </p>
                  </div>
                </div>
                <span className="font-label text-label-sm uppercase bg-surface-container-low border border-outline-variant text-primary px-3 py-1 rounded-sm">
                  {currency}
                </span>
              </div>

              {!square.isConfigured ? (
                <div className="rounded-md bg-secondary-container/60 border border-secondary/30 p-5 text-on-secondary-container space-y-2">
                  <div className="flex items-center gap-2 font-body text-title-md">
                    <AlertTriangle className="h-4 w-4 text-secondary" />
                    Square Payments Not Yet Configured
                  </div>
                  <p className="font-body text-body-sm leading-relaxed">
                    An administrator needs to enter the Square Application ID,
                    Access Token, and Location in{" "}
                    <Link
                      href="/admin/settings"
                      className="underline font-semibold"
                    >
                      /admin/settings
                    </Link>{" "}
                    before live or sandbox payments can be accepted.
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Embedded vs Hosted Toggle */}
                  {square.enableWebPaymentsSdk && square.enableHostedCheckout && (
                    <div className="grid grid-cols-2 gap-2 p-1 bg-surface-container-low border border-outline-variant rounded-md">
                      <button
                        type="button"
                        onClick={() => setPaymentMode("embedded")}
                        className={`py-2.5 px-4 rounded-sm font-label text-label-sm uppercase transition-colors ${
                          paymentMode === "embedded"
                            ? "bg-primary text-on-primary"
                            : "text-on-surface-variant hover:text-primary"
                        }`}
                      >
                        Card / Apple &amp; Google Pay
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMode("hosted")}
                        className={`py-2.5 px-4 rounded-sm font-label text-label-sm uppercase transition-colors ${
                          paymentMode === "hosted"
                            ? "bg-primary text-on-primary"
                            : "text-on-surface-variant hover:text-primary"
                        }`}
                      >
                        Square Hosted Checkout
                      </button>
                    </div>
                  )}

                  {(!datesSelected || !guestValidation.success) && (
                    <div className="rounded-sm bg-surface-container-low border border-outline-variant p-4 font-body text-body-sm text-on-surface-variant flex items-center gap-2.5">
                      <Calendar className="h-4 w-4 text-secondary shrink-0" />
                      <span>
                        {!datesSelected
                          ? "Select your check-in and check-out dates above to unlock payment."
                          : !guestValidation.success
                            ? guestValidation.error.issues[0]?.message ||
                              "Complete your name, email, and phone number above to unlock payment."
                            : ""}
                      </span>
                    </div>
                  )}

                  {(() => {
                    const voucherAppliedCents = appliedVoucher
                      ? Math.min(
                          appliedVoucher.availableBalanceCents,
                          pricing.chargeNowCents
                        )
                      : 0;
                    const cardDueNowCents = Math.max(
                      0,
                      pricing.chargeNowCents - voucherAppliedCents
                    );
                    const voucherCoversFullDue =
                      Boolean(appliedVoucher) &&
                      pricing.chargeNowCents > 0 &&
                      cardDueNowCents === 0;

                    if (voucherCoversFullDue && appliedVoucher) {
                      return (
                        <div className="space-y-4 rounded-md bg-emerald-50 border border-emerald-200 p-5">
                          <div className="space-y-1">
                            <p className="font-label text-[10px] uppercase text-emerald-800">
                              Gift Voucher Covers Full Due-Today Amount
                            </p>
                            <p className="font-body text-body-sm text-emerald-950">
                              Voucher <strong>{appliedVoucher.code}</strong>{" "}
                              covers{" "}
                              <strong>
                                {formatCurrency(voucherAppliedCents, currency)}
                              </strong>{" "}
                              — no credit card charge required today.
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={!canPay || redeemingVoucherOnly}
                            onClick={async () => {
                              if (!guestValidation.success) return;
                              setRedeemingVoucherOnly(true);
                              try {
                                const res = await fetch(
                                  "/api/payments/square/charge",
                                  {
                                    method: "POST",
                                    headers: {
                                      "Content-Type": "application/json",
                                    },
                                    body: JSON.stringify({
                                      roomId: room.id,
                                      checkIn,
                                      checkOut,
                                      paymentPlan: pricing.paymentPlan,
                                      ratePlan,
                                      bookingSourceCode,
                                      promoCode: validPromoForCharge,
                                      voucherCode: appliedVoucher.code,
                                      addonIds: selectedAddonIds,
                                      guestDetails: guestValidation.data,
                                      idempotencyKey: crypto.randomUUID(),
                                    }),
                                  }
                                );
                                const json = await res.json();
                                if (!res.ok || !json.success) {
                                  toast.error(
                                    json.error ||
                                      "Could not complete voucher reservation."
                                  );
                                  return;
                                }
                                toast.success(
                                  "Reservation confirmed with Gift Voucher!"
                                );
                                const tokenQs = json.guestToken
                                  ? `&token=${encodeURIComponent(json.guestToken)}`
                                  : "";
                                router.push(
                                  `/checkout/confirmation?bookingId=${json.bookingId}${tokenQs}`
                                );
                              } catch {
                                toast.error(
                                  "Unexpected error completing voucher reservation."
                                );
                              } finally {
                                setRedeemingVoucherOnly(false);
                              }
                            }}
                            className="w-full h-12 rounded-full bg-primary hover:bg-primary-container text-on-primary font-body text-label-lg inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                          >
                            {redeemingVoucherOnly && (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            )}
                            <span>
                              Complete Reservation with Gift Voucher (CA$0.00 Due)
                            </span>
                          </button>
                        </div>
                      );
                    }

                    if (paymentMode === "embedded" && square.enableWebPaymentsSdk) {
                      return (
                        <SquarePaymentForm
                          environment={square.environment}
                          appId={square.appId}
                          locationId={square.locationId}
                          currency={currency}
                          amountCents={cardDueNowCents}
                          roomId={room.id}
                          roomName={room.name}
                          checkIn={checkIn}
                          checkOut={checkOut}
                          paymentPlan={pricing.paymentPlan}
                          ratePlan={ratePlan}
                          bookingSourceCode={bookingSourceCode}
                          promoCode={validPromoForCharge}
                          voucherCode={appliedVoucher?.code}
                          addonIds={selectedAddonIds}
                          guestDetails={
                            guestValidation.success
                              ? guestValidation.data
                              : undefined
                          }
                          buyerEmail={guestEmail || user?.email}
                          enableApplePay={square.enableApplePay}
                          enableGooglePay={square.enableGooglePay}
                          disabled={!canPay}
                          onSuccess={({ bookingId, guestToken }) => {
                            toast.success(
                              "Reservation confirmed! Redirecting to your receipt..."
                            );
                            const tokenQs = guestToken
                              ? `&token=${encodeURIComponent(guestToken)}`
                              : "";
                            router.push(
                              `/checkout/confirmation?bookingId=${bookingId}${tokenQs}`
                            );
                          }}
                          onError={(message) => {
                            toast.error(message);
                          }}
                        />
                      );
                    }
                    return (
                      <div className="space-y-4">
                        <div className="rounded-sm bg-surface-container-low border border-outline-variant p-5 text-sm text-on-surface-variant space-y-2">
                          <p className="font-body text-title-md text-on-surface">
                            Redirect to Square Secure Checkout
                          </p>
                          <p className="font-body text-body-sm leading-relaxed">
                            You will be redirected to Square&apos;s official hosted
                            checkout page to pay{" "}
                            <span className="font-semibold text-primary">
                              {formatCurrency(pricing.chargeNowCents, currency)}
                            </span>{" "}
                            using Card, Apple Pay, or Google Pay, then returned
                            automatically to your Pender &amp; Silk confirmation
                            page.
                          </p>
                        </div>
                        <Button
                          type="button"
                          onClick={handleHostedCheckout}
                          disabled={!canPay || redirectingHosted}
                          className="w-full rounded-full bg-primary hover:bg-primary-container text-on-primary py-6 font-body text-label-lg transition-colors flex items-center justify-center gap-2"
                        >
                          {redirectingHosted ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              Opening Square Checkout...
                            </>
                          ) : (
                            <>
                              <Lock className="h-4 w-4" />
                              Continue to Square —{" "}
                              {formatCurrency(pricing.chargeNowCents, currency)}
                              <ExternalLink className="h-3.5 w-3.5" />
                            </>
                          )}
                        </Button>
                      </div>
                    );
                  })()}
                </div>
              )}

              <div className="mt-6 flex gap-3 font-body text-body-sm text-on-surface-variant bg-surface-container-low p-4 rounded-sm border border-outline-variant">
                <ShieldCheck
                  size={18}
                  className="text-emerald-700 shrink-0 mt-0.5"
                />
                <p>
                  <strong className="text-on-surface">
                    Free Cancellation up to {policy.freeCancellationHours}h
                    before check-in:
                  </strong>{" "}
                  Full automatic refund to your original Square payment method.
                  Cancellations inside {policy.freeCancellationHours}h retain
                  the 1-night deposit and refund any pre-paid excess nights.
                </p>
              </div>
            </section>
          </div>

          {/* Right Side: Itemized CAD Order Summary */}
          <div className="lg:col-span-4">
            <div className="bg-surface-container-lowest rounded-md border border-outline-variant overflow-hidden sticky top-28">
              <div className="relative h-48 w-full">
                <Image
                  src={room.image_url}
                  alt={room.name}
                  fill
                  className="object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-primary/85 via-primary/25 to-transparent" />
                <div className="absolute bottom-4 left-6 text-on-primary">
                  <p className="font-label text-[10px] uppercase tracking-widest text-secondary-container mb-1">
                    {room.category || "Boutique Suite"}
                  </p>
                  <h3 className="font-headline text-headline-md text-on-primary">
                    {room.name}
                  </h3>
                </div>
              </div>

              <div className="p-6 space-y-5">
                <div className="space-y-2">
                  <div className="flex justify-between items-center font-body text-body-md">
                    <span className="text-on-surface-variant">
                      Avg. Nightly Rate
                    </span>
                    <span className="font-semibold text-on-surface tabular-nums">
                      {formatCurrency(pricing.nightlyRateCents, currency)}
                    </span>
                  </div>

                  <div className="flex justify-between items-center font-body text-body-md">
                    <span className="text-on-surface-variant">Duration</span>
                    <span className="font-semibold text-on-surface tabular-nums">
                      {datesSelected
                        ? `${pricing.nights} ${pricing.nights === 1 ? "Night" : "Nights"}`
                        : "Select dates"}
                    </span>
                  </div>
                </div>

                {/* Applied Dynamic Rate Rules */}
                {datesSelected &&
                  dynamicPricing &&
                  dynamicPricing.appliedRateRules.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {dynamicPricing.appliedRateRules.map((ruleName) => (
                        <span
                          key={ruleName}
                          className="inline-flex items-center gap-1 rounded-full bg-surface-container-low border border-outline-variant px-2.5 py-0.5 font-label text-[10px] uppercase text-primary"
                        >
                          <Sparkles className="h-3 w-3 text-secondary" />
                          {ruleName}
                        </span>
                      ))}
                    </div>
                  )}

                {/* Promo Code Input */}
                <div className="pt-4 border-t border-outline-variant space-y-2.5">
                  <label
                    htmlFor="promo-code-input"
                    className="font-label text-[10px] uppercase text-on-surface-variant flex items-center gap-1.5"
                  >
                    <Tag className="h-3.5 w-3.5 text-secondary" />
                    Promo Code
                  </label>

                  <form onSubmit={handleApplyPromo} className="flex gap-2">
                    <input
                      id="promo-code-input"
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                      placeholder="e.g. DIRECT10"
                      maxLength={32}
                      className="flex-1 min-w-0 rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-label text-label-sm uppercase text-on-surface placeholder:text-outline focus:outline-none focus:border-primary"
                    />
                    <button
                      type="submit"
                      disabled={refreshing}
                      className="rounded-sm bg-primary hover:bg-primary-container text-on-primary px-3.5 py-2 font-label text-[11px] uppercase transition-colors disabled:opacity-50"
                    >
                      Apply
                    </button>
                  </form>

                  {dynamicPricing?.promoCode &&
                    dynamicPricing.discountCents > 0 && (
                      <div className="flex items-center justify-between gap-2 rounded-sm bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900">
                        <div className="min-w-0">
                          <p className="font-label text-[10px] uppercase font-semibold truncate">
                            {dynamicPricing.promoCode} Applied
                          </p>
                          <p className="font-body text-[11px] text-emerald-800">
                            Saved{" "}
                            {formatCurrency(
                              dynamicPricing.discountCents,
                              currency
                            )}{" "}
                            ({dynamicPricing.promoLabel})
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleClearPromo}
                          aria-label="Remove promo code"
                          className="p-1 text-emerald-700 hover:text-emerald-950"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                  {appliedPromoCode && dynamicPricing?.promoError && (
                    <div className="flex items-center justify-between gap-2 rounded-sm bg-error-container border border-error/30 px-3 py-2 text-xs text-on-error-container">
                      <span className="font-body leading-snug">
                        {dynamicPricing.promoError}
                      </span>
                      <button
                        type="button"
                        onClick={handleClearPromo}
                        aria-label="Clear invalid promo code"
                        className="p-1 text-error hover:text-on-error-container shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Gift Voucher / Stay Certificate Input */}
                <div className="pt-4 border-t border-outline-variant space-y-2">
                  <label
                    htmlFor="gift-voucher-input"
                    className="font-label text-[10px] uppercase text-on-surface-variant block"
                  >
                    Gift Voucher / Stay Certificate
                  </label>
                  <form onSubmit={handleApplyVoucher} className="flex gap-2">
                    <input
                      id="gift-voucher-input"
                      type="text"
                      value={voucherInput}
                      onChange={(e) =>
                        setVoucherInput(e.target.value.toUpperCase())
                      }
                      placeholder="e.g. GIFT-PS-XXXXXX"
                      maxLength={32}
                      className="flex-1 min-w-0 rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-label text-label-sm uppercase text-on-surface placeholder:text-outline focus:outline-none focus:border-primary"
                    />
                    <button
                      type="submit"
                      disabled={checkingVoucher}
                      className="rounded-sm bg-secondary hover:bg-accent text-on-secondary px-3.5 py-2 font-label text-[11px] uppercase transition-colors disabled:opacity-50"
                    >
                      {checkingVoucher ? "..." : "Apply"}
                    </button>
                  </form>

                  {appliedVoucher && (
                    <div className="flex items-center justify-between gap-2 rounded-sm bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900">
                      <div className="min-w-0">
                        <p className="font-label text-[10px] uppercase font-semibold truncate">
                          {appliedVoucher.code} Applied
                        </p>
                        <p className="font-body text-[11px] text-emerald-800">
                          Applying{" "}
                          {formatCurrency(
                            Math.min(
                              appliedVoucher.availableBalanceCents,
                              pricing.chargeNowCents
                            ),
                            currency
                          )}{" "}
                          toward due today (Bal:{" "}
                          {formatCurrency(
                            appliedVoucher.availableBalanceCents,
                            currency
                          )}
                          )
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearVoucher}
                        aria-label="Remove gift voucher"
                        className="p-1 text-emerald-700 hover:text-emerald-950"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {voucherError && (
                    <div className="flex items-center justify-between gap-2 rounded-sm bg-error-container border border-error/30 px-3 py-2 text-xs text-on-error-container">
                      <span className="font-body leading-snug">
                        {voucherError}
                      </span>
                      <button
                        type="button"
                        onClick={handleClearVoucher}
                        aria-label="Clear voucher error"
                        className="p-1 text-error hover:text-on-error-container shrink-0"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Itemized Inclusive Tax, Add-On & Discount Breakdown */}
                <div className="pt-4 border-t border-outline-variant space-y-2.5">
                  <p className="font-label text-[10px] uppercase text-on-surface-variant">
                    Price Breakdown (Taxes &amp; Fees Included)
                  </p>
                  {pricing.stayLineItems.map((line) => (
                    <div
                      key={line.id}
                      className="flex justify-between items-center font-body text-body-sm gap-2"
                    >
                      <span className="text-on-surface-variant">
                        {line.name}
                        {line.rate !== undefined
                          ? ` (${Number((line.rate * 100).toFixed(3))}%)`
                          : ""}
                      </span>
                      <span className="font-medium text-on-surface tabular-nums shrink-0">
                        {formatCurrency(line.amountCents, currency)}
                      </span>
                    </div>
                  ))}
                  {dynamicPricing && dynamicPricing.discountCents > 0 && (
                    <div className="flex justify-between items-center font-body text-body-sm text-emerald-700 gap-2 pt-1">
                      <span>
                        Promo Savings ({dynamicPricing.promoCode})
                      </span>
                      <span className="font-semibold tabular-nums shrink-0">
                        -{formatCurrency(dynamicPricing.discountCents, currency)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="h-[1px] bg-outline-variant w-full" />

                <div className="space-y-3">
                  <div className="flex justify-between items-baseline">
                    <span className="font-label text-[10px] uppercase text-on-surface-variant">
                      Stay Total ({currency})
                    </span>
                    <span className="font-headline text-headline-md text-primary tabular-nums">
                      {formatCurrency(pricing.totalCents, currency)}
                    </span>
                  </div>

                  <div className="rounded-md bg-secondary-container/50 border border-secondary/30 p-4 space-y-1.5">
                    <div className="flex justify-between items-baseline">
                      <span className="font-label text-[10px] uppercase text-on-secondary-container">
                        Due Today (
                        {pricing.paymentPlan === "full"
                          ? "Full Stay"
                          : "1-Night Deposit"}
                        )
                      </span>
                      <span className="font-headline text-headline-md text-primary tabular-nums">
                        {formatCurrency(pricing.chargeNowCents, currency)}
                      </span>
                    </div>
                    {pricing.remainingBalanceCents > 0 && (
                      <div className="flex justify-between items-center font-body text-body-sm text-on-secondary-container/80 pt-1.5 border-t border-secondary/20">
                        <span>Remaining Balance</span>
                        <span className="font-semibold tabular-nums">
                          {formatCurrency(
                            pricing.remainingBalanceCents,
                            currency
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <div className="flex items-center gap-2 font-label text-[10px] uppercase text-emerald-700">
                    <CheckCircle size={14} /> Free cancellation until{" "}
                    {policy.freeCancellationHours}h before check-in
                  </div>
                  <div className="flex items-center gap-2 font-label text-[10px] uppercase text-on-surface-variant">
                    <ShieldCheck size={14} /> Official Square Receipt Emailed
                    Instantly
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <CheckoutPageContent />
    </Suspense>
  );
}

function ChevronRight({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function LoadingState() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-white gap-4">
      <Loader2 className="animate-spin text-amber-600 h-10 w-10" />
      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
        Loading Suite Checkout...
      </p>
    </div>
  );
}

function ErrorState() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-white gap-6">
      <h2 className="text-2xl font-black uppercase tracking-tight">
        Suite Not Found
      </h2>
      <Link
        href="/rooms"
        className="bg-slate-950 text-white px-8 py-4 rounded-xl font-bold text-xs uppercase tracking-widest"
      >
        Return to Gallery
      </Link>
    </div>
  );
}