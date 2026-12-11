"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Copy,
  Check,
  CreditCard,
  FileText,
  Layers,
  Loader2,
  Lock,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useStayCart } from "@/components/cart/StayCartContext";
import { formatCurrency } from "@/lib/utils";
import type { ActiveSquarePublicConfig, PaymentPlan } from "@/lib/types/payments";
import type { RatePlanKey } from "@/lib/services/ratePlanUtils";

interface GroupSuiteQuote {
  roomId: string;
  name: string;
  category: string;
  image_url: string;
  available: boolean;
  conflictMessage: string | null;
  nightlyRateCents: number;
  subtotalCents: number;
  taxCents: number;
  feeCents: number;
  discountCents: number;
  totalCents: number;
  chargeNowCents: number;
  depositCents: number;
}

interface GroupQuoteResponse {
  success: boolean;
  checkIn: string;
  checkOut: string;
  nights: number;
  currency: string;
  paymentPlan: PaymentPlan;
  ratePlan: RatePlanKey;
  ratePlanLabel: string;
  allAvailable: boolean;
  suites: GroupSuiteQuote[];
  groupTotalCents: number;
  groupChargeNowCents: number;
  groupRemainingCents: number;
  groupDiscountCents: number;
  promoLabel: string | null;
  promoError: string | null;
  square: ActiveSquarePublicConfig;
}

interface ConfirmedGroupBooking {
  id: string;
  roomId: string;
  roomName: string;
  confirmationCode: string;
  guestToken: string;
  amountTotalCents: number;
  amountPaidCents: number;
}

interface GroupConfirmationState {
  groupId: string;
  groupCode: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  currency: string;
  groupTotalCents: number;
  groupPaidCents: number;
  receiptUrl: string | null;
  bookings: ConfirmedGroupBooking[];
}

interface SquareCardInstance {
  attach: (selector: string) => Promise<void>;
  tokenize: () => Promise<{
    status: string;
    token?: string;
    errors?: Array<{ message?: string }>;
  }>;
  destroy?: () => Promise<unknown>;
}

function defaultStayDates(): { checkIn: string; checkOut: string } {
  const start = new Date();
  start.setDate(start.getDate() + 3);
  const end = new Date(start);
  end.setDate(end.getDate() + 2);
  return {
    checkIn: start.toISOString().slice(0, 10),
    checkOut: end.toISOString().slice(0, 10),
  };
}

export default function GroupCheckoutPage() {
  const { items, checkIn, checkOut, setDates, removeSuite, clearCart } =
    useStayCart();

  const defaults = useMemo(() => defaultStayDates(), []);
  const activeCheckIn = checkIn || defaults.checkIn;
  const activeCheckOut = checkOut || defaults.checkOut;

  const [paymentPlan, setPaymentPlan] = useState<PaymentPlan>("deposit");
  const [ratePlan, setRatePlan] = useState<RatePlanKey>("flexible");
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState("");

  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [estimatedArrivalTime, setEstimatedArrivalTime] = useState("15:00");
  const [specialRequests, setSpecialRequests] = useState("");

  const [quote, setQuote] = useState<GroupQuoteResponse | null>(null);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [chargeError, setChargeError] = useState<string | null>(null);
  const [confirmation, setConfirmation] =
    useState<GroupConfirmationState | null>(null);
  const [copiedGroup, setCopiedGroup] = useState(false);

  const cardRef = useRef<SquareCardInstance | null>(null);
  const [squareReady, setSquareReady] = useState(false);
  const idempotencyKeyRef = useRef<string>(
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : "00000000-0000-4000-8000-000000000000"
  );

  const roomIds = useMemo(() => items.map((i) => i.id), [items]);
  const quoteKey = `${roomIds.join(",")}|${activeCheckIn}|${activeCheckOut}|${paymentPlan}|${ratePlan}|${appliedPromo}`;
  const quoteLoading =
    roomIds.length > 0 && !confirmation && fetchedKey !== quoteKey;

  // Fetch live group quote whenever suites, dates, plan, or promo changes
  useEffect(() => {
    if (roomIds.length === 0 || confirmation) return;
    let active = true;

    fetch("/api/bookings/group/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomIds,
        checkIn: activeCheckIn,
        checkOut: activeCheckOut,
        paymentPlan,
        ratePlan,
        promoCode: appliedPromo || undefined,
      }),
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Unable to load group quote.");
        return json as GroupQuoteResponse;
      })
      .then((data) => {
        if (!active) return;
        setQuote(data);
        setQuoteError(null);
        setFetchedKey(quoteKey);
      })
      .catch((err) => {
        if (!active) return;
        setQuoteError(
          err instanceof Error ? err.message : "Could not calculate group quote."
        );
        setFetchedKey(quoteKey);
      });

    return () => {
      active = false;
    };
  }, [
    roomIds,
    activeCheckIn,
    activeCheckOut,
    paymentPlan,
    ratePlan,
    appliedPromo,
    confirmation,
    quoteKey,
  ]);

  // Mount Square Web Payments SDK card input when configured
  const squareAppId = quote?.square?.appId;
  const squareLocationId = quote?.square?.locationId;
  const squareSdkUrl =
    quote?.square?.environment === "production"
      ? "https://web.squarecdn.com/v1/square.js"
      : "https://sandbox.web.squarecdn.com/v1/square.js";
  const squareConfigured = Boolean(
    quote?.square?.isConfigured && squareAppId && squareLocationId
  );

  useEffect(() => {
    if (!squareConfigured || !squareAppId || !squareLocationId || !squareSdkUrl) {
      return;
    }
    let cancelled = false;

    async function mountCard() {
      try {
        if (!window.Square) {
          await new Promise<void>((resolve, reject) => {
            const existing = document.querySelector(
              `script[src="${squareSdkUrl}"]`
            );
            if (existing) {
              existing.addEventListener("load", () => resolve());
              return;
            }
            const script = document.createElement("script");
            script.src = squareSdkUrl!;
            script.async = true;
            script.onload = () => resolve();
            script.onerror = () =>
              reject(new Error("Failed to load Square payment SDK."));
            document.head.appendChild(script);
          });
        }
        if (cancelled || !window.Square) return;

        const payments = await window.Square.payments(
          squareAppId!,
          squareLocationId!
        );
        const card = await payments.card();
        if (cancelled) return;
        await card.attach("#group-square-card-container");
        cardRef.current = card;
        setSquareReady(true);
      } catch (err) {
        console.warn("Square group card mount error:", err);
      }
    }

    void mountCard();
    return () => {
      cancelled = true;
      if (cardRef.current?.destroy) {
        void cardRef.current.destroy();
      }
      cardRef.current = null;
      setSquareReady(false);
    };
  }, [squareConfigured, squareAppId, squareLocationId, squareSdkUrl]);

  const handleGroupSubmit = async (useLocalDevTestCard = false) => {
    setChargeError(null);
    if (roomIds.length < 2) {
      setChargeError("Please add at least 2 suites for group checkout.");
      return;
    }
    if (!guestName.trim() || !guestEmail.trim() || !guestPhone.trim()) {
      setChargeError(
        "Please enter primary guest name, email address, and phone number."
      );
      return;
    }

    setSubmitting(true);
    try {
      let sourceId = "";
      if (useLocalDevTestCard) {
        sourceId = `local-dev-group-${Date.now()}`;
      } else {
        if (!cardRef.current) {
          throw new Error("Payment card form is still loading. Please wait a moment.");
        }
        const tokenRes = await cardRef.current.tokenize();
        if (tokenRes.status !== "OK" || !tokenRes.token) {
          throw new Error(
            tokenRes.errors?.[0]?.message ||
              "Could not verify card details. Please check your card number."
          );
        }
        sourceId = tokenRes.token;
      }

      const res = await fetch("/api/bookings/group/charge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomIds,
          checkIn: activeCheckIn,
          checkOut: activeCheckOut,
          paymentPlan,
          ratePlan,
          promoCode: appliedPromo || undefined,
          guestDetails: {
            guestName: guestName.trim(),
            guestEmail: guestEmail.trim(),
            guestPhone: guestPhone.trim(),
            adults: 2,
            children: 0,
            estimatedArrivalTime,
            specialRequests: specialRequests.trim(),
          },
          sourceId,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        idempotencyKeyRef.current = crypto.randomUUID();
        throw new Error(json.error || "Group payment could not be completed.");
      }

      setConfirmation(json as GroupConfirmationState);
      clearCart();
      toast.success(`Group reservation ${json.groupCode} confirmed!`);
    } catch (err) {
      setChargeError(
        err instanceof Error ? err.message : "Could not complete group payment."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmation) {
    return (
      <div className="min-h-screen bg-surface pt-28 pb-20 px-4 sm:px-8">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="rounded-md border border-outline-variant bg-surface-container-lowest p-8 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 rounded-sm bg-emerald-50 border border-emerald-200 px-3 py-1 text-emerald-800">
                  <CheckCircle2 className="h-4 w-4" />
                  <span className="font-label text-label-sm uppercase">
                    Group Stay Confirmed
                  </span>
                </div>
                <h1 className="font-headline text-headline-lg text-on-surface">
                  We look forward to welcoming your group
                </h1>
                <p className="font-body text-body-md text-on-surface-variant">
                  {confirmation.checkIn} → {confirmation.checkOut} ·{" "}
                  {confirmation.nights}{" "}
                  {confirmation.nights === 1 ? "night" : "nights"} ·{" "}
                  {confirmation.bookings.length} suites
                </p>
              </div>

              <div className="rounded-sm border border-outline-variant bg-surface-container-low px-4 py-3 text-right">
                <p className="font-label text-[10px] uppercase text-on-surface-variant">
                  Group Reference
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="font-label text-title-md text-primary tracking-wider">
                    {confirmation.groupCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(confirmation.groupCode);
                      setCopiedGroup(true);
                      setTimeout(() => setCopiedGroup(false), 2000);
                    }}
                    className="text-on-surface-variant hover:text-primary"
                    aria-label="Copy group code"
                  >
                    {copiedGroup ? (
                      <Check className="h-4 w-4 text-emerald-700" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 rounded-sm bg-surface-container-low border border-outline-variant p-4">
              <div>
                <p className="font-label text-[10px] uppercase text-on-surface-variant">
                  Paid Today
                </p>
                <p className="font-headline text-headline-sm text-primary tabular-nums">
                  {formatCurrency(
                    confirmation.groupPaidCents / 100,
                    confirmation.currency
                  )}
                </p>
              </div>
              <div>
                <p className="font-label text-[10px] uppercase text-on-surface-variant">
                  Combined Stay Total
                </p>
                <p className="font-headline text-headline-sm text-on-surface tabular-nums">
                  {formatCurrency(
                    confirmation.groupTotalCents / 100,
                    confirmation.currency
                  )}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="font-label text-label-md uppercase text-secondary">
                Individual Suite Confirmations
              </h2>
              {confirmation.bookings.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-sm border border-outline-variant bg-surface p-4"
                >
                  <div>
                    <p className="font-headline text-title-md text-on-surface">
                      {b.roomName}
                    </p>
                    <p className="font-label text-label-sm uppercase text-on-surface-variant">
                      Code: <span className="text-primary">{b.confirmationCode}</span>{" "}
                      · Paid{" "}
                      {formatCurrency(
                        b.amountPaidCents / 100,
                        confirmation.currency
                      )}{" "}
                      of{" "}
                      {formatCurrency(
                        b.amountTotalCents / 100,
                        confirmation.currency
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/folio/${b.id}?token=${encodeURIComponent(b.guestToken)}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant hover:border-primary px-3.5 py-1.5 font-label text-label-sm uppercase text-on-surface transition-colors"
                    >
                      <FileText className="h-3.5 w-3.5 text-secondary" />
                      Folio
                    </Link>
                    <Link
                      href={`/manage-booking?code=${encodeURIComponent(b.confirmationCode)}`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-primary hover:bg-primary-container text-on-primary px-3.5 py-1.5 font-label text-label-sm uppercase transition-colors"
                    >
                      Manage
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface pt-28 pb-20 px-4 sm:px-8 text-on-surface">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <Link
              href="/rooms"
              className="inline-flex items-center gap-1.5 font-label text-label-sm uppercase text-on-surface-variant hover:text-primary transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Suites
            </Link>
            <h1 className="font-headline text-display-sm text-on-surface flex items-center gap-2.5">
              <Layers className="h-7 w-7 text-secondary" />
              Multi-Suite Group Checkout
            </h1>
            <p className="font-body text-body-md text-on-surface-variant">
              Reserve 2 to 4 suites—or adjoining suites—together in one atomic
              hold and single Square payment.
            </p>
          </div>
        </div>

        {items.length < 2 ? (
          <div className="rounded-md border border-outline-variant bg-surface-container-lowest p-10 text-center space-y-4">
            <Layers className="h-10 w-10 text-secondary mx-auto" />
            <h2 className="font-headline text-headline-md text-on-surface">
              Add at least 2 suites to book as a group
            </h2>
            <p className="font-body text-body-md text-on-surface-variant max-w-md mx-auto">
              You currently have {items.length}{" "}
              {items.length === 1 ? "suite" : "suites"} in your Stay Cart.
              Browse our suite collection or use &ldquo;Book Both Adjoining
              Suites&rdquo; on any connected suite page.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link
                href="/rooms"
                className="rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-3 font-body text-label-lg transition-colors"
              >
                Browse Suites
              </Link>
              {items.length === 1 && (
                <Link
                  href={`/checkout/${items[0].id}`}
                  className="rounded-full border border-outline-variant hover:border-primary px-6 py-3 font-body text-label-lg text-on-surface transition-colors"
                >
                  Book {items[0].name} Individually
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column: Dates, Suites, Guest Details & Card */}
            <div className="lg:col-span-7 space-y-6">
              {/* Shared Stay Dates & Rate Plan */}
              <section className="rounded-md border border-outline-variant bg-surface-container-lowest p-6 space-y-5">
                <div className="flex items-center gap-2 text-secondary">
                  <Calendar className="h-4 w-4" />
                  <h2 className="font-label text-label-md uppercase">
                    1. Shared Stay Dates & Rate Plan
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-label text-label-sm uppercase text-on-surface-variant mb-1.5">
                      Check-In
                    </label>
                    <input
                      type="date"
                      value={activeCheckIn}
                      onChange={(e) => setDates(e.target.value, activeCheckOut)}
                      className="w-full rounded-sm border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-body-md"
                    />
                  </div>
                  <div>
                    <label className="block font-label text-label-sm uppercase text-on-surface-variant mb-1.5">
                      Check-Out
                    </label>
                    <input
                      type="date"
                      value={activeCheckOut}
                      onChange={(e) => setDates(activeCheckIn, e.target.value)}
                      className="w-full rounded-sm border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-body-md"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      { key: "flexible", label: "Best Flexible" },
                      { key: "breakfast_included", label: "Breakfast Included" },
                      { key: "non_refundable", label: "Advance Purchase" },
                    ] as const
                  ).map((rp) => (
                    <button
                      key={rp.key}
                      type="button"
                      onClick={() => setRatePlan(rp.key)}
                      className={`rounded-sm border px-3 py-2.5 font-label text-label-sm uppercase transition-colors ${
                        ratePlan === rp.key
                          ? "border-primary bg-primary text-on-primary"
                          : "border-outline-variant bg-surface-container-low text-on-surface hover:border-primary"
                      }`}
                    >
                      {rp.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setPaymentPlan("deposit")}
                    className={`rounded-full px-4 py-2 font-label text-label-sm uppercase border transition-colors ${
                      paymentPlan === "deposit"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-outline-variant text-on-surface-variant"
                    }`}
                  >
                    1-Night Deposit Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentPlan("full")}
                    className={`rounded-full px-4 py-2 font-label text-label-sm uppercase border transition-colors ${
                      paymentPlan === "full"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-outline-variant text-on-surface-variant"
                    }`}
                  >
                    Pay Full Stay Today
                  </button>
                </div>
              </section>

              {/* Primary Guest Details */}
              <section className="rounded-md border border-outline-variant bg-surface-container-lowest p-6 space-y-4">
                <h2 className="font-label text-label-md uppercase text-secondary">
                  2. Primary Guest Details
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-label text-label-sm uppercase text-on-surface-variant mb-1.5">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="Evelyn Chen"
                      className="w-full rounded-sm border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-body-md"
                    />
                  </div>
                  <div>
                    <label className="block font-label text-label-sm uppercase text-on-surface-variant mb-1.5">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      value={guestEmail}
                      onChange={(e) => setGuestEmail(e.target.value)}
                      placeholder="evelyn@example.com"
                      className="w-full rounded-sm border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-body-md"
                    />
                  </div>
                  <div>
                    <label className="block font-label text-label-sm uppercase text-on-surface-variant mb-1.5">
                      Phone Number *
                    </label>
                    <input
                      type="tel"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      placeholder="+1 (604) 555-0192"
                      className="w-full rounded-sm border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-body-md"
                    />
                  </div>
                  <div>
                    <label className="block font-label text-label-sm uppercase text-on-surface-variant mb-1.5">
                      Estimated Arrival
                    </label>
                    <input
                      type="text"
                      value={estimatedArrivalTime}
                      onChange={(e) => setEstimatedArrivalTime(e.target.value)}
                      placeholder="15:00"
                      className="w-full rounded-sm border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-body-md"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-label text-label-sm uppercase text-on-surface-variant mb-1.5">
                    Group & Adjoining Suite Notes (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={specialRequests}
                    onChange={(e) => setSpecialRequests(e.target.value)}
                    placeholder="Please unlock the connecting interior door prior to arrival..."
                    className="w-full rounded-sm border border-outline-variant bg-surface px-3.5 py-2.5 font-body text-body-md"
                  />
                </div>
              </section>

              {/* Payment Card */}
              <section className="rounded-md border border-outline-variant bg-surface-container-lowest p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-label text-label-md uppercase text-secondary flex items-center gap-2">
                    <CreditCard className="h-4 w-4" />
                    3. Single Square Group Payment
                  </h2>
                  <span className="inline-flex items-center gap-1 font-label text-[10px] uppercase text-on-surface-variant">
                    <Lock className="h-3 w-3" />
                    Encrypted
                  </span>
                </div>

                {squareConfigured ? (
                  <div className="space-y-4">
                    <div
                      id="group-square-card-container"
                      className="min-h-[96px] rounded-sm border border-outline-variant bg-surface p-3"
                    />
                    <button
                      type="button"
                      disabled={
                        submitting ||
                        !squareReady ||
                        quoteLoading ||
                        !quote?.allAvailable
                      }
                      onClick={() => void handleGroupSubmit(false)}
                      className="w-full rounded-full bg-primary hover:bg-primary-container disabled:opacity-50 text-on-primary py-3.5 px-6 font-body text-label-lg transition-colors flex items-center justify-center gap-2"
                    >
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      <span>
                        {quote
                          ? `Pay ${formatCurrency(quote.groupChargeNowCents / 100, quote.currency)} & Confirm ${items.length} Suites`
                          : "Confirm Group Stay"}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-sm border border-outline-variant bg-surface-container-low p-4">
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Square Web Payments SDK is running in Local Dev Sandbox
                      mode. You can simulate an instant group payment below.
                    </p>
                    <button
                      type="button"
                      disabled={submitting || quoteLoading || !quote?.allAvailable}
                      onClick={() => void handleGroupSubmit(true)}
                      className="w-full rounded-full bg-primary hover:bg-primary-container disabled:opacity-50 text-on-primary py-3.5 px-6 font-body text-label-lg transition-colors flex items-center justify-center gap-2"
                    >
                      {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                      <Sparkles className="h-4 w-4" />
                      <span>
                        {quote
                          ? `Simulate Group Payment (${formatCurrency(quote.groupChargeNowCents / 100, quote.currency)})`
                          : "Simulate Group Payment"}
                      </span>
                    </button>
                  </div>
                )}

                {chargeError && (
                  <div className="rounded-sm border border-error/30 bg-error-container px-4 py-3 text-on-error-container text-sm flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                    <span>{chargeError}</span>
                  </div>
                )}
              </section>
            </div>

            {/* Right Column: Bundled Suites Summary */}
            <aside className="lg:col-span-5 lg:sticky lg:top-28 rounded-md border border-outline-variant bg-surface-container-lowest p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-title-lg text-on-surface">
                  Group Summary ({items.length} Suites)
                </h2>
                {quoteLoading && (
                  <Loader2 className="h-4 w-4 animate-spin text-secondary" />
                )}
              </div>

              {quoteError && (
                <div className="rounded-sm border border-error/30 bg-error-container px-3.5 py-2.5 text-xs text-on-error-container">
                  {quoteError}
                </div>
              )}

              <div className="space-y-3">
                {items.map((item) => {
                  const sq = quote?.suites.find((s) => s.roomId === item.id);
                  return (
                    <div
                      key={item.id}
                      className="rounded-sm border border-outline-variant bg-surface p-3.5 space-y-2"
                    >
                      <div className="flex items-center gap-3">
                        <div className="relative h-14 w-16 shrink-0 overflow-hidden rounded-sm bg-surface-container">
                          <Image
                            src={item.image_url || "/placeholder-room.jpg"}
                            alt={item.name}
                            fill
                            sizes="64px"
                            className="object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-headline text-title-md text-on-surface truncate">
                            {item.name}
                          </p>
                          <p className="font-label text-[10px] uppercase text-on-surface-variant">
                            {sq
                              ? formatCurrency(sq.totalCents / 100, quote?.currency || "CAD")
                              : `CA$${item.price_per_night}/night`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeSuite(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="p-1.5 text-on-surface-variant hover:text-error"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      {sq && !sq.available && (
                        <p className="text-xs text-error flex items-center gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          {sq.conflictMessage || "Unavailable for these dates"}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Promo Code */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                  placeholder="Promo code"
                  className="flex-1 rounded-sm border border-outline-variant bg-surface px-3 py-2 font-label text-label-sm uppercase"
                />
                <button
                  type="button"
                  onClick={() => setAppliedPromo(promoInput.trim())}
                  className="rounded-sm border border-outline-variant hover:border-primary px-4 py-2 font-label text-label-sm uppercase text-on-surface transition-colors"
                >
                  Apply
                </button>
              </div>
              {quote?.promoError && (
                <p className="text-xs text-error">{quote.promoError}</p>
              )}
              {quote?.promoLabel && (
                <p className="text-xs text-emerald-700">
                  Promo applied: {quote.promoLabel}
                </p>
              )}

              {quote && (
                <div className="border-t border-outline-variant pt-4 space-y-2 text-sm">
                  <div className="flex justify-between text-on-surface-variant">
                    <span>
                      Combined Total ({quote.nights}{" "}
                      {quote.nights === 1 ? "night" : "nights"}, incl. tax)
                    </span>
                    <span className="tabular-nums font-medium text-on-surface">
                      {formatCurrency(
                        quote.groupTotalCents / 100,
                        quote.currency
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline pt-2 border-t border-outline-variant">
                    <span className="font-label text-label-sm uppercase text-primary">
                      Due Today
                    </span>
                    <span className="font-headline text-headline-md text-primary tabular-nums">
                      {formatCurrency(
                        quote.groupChargeNowCents / 100,
                        quote.currency
                      )}
                    </span>
                  </div>
                  {quote.groupRemainingCents > 0 && (
                    <p className="text-xs text-on-surface-variant">
                      Remaining{" "}
                      {formatCurrency(
                        quote.groupRemainingCents / 100,
                        quote.currency
                      )}{" "}
                      payable at check-in or via each suite&rsquo;s balance link.
                    </p>
                  )}
                </div>
              )}
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
