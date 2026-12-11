"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CalendarRange, CheckCircle2, Loader2 } from "lucide-react";
import { formatCurrency } from "@/lib/utils";

interface ReschedulePreview {
  checkIn: string;
  checkOut: string;
  nights: number;
  currency: string;
  previousTotalCents: number;
  newTotalCents: number;
  priceDeltaCents: number;
  paidCents: number;
  newRemainingBalanceCents: number;
  creditDueCents: number;
}

export default function RescheduleBookingPanel({
  bookingId,
  guestToken,
  currentCheckIn,
  currentCheckOut,
  currency,
  onRescheduled,
}: {
  bookingId: string;
  guestToken: string;
  currentCheckIn: string;
  currentCheckOut: string;
  currency: string;
  onRescheduled: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [checkIn, setCheckIn] = useState(currentCheckIn.slice(0, 10));
  const [checkOut, setCheckOut] = useState(currentCheckOut.slice(0, 10));
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ReschedulePreview | null>(null);

  const todayMin = new Date().toISOString().slice(0, 10);

  const handleCheckPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPreview(null);
    try {
      setChecking(true);
      const res = await fetch("/api/bookings/reschedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          guestToken,
          checkIn,
          checkOut,
          previewOnly: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Selected dates are unavailable.");
        return;
      }
      setPreview(json as ReschedulePreview);
    } catch {
      setError("Could not check availability right now.");
    } finally {
      setChecking(false);
    }
  };

  const handleConfirm = async () => {
    try {
      setSaving(true);
      const res = await fetch("/api/bookings/reschedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          guestToken,
          checkIn,
          checkOut,
          previewOnly: false,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Could not update stay dates.");
        return;
      }
      const refundedCents = Number(json.refundedCreditCents || 0);
      const pendingCents = Number(json.pendingCreditCents || 0);
      if (refundedCents > 0) {
        toast.success(
          `Reservation rescheduled to ${checkIn} → ${checkOut}. Overpayment credit of ${formatCurrency(refundedCents, currency)} has been automatically refunded to your card.`
        );
      } else if (pendingCents > 0) {
        toast.success(
          `Reservation rescheduled to ${checkIn} → ${checkOut}. Our front desk has been notified to complete your ${formatCurrency(pendingCents, currency)} credit refund.`
        );
      } else {
        toast.success(
          `Reservation rescheduled to ${checkIn} → ${checkOut}. Updated confirmation emailed!`
        );
      }
      setOpen(false);
      setPreview(null);
      onRescheduled();
    } catch {
      toast.error("Unexpected error updating stay dates.");
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center justify-center gap-2 rounded-full border border-outline-variant bg-surface-container-low hover:border-primary text-primary px-6 py-3 font-body text-label-lg transition-colors"
      >
        <CalendarRange className="h-4 w-4 text-secondary" />
        <span>Modify Stay Dates</span>
      </button>
    );
  }

  return (
    <div className="w-full rounded-md bg-surface-container-low border border-outline-variant p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="font-label text-[10px] uppercase text-secondary">
            Self-Service Rescheduling
          </p>
          <h3 className="font-headline text-title-lg text-on-surface">
            Choose New Stay Dates
          </h3>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
            setPreview(null);
          }}
          className="font-label text-[10px] uppercase text-on-surface-variant hover:text-primary"
        >
          Close
        </button>
      </div>

      <form
        onSubmit={handleCheckPreview}
        className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
      >
        <div className="space-y-1">
          <label className="font-label text-[10px] uppercase text-on-surface-variant block">
            New Check-In
          </label>
          <input
            type="date"
            min={todayMin}
            required
            value={checkIn}
            onChange={(e) => {
              setCheckIn(e.target.value);
              setPreview(null);
            }}
            className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
          />
        </div>

        <div className="space-y-1">
          <label className="font-label text-[10px] uppercase text-on-surface-variant block">
            New Check-Out
          </label>
          <input
            type="date"
            min={checkIn || todayMin}
            required
            value={checkOut}
            onChange={(e) => {
              setCheckOut(e.target.value);
              setPreview(null);
            }}
            className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
          />
        </div>

        <button
          type="submit"
          disabled={checking}
          className="rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2.5 font-body text-label-lg inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
        >
          {checking && <Loader2 className="h-4 w-4 animate-spin" />}
          Check Availability
        </button>
      </form>

      {error && (
        <p className="rounded-sm bg-error-container border border-error/30 px-3.5 py-2.5 font-body text-body-sm text-on-error-container">
          {error}
        </p>
      )}

      {preview && (
        <div className="rounded-sm bg-surface-container-lowest border border-emerald-200 p-4 space-y-3">
          <div className="flex items-center gap-2 text-emerald-800 font-body text-body-sm font-semibold">
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
            Suite available for {preview.checkIn} → {preview.checkOut} (
            {preview.nights} {preview.nights === 1 ? "night" : "nights"})
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-body pt-1">
            <div>
              <span className="font-label text-[10px] uppercase text-on-surface-variant block">
                New Stay Total
              </span>
              <span className="font-semibold text-primary tabular-nums">
                {formatCurrency(preview.newTotalCents, currency)}
              </span>
            </div>
            <div>
              <span className="font-label text-[10px] uppercase text-on-surface-variant block">
                Price Difference
              </span>
              <span
                className={`font-semibold tabular-nums ${
                  preview.priceDeltaCents > 0
                    ? "text-secondary"
                    : "text-emerald-700"
                }`}
              >
                {preview.priceDeltaCents >= 0 ? "+" : "-"}
                {formatCurrency(Math.abs(preview.priceDeltaCents), currency)}
              </span>
            </div>
            <div>
              <span className="font-label text-[10px] uppercase text-on-surface-variant block">
                Updated Balance Due
              </span>
              <span className="font-semibold text-on-surface tabular-nums">
                {formatCurrency(preview.newRemainingBalanceCents, currency)}
              </span>
            </div>
          </div>

          {preview.creditDueCents > 0 && (
            <p className="font-body text-xs text-on-surface-variant">
              Your new stay is{" "}
              <strong>{formatCurrency(preview.creditDueCents, currency)}</strong>{" "}
              less than already paid—confirming will automatically refund the
              credit difference to your original Square card.
            </p>
          )}

          <button
            type="button"
            disabled={saving}
            onClick={handleConfirm}
            className="rounded-full bg-secondary hover:bg-accent text-on-secondary px-6 py-2.5 font-body text-label-lg inline-flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirm New Dates
          </button>
        </div>
      )}
    </div>
  );
}
