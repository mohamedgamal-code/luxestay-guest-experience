"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  buildMonthCalendarDays,
  findNextBlockedStartAfter,
  formatShortDisplayDate,
  getLocalTodayIso,
  isCheckoutDateAllowed,
  isNightBlocked,
  type SimpleBlockedRange,
} from "@/lib/services/searchUtils";
import { diffIsoDays } from "@/lib/services/calendarUtils";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export interface AvailabilityDatePickerProps {
  checkIn: string;
  checkOut: string;
  onChange: (next: { checkIn: string; checkOut: string }) => void;
  blockedRanges?: SimpleBlockedRange[];
  nightlyRate?: number;
  currency?: string;
  minNights?: number;
  maxNights?: number;
  monthsToShow?: 1 | 2;
  compact?: boolean;
}

function getMonthLabel(year: number, monthIndex: number): string {
  const dt = new Date(Date.UTC(year, monthIndex, 1));
  return dt.toLocaleDateString("en-CA", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function addMonths(
  year: number,
  monthIndex: number,
  delta: number
): { year: number; monthIndex: number } {
  const total = year * 12 + monthIndex + delta;
  return {
    year: Math.floor(total / 12),
    monthIndex: ((total % 12) + 12) % 12,
  };
}

export default function AvailabilityDatePicker({
  checkIn,
  checkOut,
  onChange,
  blockedRanges = [],
  nightlyRate,
  currency = "CAD",
  minNights = 1,
  maxNights = 60,
  monthsToShow = 2,
  compact = false,
}: AvailabilityDatePickerProps) {
  const todayIso = useMemo(() => getLocalTodayIso(), []);
  const initialDate = useMemo(() => {
    if (checkIn && /^\d{4}-\d{2}-\d{2}$/.test(checkIn) && checkIn >= todayIso) {
      const [y, m] = checkIn.split("-").map(Number);
      return { year: y, monthIndex: m - 1 };
    }
    const [y, m] = todayIso.split("-").map(Number);
    return { year: y, monthIndex: m - 1 };
  }, [checkIn, todayIso]);

  const [viewMonth, setViewMonth] = useState(initialDate);
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  const todayParts = useMemo(() => {
    const [y, m] = todayIso.split("-").map(Number);
    return { year: y, monthIndex: m - 1 };
  }, [todayIso]);

  const canGoPrev =
    viewMonth.year * 12 + viewMonth.monthIndex >
    todayParts.year * 12 + todayParts.monthIndex;

  const pickingCheckout = Boolean(checkIn && !checkOut);
  const maxCheckoutBoundary = useMemo(() => {
    if (!pickingCheckout) return null;
    return findNextBlockedStartAfter(checkIn, blockedRanges);
  }, [pickingCheckout, checkIn, blockedRanges]);

  const months = useMemo(() => {
    const list = [viewMonth];
    if (monthsToShow === 2) {
      list.push(addMonths(viewMonth.year, viewMonth.monthIndex, 1));
    }
    return list;
  }, [viewMonth, monthsToShow]);

  const handleDayClick = (iso: string) => {
    // Starting fresh or picking a new check-in
    if (!checkIn || (checkIn && checkOut) || iso <= checkIn) {
      if (iso < todayIso || isNightBlocked(iso, blockedRanges)) return;
      onChange({ checkIn: iso, checkOut: "" });
      return;
    }

    // Picking check-out for existing checkIn
    const allowed = isCheckoutDateAllowed({
      checkIn,
      candidateCheckOut: iso,
      blockedRanges,
      maxNights,
    });
    if (!allowed) {
      // If user clicked a free date past a blocked range, restart selection on that date
      if (!isNightBlocked(iso, blockedRanges) && iso >= todayIso) {
        onChange({ checkIn: iso, checkOut: "" });
      }
      return;
    }

    onChange({ checkIn, checkOut: iso });
  };

  const selectedNights =
    checkIn && checkOut && checkOut > checkIn
      ? diffIsoDays(checkIn, checkOut)
      : 0;

  const currencyPrefix = currency.toUpperCase() === "CAD" ? "CA$" : "$";

  return (
    <div className="space-y-4 select-none">
      {/* Header Controls & Selection Readout */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canGoPrev}
            onClick={() =>
              setViewMonth((m) => addMonths(m.year, m.monthIndex, -1))
            }
            aria-label="Previous month"
            className="h-8 w-8 rounded-full border border-outline-variant bg-surface-container-lowest flex items-center justify-center text-on-surface hover:border-primary disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              setViewMonth((m) => addMonths(m.year, m.monthIndex, 1))
            }
            aria-label="Next month"
            className="h-8 w-8 rounded-full border border-outline-variant bg-surface-container-lowest flex items-center justify-center text-on-surface hover:border-primary transition-colors"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <span className="font-label text-label-sm uppercase text-on-surface-variant ml-1">
            {pickingCheckout
              ? `Select check-out${minNights > 1 ? ` (min ${minNights} nights)` : ""}`
              : selectedNights > 0
                ? `${formatShortDisplayDate(checkIn)} – ${formatShortDisplayDate(checkOut)} · ${selectedNights} ${selectedNights === 1 ? "night" : "nights"}`
                : "Select check-in date"}
          </span>
        </div>

        {(checkIn || checkOut) && (
          <button
            type="button"
            onClick={() => onChange({ checkIn: "", checkOut: "" })}
            className="inline-flex items-center gap-1 font-label text-label-sm uppercase text-secondary hover:text-primary transition-colors"
          >
            <X className="h-3.5 w-3.5" />
            Clear dates
          </button>
        )}
      </div>

      {/* Month Grids */}
      <div
        className={`grid gap-6 ${
          monthsToShow === 2 ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"
        }`}
      >
        {months.map(({ year, monthIndex }) => {
          const cells = buildMonthCalendarDays(year, monthIndex);
          const monthKey = `${year}-${monthIndex}`;
          return (
            <div key={monthKey} className="space-y-2.5">
              <div className="text-center font-headline text-title-md text-primary">
                {getMonthLabel(year, monthIndex)}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {WEEKDAYS.map((day) => (
                  <div
                    key={day}
                    className="text-center font-label text-[10px] uppercase text-on-surface-variant py-1"
                  >
                    {day}
                  </div>
                ))}

                {cells.map((iso, idx) => {
                  if (!iso) {
                    return <div key={`${monthKey}-blank-${idx}`} />;
                  }

                  const dayNumber = Number(iso.slice(8, 10));
                  const isPast = iso < todayIso;
                  const nightBlocked = isNightBlocked(iso, blockedRanges);
                  const isCheckIn = iso === checkIn;
                  const isCheckOut = iso === checkOut;
                  const isToday = iso === todayIso;

                  // Same-day turnover: while picking checkout, the start date of the next
                  // blocked range IS selectable as a check-out date.
                  const isCheckoutBoundaryAllowed =
                    pickingCheckout &&
                    iso > checkIn &&
                    iso === maxCheckoutBoundary &&
                    isCheckoutDateAllowed({
                      checkIn,
                      candidateCheckOut: iso,
                      blockedRanges,
                      maxNights,
                    });

                  const isDisabled =
                    isPast ||
                    (pickingCheckout
                      ? iso > checkIn
                        ? !isCheckoutDateAllowed({
                            checkIn,
                            candidateCheckOut: iso,
                            blockedRanges,
                            maxNights,
                          }) && nightBlocked
                        : nightBlocked
                      : nightBlocked);

                  const effectiveRangeEnd =
                    checkOut ||
                    (pickingCheckout &&
                    hoverDate &&
                    hoverDate > checkIn &&
                    isCheckoutDateAllowed({
                      checkIn,
                      candidateCheckOut: hoverDate,
                      blockedRanges,
                      maxNights,
                    })
                      ? hoverDate
                      : "");

                  const isInRange =
                    Boolean(checkIn && effectiveRangeEnd) &&
                    iso > checkIn &&
                    iso < effectiveRangeEnd;

                  const showUnavailableStrike =
                    nightBlocked && !isCheckoutBoundaryAllowed;

                  return (
                    <button
                      key={iso}
                      type="button"
                      disabled={isDisabled}
                      onMouseEnter={() => setHoverDate(iso)}
                      onMouseLeave={() => setHoverDate(null)}
                      onClick={() => handleDayClick(iso)}
                      title={
                        isCheckoutBoundaryAllowed
                          ? "Check-out only (reserved that evening)"
                          : showUnavailableStrike
                            ? "Unavailable"
                            : iso
                      }
                      className={`relative flex flex-col items-center justify-center rounded-sm transition-colors duration-150 ${
                        compact ? "h-9" : "h-11"
                      } ${
                        isCheckIn || isCheckOut
                          ? "bg-primary text-on-primary font-semibold"
                          : isInRange
                            ? "bg-on-primary-container text-primary font-medium"
                            : isCheckoutBoundaryAllowed
                              ? "bg-secondary-container/70 text-on-secondary-container border border-secondary/40 hover:bg-primary hover:text-on-primary"
                              : isPast || showUnavailableStrike
                                ? "bg-surface-container/60 text-outline/55 cursor-not-allowed line-through"
                                : "bg-surface-container-lowest text-on-surface hover:bg-surface-container-low hover:border hover:border-primary"
                      } ${
                        isToday && !isCheckIn && !isCheckOut
                          ? "ring-1 ring-inset ring-secondary"
                          : ""
                      }`}
                    >
                      <span className="text-xs leading-none tabular-nums">
                        {dayNumber}
                      </span>
                      {!compact &&
                        typeof nightlyRate === "number" &&
                        nightlyRate > 0 &&
                        !isPast &&
                        !showUnavailableStrike &&
                        !isCheckoutBoundaryAllowed && (
                          <span
                            className={`text-[9px] font-label mt-0.5 leading-none tabular-nums ${
                              isCheckIn || isCheckOut
                                ? "text-inverse-primary"
                                : "text-on-surface-variant/80"
                            }`}
                          >
                            {currencyPrefix}
                            {Math.round(nightlyRate)}
                          </span>
                        )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-outline-variant font-label text-[10px] uppercase text-on-surface-variant">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-primary inline-block" />
          Selected
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-surface-container border border-outline-variant inline-block" />
          Reserved / Blocked
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs ring-1 ring-secondary inline-block" />
          Today
        </span>
        {minNights > 1 && (
          <span className="text-secondary ml-auto">
            Min stay: {minNights} nights
          </span>
        )}
      </div>
    </div>
  );
}
