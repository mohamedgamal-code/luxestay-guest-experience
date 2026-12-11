"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, ClipboardCheck, Loader2 } from "lucide-react";
import { ARRIVAL_TIME_OPTIONS } from "@/lib/services/guestBookingUtils";
import {
  BEVERAGE_LABELS,
  PILLOW_LABELS,
  formatPreCheckinChips,
  type PillowPreference,
  type WelcomeBeverage,
} from "@/lib/services/preCheckinUtils";

export default function PreArrivalCheckInPanel({
  bookingId,
  guestToken,
  initialCompletedAt,
  initialEta,
  initialPlate,
  initialPillow,
  initialBeverage,
  initialNotes,
  onCompleted,
}: {
  bookingId: string;
  guestToken: string;
  initialCompletedAt?: string | null;
  initialEta?: string;
  initialPlate?: string;
  initialPillow?: string;
  initialBeverage?: string;
  initialNotes?: string;
  onCompleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [completedAt, setCompletedAt] = useState<string | null>(
    initialCompletedAt ?? null
  );
  const [estimatedArrivalTime, setEstimatedArrivalTime] = useState(
    initialEta || ARRIVAL_TIME_OPTIONS[0]
  );
  const [valetVehiclePlate, setValetVehiclePlate] = useState(
    initialPlate || ""
  );
  const [pillowPreference, setPillowPreference] = useState<PillowPreference>(
    (initialPillow as PillowPreference) || ""
  );
  const [welcomeBeverage, setWelcomeBeverage] = useState<WelcomeBeverage>(
    (initialBeverage as WelcomeBeverage) || "wuyi_oolong"
  );
  const [preCheckinNotes, setPreCheckinNotes] = useState(initialNotes || "");
  const [houseRulesAccepted, setHouseRulesAccepted] = useState(
    Boolean(initialCompletedAt)
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const summaryChips = formatPreCheckinChips({
    pillowPreference,
    welcomeBeverage,
    valetVehiclePlate,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!houseRulesAccepted) {
      setError("Please accept the property house rules to continue.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/bookings/pre-checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          guestToken,
          estimatedArrivalTime,
          valetVehiclePlate,
          pillowPreference,
          welcomeBeverage,
          houseRulesAccepted: true,
          preCheckinNotes,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Could not save pre-arrival preferences.");
        return;
      }
      setCompletedAt(json.completedAt || new Date().toISOString());
      setOpen(false);
      toast.success(
        "Digital Pre-Arrival Check-In saved! Our concierge & housekeeping team have your preferences."
      );
      onCompleted();
    } catch {
      setError("Network error saving pre-arrival preferences.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-md bg-surface-container-low border border-outline-variant p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-label text-[10px] uppercase text-secondary">
              Digital Pre-Arrival Check-In
            </span>
            {completedAt && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 font-label text-[10px] uppercase">
                <CheckCircle2 className="h-3 w-3" />
                Pre-Checked In
              </span>
            )}
          </div>
          <h3 className="font-headline text-title-lg text-on-surface">
            {completedAt
              ? "Your Suite Preferences Are Ready"
              : "Breeze Through Lobby Arrival"}
          </h3>
          <p className="font-body text-body-sm text-on-surface-variant">
            {completedAt
              ? "Our front desk and housekeeping team have received your arrival details."
              : "Share your arrival window, pillow & welcome tea preferences, and valet plate ahead of time."}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex items-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2.5 font-body text-label-lg transition-colors"
        >
          <ClipboardCheck className="h-4 w-4" />
          <span>
            {open
              ? "Close Form"
              : completedAt
                ? "Update Preferences"
                : "Complete Pre-Check-In"}
          </span>
        </button>
      </div>

      {completedAt && !open && summaryChips.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {summaryChips.map((chip) => (
            <span
              key={chip}
              className="rounded-full bg-surface-container-lowest border border-outline-variant px-3 py-1 font-label text-[10px] uppercase text-primary"
            >
              {chip}
            </span>
          ))}
        </div>
      )}

      {open && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 pt-3 border-t border-outline-variant"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Estimated Arrival Window
              </label>
              <select
                value={estimatedArrivalTime}
                onChange={(e) => setEstimatedArrivalTime(e.target.value)}
                className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
              >
                {ARRIVAL_TIME_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Valet Vehicle Plate (Optional)
              </label>
              <input
                type="text"
                maxLength={20}
                placeholder="e.g. BC 482-PX"
                value={valetVehiclePlate}
                onChange={(e) =>
                  setValetVehiclePlate(e.target.value.toUpperCase())
                }
                className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-label text-body-sm uppercase text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            <div className="space-y-1">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Pillow Preference
              </label>
              <select
                value={pillowPreference}
                onChange={(e) =>
                  setPillowPreference(e.target.value as PillowPreference)
                }
                className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
              >
                <option value="">Standard Suite Bedding</option>
                {Object.entries(PILLOW_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Complimentary Welcome Beverage
              </label>
              <select
                value={welcomeBeverage}
                onChange={(e) =>
                  setWelcomeBeverage(e.target.value as WelcomeBeverage)
                }
                className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
              >
                {Object.entries(BEVERAGE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="font-label text-[10px] uppercase text-on-surface-variant block">
              Additional Arrival Notes (Optional)
            </label>
            <textarea
              rows={2}
              maxLength={400}
              placeholder="Celebrating an occasion, need a crib, or arriving late?"
              value={preCheckinNotes}
              onChange={(e) => setPreCheckinNotes(e.target.value)}
              className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
            />
          </div>

          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={houseRulesAccepted}
              onChange={(e) => setHouseRulesAccepted(e.target.checked)}
              className="mt-1 h-4 w-4 accent-primary"
            />
            <span className="font-body text-xs text-on-surface-variant leading-relaxed">
              I acknowledge Pender &amp; Silk&apos;s non-smoking sanctuary
              policy, 10:00 PM heritage quiet hours, and valid photo ID
              verification upon lobby arrival.
            </span>
          </label>

          {error && (
            <p className="rounded-sm bg-error-container border border-error/30 px-3.5 py-2 font-body text-xs text-on-error-container">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-secondary hover:bg-accent text-on-secondary px-6 py-2.5 font-body text-label-lg inline-flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            <span>Save Pre-Arrival Check-In</span>
          </button>
        </form>
      )}
    </div>
  );
}
