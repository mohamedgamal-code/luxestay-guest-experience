"use client";

import { useEffect, useId, useRef, useState } from "react";
import Script from "next/script";
import type {
  ApplePay,
  Card,
  GooglePay,
  Payments,
  Square as SquareSdkGlobal,
} from "@square/web-payments-sdk-types";
import { Loader2, Lock, ShieldCheck, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import type {
  PaymentPlan,
  SquareEnvironmentMode,
} from "@/lib/types/payments";
import type { GuestDetailsInput } from "@/lib/services/guestBookingUtils";

declare global {
  interface Window {
    Square?: SquareSdkGlobal;
  }
}

interface SquarePaymentFormProps {
  environment: SquareEnvironmentMode;
  appId: string;
  locationId: string;
  currency: string;
  amountCents: number;
  roomId: string;
  roomName: string;
  checkIn: string;
  checkOut: string;
  paymentPlan: PaymentPlan;
  ratePlan?: "flexible" | "non_refundable" | "breakfast_included";
  bookingSourceCode?: string;
  promoCode?: string;
  voucherCode?: string;
  addonIds?: string[];
  guestDetails?: GuestDetailsInput;
  buyerEmail?: string;
  enableApplePay: boolean;
  enableGooglePay: boolean;
  disabled?: boolean;
  onSuccess: (result: {
    bookingId: string;
    confirmationCode?: string | null;
    guestToken?: string | null;
    receiptUrl: string | null;
  }) => void;
  onError: (message: string) => void;
}

export default function SquarePaymentForm({
  environment,
  appId,
  locationId,
  currency,
  amountCents,
  roomId,
  roomName,
  checkIn,
  checkOut,
  paymentPlan,
  ratePlan = "flexible",
  bookingSourceCode,
  promoCode,
  voucherCode,
  addonIds,
  guestDetails,
  buyerEmail,
  enableApplePay,
  enableGooglePay,
  disabled = false,
  onSuccess,
  onError,
}: SquarePaymentFormProps) {
  const uniqueId = useId().replace(/:/g, "");
  const cardContainerId = `sq-card-${uniqueId}`;
  const googlePayContainerId = `sq-gpay-${uniqueId}`;

  const [sdkLoaded, setSdkLoaded] = useState(
    () => typeof window !== "undefined" && Boolean(window.Square)
  );
  const [initializing, setInitializing] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [applePayReady, setApplePayReady] = useState(false);
  const [googlePayReady, setGooglePayReady] = useState(false);

  const paymentsRef = useRef<Payments | null>(null);
  const cardRef = useRef<Card | null>(null);
  const applePayRef = useRef<ApplePay | null>(null);
  const googlePayRef = useRef<GooglePay | null>(null);

  const addonKey = (addonIds ?? []).join(",");

  // Maintain a stable idempotency key per checkout configuration so network retries deduplicate safely
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());
  useEffect(() => {
    idempotencyKeyRef.current = crypto.randomUUID();
  }, [roomId, checkIn, checkOut, paymentPlan, ratePlan, amountCents, promoCode, addonKey]);

  const scriptSrc =
    environment === "production"
      ? "https://web.squarecdn.com/v1/square.js"
      : "https://sandbox.web.squarecdn.com/v1/square.js";

  const amountFormattedDecimal = (amountCents / 100).toFixed(2);

  // Initialize Card iframe once SDK is loaded & appId/locationId are ready
  useEffect(() => {
    if (!sdkLoaded || !appId || !locationId) return;

    let cancelled = false;
    let mountedCard: Card | null = null;

    async function initCard() {
      setInitializing(true);
      setInitError(null);
      try {
        if (!window.Square) {
          throw new Error("Square Web Payments SDK failed to load.");
        }
        const payments = await window.Square.payments(appId, locationId);
        if (cancelled) return;
        paymentsRef.current = payments;

        const card = await payments.card({
          style: {
            ".input-container": {
              borderColor: "#E2E8F0",
              borderRadius: "14px",
            },
            ".input-container.is-focus": {
              borderColor: "#D97706",
            },
            ".input-container.is-error": {
              borderColor: "#EF4444",
            },
            input: {
              backgroundColor: "#F8FAFC",
              color: "#0F172A",
              fontSize: "15px",
              fontWeight: "600",
            },
            "input::placeholder": {
              color: "#94A3B8",
            },
          },
        });

        if (cancelled) {
          await card.destroy();
          return;
        }

        const container = document.getElementById(cardContainerId);
        if (container) {
          container.innerHTML = "";
        }
        await card.attach(`#${cardContainerId}`);
        if (cancelled) {
          await card.destroy();
          return;
        }

        mountedCard = card;
        cardRef.current = card;
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error
              ? err.message
              : "Could not initialize Square card input.";
          setInitError(msg);
        }
      } finally {
        if (!cancelled) {
          setInitializing(false);
        }
      }
    }

    initCard();

    return () => {
      cancelled = true;
      cardRef.current = null;
      if (mountedCard) {
        void mountedCard.destroy().catch(() => {});
      }
    };
  }, [sdkLoaded, appId, locationId, cardContainerId]);

  // Initialize Apple Pay & Google Pay express wallets whenever amount or dates change
  useEffect(() => {
    const payments = paymentsRef.current;
    if (!payments || initializing || amountCents <= 0) return;

    let cancelled = false;
    let mountedApplePay: ApplePay | null = null;
    let mountedGooglePay: GooglePay | null = null;

    async function initWallets() {
      setApplePayReady(false);
      setGooglePayReady(false);

      const paymentRequest = payments!.paymentRequest({
        countryCode: currency === "CAD" ? "CA" : "US",
        currencyCode: currency.toUpperCase(),
        total: {
          amount: amountFormattedDecimal,
          label: `${roomName} (${paymentPlan === "full" ? "Full Stay" : "1-Night Deposit"})`,
        },
      });

      if (enableApplePay) {
        try {
          const ap = await payments!.applePay(paymentRequest);
          if (!cancelled) {
            mountedApplePay = ap;
            applePayRef.current = ap;
            setApplePayReady(true);
          } else {
            await ap.destroy();
          }
        } catch {
          // Apple Pay unavailable on this browser/device — silently hide
        }
      }

      if (enableGooglePay) {
        try {
          const gp = await payments!.googlePay(paymentRequest);
          if (cancelled) {
            await gp.destroy();
            return;
          }
          const gpayEl = document.getElementById(googlePayContainerId);
          if (gpayEl) {
            gpayEl.innerHTML = "";
            await gp.attach(`#${googlePayContainerId}`, {
              buttonColor: "black",
              buttonSizeMode: "fill",
              buttonType: "long",
            });
            if (!cancelled) {
              mountedGooglePay = gp;
              googlePayRef.current = gp;
              setGooglePayReady(true);
            } else {
              await gp.destroy();
            }
          }
        } catch {
          // Google Pay unavailable on this browser/device — silently hide
        }
      }
    }

    initWallets();

    return () => {
      cancelled = true;
      applePayRef.current = null;
      googlePayRef.current = null;
      if (mountedApplePay) {
        void mountedApplePay.destroy().catch(() => {});
      }
      if (mountedGooglePay) {
        void mountedGooglePay.destroy().catch(() => {});
      }
    };
  }, [
    initializing,
    amountCents,
    amountFormattedDecimal,
    currency,
    roomName,
    paymentPlan,
    enableApplePay,
    enableGooglePay,
    googlePayContainerId,
  ]);

  const submitTokenToServer = async (
    sourceId: string,
    verificationToken?: string
  ) => {
    const res = await fetch("/api/payments/square/charge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomId,
        checkIn,
        checkOut,
        paymentPlan,
        ratePlan,
        bookingSourceCode,
        promoCode,
        voucherCode,
        addonIds,
        guestDetails,
        sourceId,
        verificationToken,
        idempotencyKey: idempotencyKeyRef.current,
      }),
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      // Rotate idempotency key after a server-confirmed failure/decline so a fresh card attempt gets a new key
      idempotencyKeyRef.current = crypto.randomUUID();
      throw new Error(data.error || "Payment could not be processed.");
    }

    onSuccess({
      bookingId: data.bookingId,
      confirmationCode: data.confirmationCode ?? null,
      guestToken: data.guestToken ?? null,
      receiptUrl: data.receiptUrl ?? null,
    });
  };

  const handleCardSubmit = async () => {
    if (!cardRef.current || !paymentsRef.current || disabled || submitting) {
      return;
    }

    try {
      setSubmitting(true);
      const tokenResult = await cardRef.current.tokenize({
        amount: amountFormattedDecimal,
        billingContact: buyerEmail ? { email: buyerEmail } : {},
        currencyCode: currency.toUpperCase(),
        intent: "CHARGE",
        customerInitiated: true,
        sellerKeyedIn: false,
      });

      if (tokenResult.status !== "OK") {
        const errMsg =
          "errors" in tokenResult && tokenResult.errors?.[0]?.message
            ? tokenResult.errors[0].message
            : "Please check your card details and try again.";
        throw new Error(errMsg);
      }

      if (!tokenResult.token) {
        throw new Error("Square did not return a payment token.");
      }

      const verificationResult = await paymentsRef.current.verifyBuyer(
        tokenResult.token,
        {
          amount: amountFormattedDecimal,
          currencyCode: currency.toUpperCase(),
          intent: "CHARGE",
          billingContact: buyerEmail ? { email: buyerEmail } : {},
        }
      );

      if (!verificationResult?.token) {
        throw new Error(
          "Cardholder 3D Secure verification did not complete. Please try again."
        );
      }

      await submitTokenToServer(tokenResult.token, verificationResult.token);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Payment failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleWalletPay = async (wallet: "apple" | "google") => {
    const method = wallet === "apple" ? applePayRef.current : googlePayRef.current;
    if (!method || disabled || submitting) return;

    try {
      setSubmitting(true);
      const tokenResult = await method.tokenize();
      if (tokenResult.status !== "OK") {
        const errMsg =
          "errors" in tokenResult && tokenResult.errors?.[0]?.message
            ? tokenResult.errors[0].message
            : "Wallet authorization was cancelled.";
        throw new Error(errMsg);
      }
      if (!tokenResult.token) {
        throw new Error("Wallet did not return a payment token.");
      }
      await submitTokenToServer(tokenResult.token);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Wallet payment failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <Script
        src={scriptSrc}
        strategy="afterInteractive"
        onLoad={() => setSdkLoaded(true)}
        onError={() =>
          setInitError("Could not load Square payment script. Check your connection.")
        }
      />

      {environment === "sandbox" && (
        <div className="flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs font-semibold text-amber-800">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
          Square Sandbox Mode active — use a Square test card (e.g. 4532 0123 4567 8901).
        </div>
      )}

      {/* Express Wallets (Apple Pay / Google Pay) */}
      {(enableApplePay || enableGooglePay) && (
        <div className="space-y-3">
          {applePayReady && (
            <button
              type="button"
              disabled={disabled || submitting}
              onClick={() => handleWalletPay("apple")}
              className="w-full h-12 rounded-xl bg-black text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-zinc-900 transition disabled:opacity-50"
            >
              Pay with Apple Pay
            </button>
          )}
          <div
            id={googlePayContainerId}
            onClick={() => googlePayReady && handleWalletPay("google")}
            className={googlePayReady ? "w-full min-h-[48px]" : "hidden"}
          />
          {(applePayReady || googlePayReady) && (
            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200" />
              <span className="px-3 text-[10px] font-black uppercase tracking-widest text-slate-400">
                Or Pay With Card
              </span>
              <div className="flex-grow border-t border-slate-200" />
            </div>
          )}
        </div>
      )}

      {/* Card Iframe Container */}
      <div className="space-y-2">
        <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
          Card Details
        </label>
        {initializing && !initError && (
          <div className="h-16 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center gap-2 text-xs font-semibold text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
            Loading encrypted Square card fields...
          </div>
        )}
        {initError && (
          <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-xs font-semibold text-red-700 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {initError}
          </div>
        )}
        <div
          id={cardContainerId}
          className={initializing ? "opacity-0 h-0 overflow-hidden" : "min-h-[56px]"}
        />
      </div>

      <Button
        type="button"
        onClick={handleCardSubmit}
        disabled={disabled || initializing || submitting || Boolean(initError)}
        className="w-full bg-slate-950 hover:bg-amber-600 text-white py-7 rounded-2xl font-black text-[11px] uppercase tracking-[0.2em] transition-all shadow-xl shadow-slate-200 flex items-center justify-center gap-2"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Processing Secure Payment...
          </>
        ) : (
          <>
            <Lock className="h-4 w-4" />
            Pay {formatCurrency(amountCents, currency)} Now
          </>
        )}
      </Button>

      <div className="flex items-center justify-center gap-2 text-[11px] text-slate-400">
        <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
        <span>
          PCI-DSS encrypted by Square. Your card number never touches our servers.
        </span>
      </div>
    </div>
  );
}
