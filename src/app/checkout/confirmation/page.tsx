"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  AlertCircle,
  ArrowRight,
  Calendar,
  CreditCard,
  Copy,
  Check,
  User,
  MessageSquare,
  FileText,
} from "lucide-react";
import { toast } from "sonner";
import { syncBookingPaymentStatus } from "@/lib/services/bookingAction";
import { fallbackConfirmationCode } from "@/lib/services/guestBookingUtils";
import { formatCurrency } from "@/lib/utils";
import type {
  BookingPaymentRecord,
  PricingLineItem,
} from "@/lib/types/payments";

interface ConfirmationBooking {
  id: string;
  confirmation_code?: string | null;
  guest_name?: string | null;
  guest_email?: string | null;
  guest_phone?: string | null;
  guest_count_adults?: number | null;
  guest_count_children?: number | null;
  estimated_arrival_time?: string | null;
  special_requests?: string | null;
  check_in: string;
  check_out: string;
  status: string;
  payment_status: string;
  currency: string;
  nights: number;
  amount_total_cents: number;
  amount_paid_cents: number;
  pricing_breakdown: PricingLineItem[];
  rooms?: {
    name?: string;
    category?: string;
    image_url?: string;
  } | null;
}

function ConfirmationContent() {
  const searchParams = useSearchParams();
  const bookingId = searchParams.get("bookingId");
  const guestToken = searchParams.get("token") ?? undefined;

  const [loading, setLoading] = useState(Boolean(bookingId));
  const [polling, setPolling] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [error, setError] = useState<string | null>(
    bookingId ? null : "Missing reservation reference."
  );
  const [booking, setBooking] = useState<ConfirmationBooking | null>(null);
  const [payments, setPayments] = useState<BookingPaymentRecord[]>([]);

  useEffect(() => {
    if (!bookingId) {
      return;
    }

    let cancelled = false;
    let attempts = 0;

    async function pollStatus() {
      attempts++;
      const res = await syncBookingPaymentStatus(bookingId!, guestToken);
      if (cancelled) return;

      if (!res.success || !res.booking) {
        setError(res.error || "Could not load your reservation confirmation.");
        setLoading(false);
        return;
      }

      const b = res.booking as ConfirmationBooking;
      setBooking(b);
      setPayments((res.payments ?? []) as BookingPaymentRecord[]);
      setLoading(false);

      const isPending =
        b.status === "pending_payment" || b.payment_status === "pending";
      if (isPending && attempts < 8) {
        setPolling(true);
        setTimeout(() => {
          if (!cancelled) void pollStatus();
        }, 2000);
      } else {
        setPolling(false);
      }
    }

    void pollStatus();
    return () => {
      cancelled = true;
    };
  }, [bookingId, guestToken]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-surface gap-4 pt-20">
        <Loader2 className="h-9 w-9 animate-spin text-primary" />
        <p className="font-label text-label-md uppercase text-on-surface-variant">
          Confirming Square Payment...
        </p>
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-surface px-6 pt-20 text-center gap-5">
        <AlertCircle className="h-12 w-12 text-error" />
        <h1 className="font-headline text-headline-lg text-on-surface">
          Reservation Not Found
        </h1>
        <p className="font-body text-body-md text-on-surface-variant max-w-md">
          {error}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link
            href="/manage-booking"
            className="rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-3 font-body text-label-lg transition-colors"
          >
            Look Up Reservation
          </Link>
          <Link
            href="/rooms"
            className="rounded-full border border-outline-variant bg-surface-container-lowest hover:border-primary text-on-surface px-6 py-3 font-body text-label-lg transition-colors"
          >
            Browse Suites
          </Link>
        </div>
      </div>
    );
  }

  const currency = booking.currency || "CAD";
  const confirmationCode =
    booking.confirmation_code || fallbackConfirmationCode(booking.id);
  const remainingCents = Math.max(
    0,
    Number(booking.amount_total_cents || 0) -
      Number(booking.amount_paid_cents || 0)
  );
  const completedPayments = payments.filter((p) =>
    ["completed", "partially_refunded", "refunded"].includes(p.status)
  );
  const isConfirmed = booking.status === "confirmed";

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(confirmationCode);
      setCopiedCode(true);
      toast.success(`Copied ${confirmationCode}`);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      toast.info(`Confirmation code: ${confirmationCode}`);
    }
  };

  const manageHref = booking.guest_email
    ? `/manage-booking?code=${encodeURIComponent(confirmationCode)}&email=${encodeURIComponent(booking.guest_email)}`
    : "/manage-booking";

  return (
    <main className="min-h-screen bg-surface pt-28 pb-24 px-4">
      <div className="max-w-2xl mx-auto bg-surface-container-lowest rounded-md border border-outline-variant p-6 sm:p-8 md:p-10 space-y-8">
        {/* Status Header */}
        <div className="text-center space-y-4">
          <div
            className={`mx-auto h-14 w-14 rounded-full flex items-center justify-center ${
              isConfirmed
                ? "bg-emerald-100 text-emerald-700"
                : "bg-secondary-container text-secondary"
            }`}
          >
            {isConfirmed ? (
              <CheckCircle2 className="h-8 w-8" />
            ) : (
              <Clock className="h-8 w-8 animate-pulse" />
            )}
          </div>
          <div>
            <p className="font-label text-label-sm uppercase text-secondary">
              Confirmation Code
            </p>
            <div className="mt-2 inline-flex items-center gap-2 rounded-sm bg-surface-container-low border border-outline-variant px-4 py-2">
              <span className="font-label text-lg font-semibold tracking-wider text-primary tabular-nums">
                {confirmationCode}
              </span>
              <button
                type="button"
                onClick={copyCode}
                aria-label="Copy confirmation code"
                className="text-on-surface-variant hover:text-primary transition-colors"
              >
                {copiedCode ? (
                  <Check className="h-4 w-4 text-emerald-700" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
            <h1 className="font-headline text-display-md-mobile text-on-surface mt-4">
              {isConfirmed
                ? "Reservation Confirmed"
                : polling
                  ? "Finalizing Your Payment..."
                  : "Payment Pending"}
            </h1>
            <p className="font-body text-body-sm text-on-surface-variant mt-2 max-w-md mx-auto">
              Save your confirmation code above. You can view your receipt, pay
              any remaining balance, or manage your stay anytime with this code
              and your email.
            </p>
          </div>
        </div>

        {/* Stay Summary */}
        <div className="rounded-md bg-surface-container-low border border-outline-variant p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-outline-variant">
            <div>
              <p className="font-label text-label-sm uppercase text-secondary">
                {booking.rooms?.category || "Heritage Suite"}
              </p>
              <p className="font-headline text-headline-md text-on-surface">
                {booking.rooms?.name || "Heritage Suite"}
              </p>
            </div>
            <span className="font-label text-label-sm uppercase bg-surface-container-lowest border border-outline-variant px-3 py-1 rounded-sm text-primary tabular-nums">
              {booking.nights} {booking.nights === 1 ? "Night" : "Nights"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="font-label text-[10px] uppercase text-on-surface-variant mb-1 flex items-center gap-1">
                <Calendar className="h-3 w-3 text-secondary" /> Check-In
              </p>
              <p className="font-body text-title-md text-on-surface tabular-nums">
                {booking.check_in}
              </p>
            </div>
            <div>
              <p className="font-label text-[10px] uppercase text-on-surface-variant mb-1 flex items-center gap-1">
                <Calendar className="h-3 w-3 text-secondary" /> Check-Out
              </p>
              <p className="font-body text-title-md text-on-surface tabular-nums">
                {booking.check_out}
              </p>
            </div>
          </div>

          {/* Guest Details & Requests */}
          {(booking.guest_name ||
            booking.guest_email ||
            booking.estimated_arrival_time ||
            booking.special_requests) && (
            <div className="pt-4 border-t border-outline-variant space-y-2.5 text-sm">
              <div className="flex items-center gap-2 font-label text-[10px] uppercase text-on-surface-variant">
                <User className="h-3.5 w-3.5 text-secondary" />
                Guest &amp; Arrival Details
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-on-surface-variant">
                {booking.guest_name && (
                  <p>
                    <strong className="text-on-surface">Guest:</strong>{" "}
                    {booking.guest_name}
                  </p>
                )}
                {booking.guest_email && (
                  <p>
                    <strong className="text-on-surface">Email:</strong>{" "}
                    {booking.guest_email}
                  </p>
                )}
                {booking.guest_phone && (
                  <p>
                    <strong className="text-on-surface">Phone:</strong>{" "}
                    {booking.guest_phone}
                  </p>
                )}
                {booking.estimated_arrival_time && (
                  <p>
                    <strong className="text-on-surface">Est. Arrival:</strong>{" "}
                    {booking.estimated_arrival_time}
                  </p>
                )}
              </div>
              {booking.special_requests && (
                <div className="rounded-sm bg-surface-container-lowest border border-outline-variant px-3 py-2 text-xs text-on-surface-variant flex items-start gap-2">
                  <MessageSquare className="h-3.5 w-3.5 text-secondary shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-on-surface">Special Request:</strong>{" "}
                    {booking.special_requests}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Pricing Breakdown */}
          <div className="pt-4 border-t border-outline-variant space-y-2 text-sm">
            {(booking.pricing_breakdown ?? []).map((item) => (
              <div
                key={item.id}
                className="flex justify-between text-on-surface-variant"
              >
                <span>{item.name}</span>
                <span className="font-medium text-on-surface tabular-nums">
                  {formatCurrency(item.amountCents, currency)}
                </span>
              </div>
            ))}
            <div className="flex justify-between pt-3 border-t border-outline-variant font-semibold text-on-surface">
              <span>Stay Total ({currency})</span>
              <span className="tabular-nums">
                {formatCurrency(booking.amount_total_cents, currency)}
              </span>
            </div>
            <div className="flex justify-between text-emerald-700 font-medium">
              <span>Paid Today</span>
              <span className="tabular-nums">
                {formatCurrency(booking.amount_paid_cents, currency)}
              </span>
            </div>
            {remainingCents > 0 && (
              <div className="flex justify-between text-secondary font-medium">
                <span>Remaining Balance</span>
                <span className="tabular-nums">
                  {formatCurrency(remainingCents, currency)}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Square Receipts */}
        {completedPayments.length > 0 && (
          <div className="space-y-3">
            <h2 className="font-label text-label-sm uppercase text-on-surface-variant">
              Square Payment Receipts
            </h2>
            {completedPayments.map((pay) => (
              <div
                key={pay.id}
                className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-sm border border-outline-variant bg-surface-container-lowest"
              >
                <div className="flex items-center gap-3">
                  <CreditCard className="h-5 w-5 text-secondary" />
                  <div>
                    <p className="font-body text-title-md text-on-surface capitalize">
                      {pay.kind} Payment —{" "}
                      {formatCurrency(pay.amount_cents, pay.currency)}
                    </p>
                    <p className="font-label text-label-sm text-on-surface-variant uppercase">
                      {pay.card_brand
                        ? `${pay.card_brand} •••• ${pay.card_last_4}`
                        : "Square Payment"}
                    </p>
                  </div>
                </div>
                {pay.receipt_url && (
                  <a
                    href={pay.receipt_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-label text-label-sm uppercase text-primary bg-surface-container-low border border-outline-variant hover:border-primary px-3 py-1.5 rounded-full transition-colors"
                  >
                    View Receipt <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Link
            href={manageHref}
            className="flex-1 rounded-full bg-primary hover:bg-primary-container text-on-primary py-3 px-6 font-body text-label-lg text-center transition-colors flex items-center justify-center gap-2"
          >
            Manage Reservation <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href={`/folio/${booking.id}${guestToken ? `?token=${encodeURIComponent(guestToken)}` : ""}`}
            className="flex-1 rounded-full border border-outline-variant bg-surface-container-low hover:border-primary text-primary py-3 px-6 font-body text-label-lg text-center transition-colors flex items-center justify-center gap-2"
          >
            <FileText className="h-4 w-4 text-secondary" />
            Tax Invoice / Folio
          </Link>
          <Link
            href="/rooms"
            className="rounded-full border border-outline-variant bg-surface-container-lowest hover:border-primary text-on-surface py-3 px-5 font-body text-label-lg text-center transition-colors"
          >
            Suites
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function CheckoutConfirmationPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-surface">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <ConfirmationContent />
    </Suspense>
  );
}
