"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Loader2,
  MessageSquare,
  Phone,
  Search,
  ShieldCheck,
  User,
  XCircle,
  FileText,
} from "lucide-react";
import { toast } from "sonner";
import { cancelBooking } from "@/lib/services/bookingAction";
import { formatCurrency } from "@/lib/utils";
import RescheduleBookingPanel from "@/components/bookings/RescheduleBookingPanel";
import WriteReviewPanel from "@/components/bookings/WriteReviewPanel";
import PreArrivalCheckInPanel from "@/components/bookings/PreArrivalCheckInPanel";
import BookingMessagesPanel from "@/components/bookings/BookingMessagesPanel";
import type { PricingLineItem, RefundEligibility } from "@/lib/types/payments";

interface ManagedBooking {
  id: string;
  confirmation_code: string;
  guest_name: string;
  guest_email: string;
  guest_phone: string;
  guest_count_adults: number;
  guest_count_children: number;
  estimated_arrival_time: string;
  special_requests: string;
  pre_checkin_completed_at?: string | null;
  valet_vehicle_plate?: string;
  pillow_preference?: string;
  welcome_beverage?: string;
  pre_checkin_notes?: string;
  check_in: string;
  check_out: string;
  nights: number;
  status: string;
  payment_status: string;
  currency: string;
  amount_total_cents: number;
  amount_paid_cents: number;
  amount_refunded_cents: number;
  remaining_balance_cents: number;
  pricing_breakdown: PricingLineItem[];
  room: {
    id: string;
    name: string;
    slug?: string;
    category: string;
    image_url: string;
  };
}

interface LookupPayment {
  id: string;
  kind: string;
  method: string;
  status: string;
  currency: string;
  amount_cents: number;
  refunded_cents: number;
  receipt_url: string | null;
  card_brand: string | null;
  card_last_4: string | null;
  paid_at: string | null;
  created_at: string;
}

interface LookupRefund {
  id: string;
  currency: string;
  amount_cents: number;
  status: string;
  reason: string | null;
  created_at: string;
}

interface LookupResponse {
  success: boolean;
  guestToken: string;
  booking: ManagedBooking;
  payments: LookupPayment[];
  refunds: LookupRefund[];
  refundEligibility: RefundEligibility;
  policy: {
    hotelName: string;
    contactPhone: string;
    contactEmail: string;
    contactAddress: string;
    checkinHour: number;
    checkoutHour: number;
    freeCancellationHours: number;
    enableGuestBalanceLinks: boolean;
  };
}

function formatHour(hour: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}:00 ${period}`;
}

function ManageBookingContent() {
  const searchParams = useSearchParams();
  const initialCode = searchParams.get("code") || "";
  const initialEmail = searchParams.get("email") || "";

  const [code, setCode] = useState(initialCode);
  const [email, setEmail] = useState(initialEmail);
  const [loading, setLoading] = useState(Boolean(initialCode && initialEmail));
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LookupResponse | null>(null);

  const [payingBalance, setPayingBalance] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const runLookup = useCallback(
    async (lookupCode: string, lookupEmail: string) => {
      if (!lookupCode.trim() || !lookupEmail.trim()) {
        setError("Please enter both your confirmation code and email address.");
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/bookings/lookup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            confirmationCode: lookupCode.trim(),
            email: lookupEmail.trim(),
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          setResult(null);
          setError(
            json.error ||
              "No reservation found matching that confirmation code and email."
          );
          return;
        }
        setResult(json as LookupResponse);
      } catch {
        setError("Unable to look up your reservation right now.");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Auto-lookup if guest arrived via prefilled link from confirmation page
  useEffect(() => {
    if (!initialCode || !initialEmail) return;
    let active = true;
    fetch("/api/bookings/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        confirmationCode: initialCode.trim(),
        email: initialEmail.trim(),
      }),
    })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        if (!ok || !json.success) {
          setResult(null);
          setError(
            json.error ||
              "No reservation found matching that confirmation code and email."
          );
        } else {
          setError(null);
          setResult(json as LookupResponse);
        }
      })
      .catch(() => {
        if (active) setError("Unable to look up your reservation right now.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [initialCode, initialEmail]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runLookup(code, email);
  };

  const handlePayBalance = async () => {
    if (!result) return;
    setPayingBalance(true);
    try {
      const res = await fetch("/api/payments/square/balance-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: result.booking.id,
          guestToken: result.guestToken,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.url) {
        throw new Error(json.error || "Could not create balance payment link.");
      }
      window.location.href = json.url;
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Balance payment failed."
      );
      setPayingBalance(false);
    }
  };

  const handleCancelBooking = async () => {
    if (!result) return;
    setCancelling(true);
    try {
      const res = await cancelBooking(result.booking.id, result.guestToken);
      if (!res.success) {
        toast.error(res.error || "Could not cancel reservation.");
        return;
      }
      toast.success(
        res.refundedCents && res.refundedCents > 0
          ? `Reservation cancelled. Refund of ${formatCurrency(res.refundedCents, res.currency || result.booking.currency)} initiated.`
          : "Reservation cancelled."
      );
      setConfirmingCancel(false);
      await runLookup(
        result.booking.confirmation_code,
        result.booking.guest_email
      );
    } catch {
      toast.error("Cancellation failed. Please contact our front desk.");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-on-surface pt-28 sm:pt-32 pb-24">
      <div className="max-w-4xl mx-auto px-4 md:px-8 space-y-8">
        {/* Header */}
        <header className="space-y-3 pb-6 border-b border-outline-variant">
          <span className="font-label text-label-md text-secondary uppercase block">
            Guest Self-Service Portal
          </span>
          <h1 className="font-headline text-display-md-mobile md:text-display-md text-on-surface">
            Manage Your Reservation
          </h1>
          <p className="font-body text-body-md text-on-surface-variant max-w-2xl">
            Enter your confirmation code and email address to review your stay
            details, download Square payment receipts, settle a remaining
            balance, or cancel your reservation—no account required.
          </p>
        </header>

        {/* Lookup Form */}
        <form
          onSubmit={handleSubmit}
          className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 md:p-8 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-5 space-y-1.5">
              <label
                htmlFor="lookup-code"
                className="font-label text-[10px] uppercase text-on-surface-variant block"
              >
                Confirmation Code
              </label>
              <input
                id="lookup-code"
                type="text"
                required
                placeholder="e.g. PS-7K4M92"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-label text-label-lg uppercase text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            <div className="md:col-span-5 space-y-1.5">
              <label
                htmlFor="lookup-email"
                className="font-label text-[10px] uppercase text-on-surface-variant block"
              >
                Email Address
              </label>
              <input
                id="lookup-email"
                type="email"
                required
                placeholder="you@example.ca"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={loading}
                className="w-full h-[46px] rounded-full bg-primary hover:bg-primary-container text-on-primary font-body text-label-lg inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <Search className="h-4 w-4" />
                    <span>Find</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-sm bg-error-container border border-error/30 px-4 py-3 flex items-center gap-2.5 font-body text-body-sm text-on-error-container">
              <AlertCircle className="h-4 w-4 text-error shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </form>

        {/* Retrieved Reservation Card */}
        {result && (
          <div className="bg-surface-container-lowest border border-outline-variant rounded-md overflow-hidden">
            {/* Top Banner */}
            <div className="bg-primary text-on-primary px-6 py-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-label text-label-sm uppercase text-inverse-primary">
                  Confirmation Code
                </p>
                <p className="font-headline text-headline-md tracking-wide tabular-nums">
                  {result.booking.confirmation_code}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-white/15 px-3.5 py-1 font-label text-label-sm uppercase text-on-primary">
                  {result.booking.status.replace(/_/g, " ")}
                </span>
                <span className="rounded-full bg-secondary px-3.5 py-1 font-label text-label-sm uppercase text-on-secondary">
                  {result.booking.payment_status.replace(/_/g, " ")}
                </span>
              </div>
            </div>

            <div className="p-6 md:p-8 space-y-8">
              {/* Suite & Stay Dates */}
              <div className="flex flex-col sm:flex-row gap-5 pb-6 border-b border-outline-variant">
                {result.booking.room.image_url && (
                  <div className="relative h-28 w-full sm:w-40 shrink-0 rounded-sm overflow-hidden border border-outline-variant bg-surface-container">
                    <Image
                      src={result.booking.room.image_url}
                      alt={result.booking.room.name}
                      fill
                      className="object-cover"
                      sizes="160px"
                    />
                  </div>
                )}
                <div className="flex-1 space-y-3">
                  <div>
                    <p className="font-label text-label-sm uppercase text-secondary">
                      {result.booking.room.category}
                    </p>
                    <h2 className="font-headline text-headline-md text-on-surface">
                      <Link
                        href={`/rooms/${result.booking.room.slug || result.booking.room.id}`}
                        className="hover:text-primary transition-colors"
                      >
                        {result.booking.room.name}
                      </Link>
                    </h2>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
                    <div>
                      <p className="font-label text-[10px] uppercase text-on-surface-variant flex items-center gap-1">
                        <Calendar className="h-3 w-3 text-secondary" /> Check-In
                      </p>
                      <p className="font-body text-title-md text-on-surface tabular-nums">
                        {result.booking.check_in}
                      </p>
                      <p className="font-label text-[10px] text-on-surface-variant">
                        From {formatHour(result.policy.checkinHour)}
                      </p>
                    </div>
                    <div>
                      <p className="font-label text-[10px] uppercase text-on-surface-variant flex items-center gap-1">
                        <Calendar className="h-3 w-3 text-secondary" />{" "}
                        Check-Out
                      </p>
                      <p className="font-body text-title-md text-on-surface tabular-nums">
                        {result.booking.check_out}
                      </p>
                      <p className="font-label text-[10px] text-on-surface-variant">
                        By {formatHour(result.policy.checkoutHour)}
                      </p>
                    </div>
                    <div>
                      <p className="font-label text-[10px] uppercase text-on-surface-variant">
                        Duration &amp; Guests
                      </p>
                      <p className="font-body text-title-md text-on-surface tabular-nums">
                        {result.booking.nights}{" "}
                        {result.booking.nights === 1 ? "Night" : "Nights"}
                      </p>
                      <p className="font-label text-[10px] text-on-surface-variant">
                        {result.booking.guest_count_adults} Adults
                        {result.booking.guest_count_children > 0
                          ? ` · ${result.booking.guest_count_children} Kids`
                          : ""}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Guest Info & Special Requests */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-6 border-b border-outline-variant">
                <div className="space-y-2">
                  <p className="font-label text-label-sm uppercase text-secondary flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5" /> Guest Contact
                  </p>
                  <p className="font-body text-title-md text-on-surface">
                    {result.booking.guest_name || result.booking.guest_email}
                  </p>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {result.booking.guest_email}
                  </p>
                  {result.booking.guest_phone && (
                    <p className="font-body text-body-sm text-on-surface-variant flex items-center gap-1.5">
                      <Phone className="h-3.5 w-3.5 text-secondary" />
                      {result.booking.guest_phone}
                    </p>
                  )}
                  {result.booking.estimated_arrival_time && (
                    <p className="font-label text-label-sm uppercase text-primary pt-1">
                      Est. Arrival: {result.booking.estimated_arrival_time}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="font-label text-label-sm uppercase text-secondary flex items-center gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5" /> Special Requests
                  </p>
                  <p className="font-body text-body-sm text-on-surface-variant rounded-sm bg-surface-container-low border border-outline-variant p-3">
                    {result.booking.special_requests ||
                      "No special requests noted. Contact our concierge anytime to add preferences."}
                  </p>
                </div>
              </div>

              {/* Folio Summary */}
              <div className="space-y-3 pb-6 border-b border-outline-variant">
                <p className="font-label text-label-sm uppercase text-secondary">
                  Stay Folio &amp; Balance ({result.booking.currency})
                </p>
                <div className="rounded-sm bg-surface-container-low border border-outline-variant p-4 space-y-2 text-sm">
                  {result.booking.pricing_breakdown.map((item) => (
                    <div
                      key={item.id}
                      className="flex justify-between text-on-surface-variant"
                    >
                      <span>{item.name}</span>
                      <span className="font-medium text-on-surface tabular-nums">
                        {formatCurrency(
                          item.amountCents,
                          result.booking.currency
                        )}
                      </span>
                    </div>
                  ))}
                  <div className="flex justify-between pt-3 border-t border-outline-variant font-semibold text-on-surface">
                    <span>Total Stay</span>
                    <span className="tabular-nums">
                      {formatCurrency(
                        result.booking.amount_total_cents,
                        result.booking.currency
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>Paid to Date</span>
                    <span className="tabular-nums">
                      {formatCurrency(
                        result.booking.amount_paid_cents,
                        result.booking.currency
                      )}
                    </span>
                  </div>
                  {result.booking.amount_refunded_cents > 0 && (
                    <div className="flex justify-between text-primary font-medium">
                      <span>Refunded</span>
                      <span className="tabular-nums">
                        {formatCurrency(
                          result.booking.amount_refunded_cents,
                          result.booking.currency
                        )}
                      </span>
                    </div>
                  )}
                  {result.booking.remaining_balance_cents > 0 &&
                    result.booking.status === "confirmed" && (
                      <div className="flex justify-between pt-2 border-t border-outline-variant text-secondary font-semibold">
                        <span>Remaining Balance Due</span>
                        <span className="tabular-nums">
                          {formatCurrency(
                            result.booking.remaining_balance_cents,
                            result.booking.currency
                          )}
                        </span>
                      </div>
                    )}
                </div>
              </div>

              {/* Square Payment Receipts */}
              {result.payments.length > 0 && (
                <div className="space-y-3 pb-6 border-b border-outline-variant">
                  <p className="font-label text-label-sm uppercase text-secondary">
                    Payment History &amp; Receipts
                  </p>
                  <div className="space-y-2.5">
                    {result.payments.map((pay) => (
                      <div
                        key={pay.id}
                        className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-sm border border-outline-variant bg-surface-bright"
                      >
                        <div className="flex items-center gap-3">
                          <CreditCard className="h-4 w-4 text-secondary" />
                          <div>
                            <p className="font-body text-body-sm font-semibold text-on-surface capitalize">
                              {pay.kind} ·{" "}
                              {formatCurrency(pay.amount_cents, pay.currency)}{" "}
                              <span className="font-label text-[10px] uppercase text-on-surface-variant ml-1">
                                ({pay.status.replace(/_/g, " ")})
                              </span>
                            </p>
                            <p className="font-label text-[10px] uppercase text-on-surface-variant">
                              {pay.card_brand
                                ? `${pay.card_brand} •••• ${pay.card_last_4}`
                                : pay.method.replace(/_/g, " ")}
                            </p>
                          </div>
                        </div>
                        {pay.receipt_url && (
                          <a
                            href={pay.receipt_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest hover:border-primary px-3.5 py-1.5 font-label text-label-sm uppercase text-primary transition-colors"
                          >
                            Receipt <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Printable Tax Invoice / Folio (Always available) */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-6 border-b border-outline-variant">
                <div>
                  <p className="font-label text-label-sm uppercase text-secondary">
                    Official Tax Invoice &amp; Folio
                  </p>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    Print or save a PDF copy showing itemized suite rates,
                    British Columbia lodging taxes, and payment receipts.
                  </p>
                </div>
                <Link
                  href={`/folio/${result.booking.id}?token=${encodeURIComponent(result.guestToken)}`}
                  className="inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-low hover:border-primary px-5 py-2.5 font-body text-label-lg text-primary transition-colors"
                >
                  <FileText className="h-4 w-4 text-secondary" />
                  Print / Save Folio
                </Link>
              </div>

              {/* Actions: Pre-Arrival Check-In, Pay Balance, Reschedule & Cancel */}
              {result.booking.status === "confirmed" && (
                <div className="space-y-4">
                  <PreArrivalCheckInPanel
                    bookingId={result.booking.id}
                    guestToken={result.guestToken}
                    initialCompletedAt={result.booking.pre_checkin_completed_at}
                    initialEta={result.booking.estimated_arrival_time}
                    initialPlate={result.booking.valet_vehicle_plate}
                    initialPillow={result.booking.pillow_preference}
                    initialBeverage={result.booking.welcome_beverage}
                    initialNotes={result.booking.pre_checkin_notes}
                    onCompleted={() =>
                      void runLookup(
                        result.booking.confirmation_code,
                        result.booking.guest_email
                      )
                    }
                  />

                  <div className="flex flex-wrap items-center gap-3">
                    {result.booking.remaining_balance_cents > 0 &&
                      result.policy.enableGuestBalanceLinks && (
                        <button
                          type="button"
                          disabled={payingBalance}
                          onClick={handlePayBalance}
                          className="inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-3 font-body text-label-lg transition-colors disabled:opacity-60"
                        >
                          {payingBalance ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CreditCard className="h-4 w-4" />
                          )}
                          <span>
                            Pay Remaining Balance (
                            {formatCurrency(
                              result.booking.remaining_balance_cents,
                              result.booking.currency
                            )}
                            )
                          </span>
                        </button>
                      )}

                    {!confirmingCancel && (
                      <button
                        type="button"
                        onClick={() => setConfirmingCancel(true)}
                        className="inline-flex items-center justify-center gap-2 rounded-full border border-error/40 bg-error-container/40 hover:bg-error-container text-on-error-container px-6 py-3 font-body text-label-lg transition-colors"
                      >
                        <XCircle className="h-4 w-4 text-error" />
                        <span>Cancel Reservation</span>
                      </button>
                    )}

                    <RescheduleBookingPanel
                      bookingId={result.booking.id}
                      guestToken={result.guestToken}
                      currentCheckIn={result.booking.check_in}
                      currentCheckOut={result.booking.check_out}
                      currency={result.booking.currency}
                      onRescheduled={() =>
                        void runLookup(
                          result.booking.confirmation_code,
                          result.booking.guest_email
                        )
                      }
                    />
                  </div>

                  {confirmingCancel && (
                    <div className="rounded-md bg-error-container/50 border border-error/30 p-5 space-y-4">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="h-5 w-5 text-error shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <h3 className="font-body text-title-md text-on-error-container">
                            Confirm Reservation Cancellation
                          </h3>
                          <p className="font-body text-body-sm text-on-error-container/90">
                            {result.refundEligibility.isFreeWindow ? (
                              <>
                                You are within the complimentary{" "}
                                {result.policy.freeCancellationHours}-hour
                                cancellation window. Cancelling now will
                                automatically refund{" "}
                                <strong>
                                  {formatCurrency(
                                    result.refundEligibility.refundableCents,
                                    result.booking.currency
                                  )}
                                </strong>{" "}
                                to your original payment method.
                              </>
                            ) : (
                              <>
                                Because check-in is within{" "}
                                {result.policy.freeCancellationHours} hours, a
                                1-night deposit (
                                <strong>
                                  {formatCurrency(
                                    result.refundEligibility
                                      .retainedDepositCents,
                                    result.booking.currency
                                  )}
                                </strong>
                                ) is retained. Refundable amount:{" "}
                                <strong>
                                  {formatCurrency(
                                    result.refundEligibility.refundableCents,
                                    result.booking.currency
                                  )}
                                </strong>
                                .
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          disabled={cancelling}
                          onClick={handleCancelBooking}
                          className="rounded-full bg-error hover:bg-error/90 text-on-error px-5 py-2 font-body text-label-lg inline-flex items-center gap-2 transition-colors disabled:opacity-60"
                        >
                          {cancelling ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          Yes, Cancel Reservation
                        </button>
                        <button
                          type="button"
                          disabled={cancelling}
                          onClick={() => setConfirmingCancel(false)}
                          className="rounded-full border border-outline-variant bg-surface-container-lowest px-5 py-2 font-body text-label-lg text-on-surface hover:border-primary"
                        >
                          Keep Reservation
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Verified Guest Review Submission (opens on or after check-in date) */}
              {(result.booking.status === "checked_out" ||
                result.booking.status === "checked_in" ||
                (result.booking.status === "confirmed" &&
                  new Date().toISOString().slice(0, 10) >=
                    result.booking.check_in.slice(0, 10))) && (
                <div className="pt-4 border-t border-outline-variant">
                  <WriteReviewPanel
                    bookingId={result.booking.id}
                    guestToken={result.guestToken}
                    defaultGuestName={result.booking.guest_name}
                    suiteName={result.booking.room.name}
                  />
                </div>
              )}

              {/* In-App Concierge Messaging Thread */}
              <div className="pt-4 border-t border-outline-variant">
                <BookingMessagesPanel
                  bookingId={result.booking.id}
                  guestToken={result.guestToken}
                  hotelName={result.policy.hotelName}
                />
              </div>

              {/* Concierge Footer */}
              <div className="pt-4 border-t border-outline-variant flex flex-wrap items-center justify-between gap-3 text-xs text-on-surface-variant">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-secondary" />
                  Need to adjust dates? Contact {result.policy.hotelName}:{" "}
                  <strong className="text-on-surface">
                    {result.policy.contactPhone}
                  </strong>
                </span>
                <span>{result.policy.contactEmail}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ManageBookingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-surface">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <ManageBookingContent />
    </Suspense>
  );
}
