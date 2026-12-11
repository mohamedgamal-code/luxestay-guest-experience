"use client";

import { useEffect, useId, useRef, useState } from "react";
import Script from "next/script";
import Link from "next/link";
import { toast } from "sonner";
import type {
  Card,
  Square as SquareSdkGlobal,
} from "@square/web-payments-sdk-types";
import {
  CheckCircle2,
  Copy,
  Gift,
  Loader2,
  Lock,
  Sparkles,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import type { ActiveSquarePublicConfig } from "@/lib/types/payments";

declare global {
  interface Window {
    Square?: SquareSdkGlobal;
  }
}

const PRESET_AMOUNTS_CENTS = [15000, 25000, 50000, 100000];

export default function GiftCardPurchaseClient({
  hotelName,
  currency,
  square,
  localDevMode,
}: {
  hotelName: string;
  currency: string;
  square: ActiveSquarePublicConfig;
  localDevMode: boolean;
}) {
  const uniqueId = useId().replace(/:/g, "");
  const cardContainerId = `sq-voucher-card-${uniqueId}`;
  const cardRef = useRef<Card | null>(null);
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  const [amountCents, setAmountCents] = useState<number>(25000);
  const [customDollars, setCustomDollars] = useState<string>("");
  const [purchaserName, setPurchaserName] = useState("");
  const [purchaserEmail, setPurchaserEmail] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [personalMessage, setPersonalMessage] = useState("");

  const [sdkLoaded, setSdkLoaded] = useState(
    () => typeof window !== "undefined" && Boolean(window.Square)
  );
  const [cardReady, setCardReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [purchased, setPurchased] = useState<{
    code: string;
    amountCents: number;
    currency: string;
    recipientName: string;
    recipientEmail: string;
  } | null>(null);

  const useSquareCard = !localDevMode && square.isConfigured;
  const squareSdkUrl =
    square.environment === "production"
      ? "https://web.squarecdn.com/v1/square.js"
      : "https://sandbox.web.squarecdn.com/v1/square.js";

  useEffect(() => {
    if (!useSquareCard || !sdkLoaded || !window.Square) return;
    let cancelled = false;
    let mountedCard: Card | null = null;

    async function mountCard() {
      try {
        const payments = window.Square!.payments(
          square.appId,
          square.locationId
        );
        const card = await payments.card();
        await card.attach(`#${cardContainerId}`);
        if (!cancelled) {
          mountedCard = card;
          cardRef.current = card;
          setCardReady(true);
        } else {
          await card.destroy();
        }
      } catch (err) {
        console.warn("Square voucher card init error:", err);
      }
    }

    mountCard();

    return () => {
      cancelled = true;
      cardRef.current = null;
      setCardReady(false);
      if (mountedCard) {
        void mountedCard.destroy().catch(() => {});
      }
    };
  }, [useSquareCard, sdkLoaded, square.appId, square.locationId, cardContainerId]);

  const effectiveAmountCents = customDollars.trim()
    ? Math.round(Number(customDollars) * 100)
    : amountCents;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(effectiveAmountCents) || effectiveAmountCents < 2500) {
      toast.error("Minimum gift voucher amount is CA$25.");
      return;
    }

    setSubmitting(true);
    try {
      let sourceId = `local-dev-card-${Date.now()}`;

      if (useSquareCard) {
        if (!cardRef.current) {
          toast.error("Card payment field is still loading. Please try again.");
          return;
        }
        const tokenResult = await cardRef.current.tokenize();
        if (tokenResult.status !== "OK") {
          const msg =
            ("errors" in tokenResult && tokenResult.errors?.[0]?.message) ||
            "Please check your card details.";
          toast.error(msg);
          return;
        }
        if (!tokenResult.token) {
          toast.error("Could not tokenize card details.");
          return;
        }
        sourceId = tokenResult.token;
      }

      const res = await fetch("/api/gift-vouchers/purchase", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountCents: effectiveAmountCents,
          purchaserName,
          purchaserEmail,
          recipientName,
          recipientEmail,
          personalMessage,
          sourceId,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Could not complete gift voucher purchase.");
        idempotencyKeyRef.current = crypto.randomUUID();
        return;
      }

      setPurchased(json.voucher);
      toast.success("Digital stay voucher issued and emailed!");
    } catch {
      toast.error("Unexpected error purchasing gift voucher.");
      idempotencyKeyRef.current = crypto.randomUUID();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-on-surface pt-28 sm:pt-32 pb-24">
      {useSquareCard && (
        <Script
          src={squareSdkUrl}
          strategy="afterInteractive"
          onLoad={() => setSdkLoaded(true)}
        />
      )}

      <div className="max-w-5xl mx-auto px-4 md:px-8 space-y-10">
        {/* Editorial Header */}
        <header className="space-y-3 pb-6 border-b border-outline-variant">
          <span className="font-label text-label-md text-secondary uppercase block">
            Digital Stay Certificates · Instant Delivery
          </span>
          <h1 className="font-headline text-display-md-mobile md:text-display-md text-on-surface">
            Gift a Stay at {hotelName}
          </h1>
          <p className="font-body text-body-md text-on-surface-variant max-w-2xl">
            Share a heritage retreat in Vancouver&apos;s historic Chinatown.
            Digital vouchers never expire, apply automatically at checkout, and
            retain any unused balance for future stays.
          </p>
        </header>

        {purchased ? (
          <div className="rounded-md bg-surface-container-lowest border border-emerald-200 p-8 md:p-10 space-y-6 text-center max-w-2xl mx-auto">
            <CheckCircle2 className="h-12 w-12 text-emerald-700 mx-auto" />
            <div className="space-y-2">
              <p className="font-label text-label-sm uppercase text-secondary">
                Stay Certificate Issued
              </p>
              <h2 className="font-headline text-headline-lg text-on-surface">
                {formatCurrency(purchased.amountCents, purchased.currency)} Gift
                Voucher
              </h2>
              <p className="font-body text-body-md text-on-surface-variant">
                Delivered to <strong>{purchased.recipientName}</strong> (
                {purchased.recipientEmail}).
              </p>
            </div>

            <div className="rounded-md bg-primary text-on-primary p-6 space-y-2">
              <span className="font-label text-[10px] uppercase text-inverse-primary block">
                Voucher Redemption Code
              </span>
              <div className="flex items-center justify-center gap-3">
                <span className="font-label text-headline-md tracking-widest">
                  {purchased.code}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(purchased.code);
                    toast.success("Voucher code copied!");
                  }}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-on-primary transition-colors"
                  aria-label="Copy voucher code"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Link
                href="/rooms"
                className="rounded-full bg-secondary hover:bg-accent text-on-secondary px-6 py-3 font-body text-label-lg transition-colors"
              >
                Browse Suites
              </Link>
              <button
                type="button"
                onClick={() => {
                  setPurchased(null);
                  idempotencyKeyRef.current = crypto.randomUUID();
                }}
                className="rounded-full border border-outline-variant bg-surface-container-low hover:border-primary px-6 py-3 font-body text-label-lg text-on-surface transition-colors"
              >
                Purchase Another Voucher
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Form */}
            <form
              onSubmit={handleSubmit}
              className="lg:col-span-7 rounded-md bg-surface-container-lowest border border-outline-variant p-6 md:p-8 space-y-6"
            >
              {/* Denomination Picker */}
              <div className="space-y-3">
                <label className="font-label text-label-sm uppercase text-secondary block">
                  1. Choose Certificate Value ({currency})
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {PRESET_AMOUNTS_CENTS.map((preset) => {
                    const selected = !customDollars && amountCents === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setAmountCents(preset);
                          setCustomDollars("");
                        }}
                        className={`rounded-sm py-3 px-3 font-headline text-title-md border transition-colors tabular-nums ${
                          selected
                            ? "bg-primary text-on-primary border-primary"
                            : "bg-surface-bright text-on-surface border-outline-variant hover:border-primary"
                        }`}
                      >
                        {formatCurrency(preset, currency)}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <span className="font-label text-[11px] uppercase text-on-surface-variant">
                    Or Custom ({currency}):
                  </span>
                  <input
                    type="number"
                    min={25}
                    max={5000}
                    step="1"
                    placeholder="e.g. 350"
                    value={customDollars}
                    onChange={(e) => setCustomDollars(e.target.value)}
                    className="w-36 rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* Recipient & Purchaser Details */}
              <div className="space-y-3 pt-2 border-t border-outline-variant">
                <label className="font-label text-label-sm uppercase text-secondary block">
                  2. Recipient &amp; Sender Details
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="font-label text-[10px] uppercase text-on-surface-variant block mb-1">
                      Recipient Name
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      placeholder="Claire Tremblay"
                      className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="font-label text-[10px] uppercase text-on-surface-variant block mb-1">
                      Recipient Email
                    </label>
                    <input
                      type="email"
                      required
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      placeholder="claire@example.ca"
                      className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="font-label text-[10px] uppercase text-on-surface-variant block mb-1">
                      Your Name
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={purchaserName}
                      onChange={(e) => setPurchaserName(e.target.value)}
                      placeholder="Alex Chan"
                      className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="font-label text-[10px] uppercase text-on-surface-variant block mb-1">
                      Your Email (Receipt)
                    </label>
                    <input
                      type="email"
                      required
                      value={purchaserEmail}
                      onChange={(e) => setPurchaserEmail(e.target.value)}
                      placeholder="alex@example.ca"
                      className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-label text-[10px] uppercase text-on-surface-variant block mb-1">
                    Personal Message (Optional)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={personalMessage}
                    onChange={(e) => setPersonalMessage(e.target.value)}
                    placeholder="Wishing you a restful weekend on East Pender Street..."
                    className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* Payment */}
              <div className="space-y-3 pt-2 border-t border-outline-variant">
                <label className="font-label text-label-sm uppercase text-secondary block">
                  3. Secure Payment
                </label>

                {useSquareCard ? (
                  <div className="space-y-2">
                    <div
                      id={cardContainerId}
                      className="min-h-[96px] rounded-sm border border-outline-variant bg-surface-bright p-3"
                    />
                    {!cardReady && (
                      <p className="font-label text-[10px] uppercase text-on-surface-variant flex items-center gap-1.5">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Loading Square secure card fields...
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="rounded-sm bg-surface-container-low border border-outline-variant p-3.5 font-body text-xs text-on-surface-variant">
                    {localDevMode
                      ? "Local Test Mode active — clicking Purchase will issue a live test voucher immediately without charging a real card."
                      : "Square Payments is not yet configured in Admin Settings. Connect Square in /admin/setup to enable live gift card purchases."}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    (!localDevMode && !square.isConfigured) ||
                    (useSquareCard && !cardReady)
                  }
                  className="w-full h-12 rounded-full bg-secondary hover:bg-accent text-on-secondary font-body text-label-lg inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Lock className="h-4 w-4" />
                  )}
                  <span>
                    Purchase{" "}
                    {Number.isFinite(effectiveAmountCents) &&
                    effectiveAmountCents >= 2500
                      ? formatCurrency(effectiveAmountCents, currency)
                      : ""}{" "}
                    Stay Voucher
                  </span>
                </button>
              </div>
            </form>

            {/* Live Digital Certificate Preview */}
            <aside className="lg:col-span-5 space-y-4 lg:sticky lg:top-28">
              <div className="rounded-md bg-primary text-on-primary p-7 space-y-6 border border-primary-container shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="font-label text-[10px] uppercase tracking-widest text-inverse-primary">
                    Digital Stay Certificate
                  </span>
                  <Gift className="h-5 w-5 text-secondary-container" />
                </div>

                <div className="space-y-1">
                  <p className="font-headline text-headline-md text-on-primary">
                    {hotelName}
                  </p>
                  <p className="font-label text-[10px] uppercase text-inverse-primary">
                    142 East Pender St · Vancouver
                  </p>
                </div>

                <div className="py-4 border-y border-white/15 flex items-baseline justify-between">
                  <span className="font-label text-[10px] uppercase text-inverse-primary">
                    Certificate Value
                  </span>
                  <span className="font-headline text-display-md-mobile text-on-primary tabular-nums">
                    {Number.isFinite(effectiveAmountCents) &&
                    effectiveAmountCents >= 2500
                      ? formatCurrency(effectiveAmountCents, currency)
                      : formatCurrency(25000, currency)}
                  </span>
                </div>

                <div className="space-y-2 text-xs font-body text-inverse-primary">
                  <p>
                    <span className="opacity-70">For:</span>{" "}
                    <strong className="text-on-primary">
                      {recipientName || "Recipient Name"}
                    </strong>
                  </p>
                  <p>
                    <span className="opacity-70">From:</span>{" "}
                    <strong className="text-on-primary">
                      {purchaserName || "Your Name"}
                    </strong>
                  </p>
                  {personalMessage && (
                    <p className="italic pt-1 text-on-primary/90">
                      &ldquo;{personalMessage}&rdquo;
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-md bg-surface-container-low border border-outline-variant p-5 space-y-2 font-body text-xs text-on-surface-variant">
                <p className="font-label text-[10px] uppercase text-primary flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-secondary" />
                  How Redemption Works
                </p>
                <p>
                  Enter the unique <code className="font-mono">GIFT-PS-XXXXXX</code>{" "}
                  code at suite checkout. Partial balances stay saved on the
                  voucher, and eligible cancellations automatically restore
                  credit back to the certificate.
                </p>
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
