"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Minus,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";
import AvailabilityDatePicker from "@/components/rooms/AvailabilityDatePicker";
import { formatShortDisplayDate } from "@/lib/services/searchUtils";
import { diffIsoDays } from "@/lib/services/calendarUtils";

export interface AvailabilitySearchValues {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
}

interface AvailabilitySearchBarProps {
  /** Controlled values (used on /rooms). Omit on Home for standalone redirect mode. */
  values?: AvailabilitySearchValues;
  onSearch?: (next: AvailabilitySearchValues) => void;
  /** When true, submitting redirects to /rooms?... */
  redirectToRooms?: boolean;
  className?: string;
}

export default function AvailabilitySearchBar({
  values,
  onSearch,
  redirectToRooms = false,
  className = "",
}: AvailabilitySearchBarProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [internal, setInternal] = useState<AvailabilitySearchValues>({
    checkIn: values?.checkIn ?? "",
    checkOut: values?.checkOut ?? "",
    adults: values?.adults ?? 2,
    children: values?.children ?? 0,
  });
  const [dateDraft, setDateDraft] = useState<{
    checkIn: string;
    checkOut: string;
  } | null>(null);

  const checkIn = dateDraft?.checkIn ?? values?.checkIn ?? internal.checkIn;
  const checkOut = dateDraft?.checkOut ?? values?.checkOut ?? internal.checkOut;
  const adults = values?.adults ?? internal.adults;
  const children = values?.children ?? internal.children;

  const [openPopover, setOpenPopover] = useState<"dates" | "guests" | null>(
    null
  );

  useEffect(() => {
    if (!openPopover) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpenPopover(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenPopover(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openPopover]);

  const commitSearch = (override?: Partial<AvailabilitySearchValues>) => {
    const next: AvailabilitySearchValues = {
      checkIn: override?.checkIn ?? checkIn,
      checkOut: override?.checkOut ?? checkOut,
      adults: override?.adults ?? adults,
      children: override?.children ?? children,
    };

    setInternal(next);
    setDateDraft(null);
    setOpenPopover(null);

    if (onSearch) {
      onSearch(next);
      return;
    }

    if (redirectToRooms) {
      const qs = new URLSearchParams();
      if (next.checkIn) qs.set("checkIn", next.checkIn);
      if (next.checkOut) qs.set("checkOut", next.checkOut);
      if (next.adults !== 2) qs.set("adults", String(next.adults));
      if (next.children > 0) qs.set("children", String(next.children));
      const query = qs.toString();
      router.push(query ? `/rooms?${query}` : "/rooms");
    }
  };

  const nights =
    checkIn && checkOut && checkOut > checkIn
      ? diffIsoDays(checkIn, checkOut)
      : 0;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-2.5 md:p-3 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-stretch">
        {/* Dates Trigger */}
        <button
          type="button"
          onClick={() =>
            setOpenPopover((p) => (p === "dates" ? null : "dates"))
          }
          className={`md:col-span-6 flex items-center justify-between gap-3 px-4 py-2.5 rounded-sm border text-left transition-colors ${
            openPopover === "dates"
              ? "border-primary bg-surface-container-low"
              : "border-outline-variant/80 bg-surface-bright hover:border-primary"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Calendar className="h-4 w-4 text-secondary shrink-0" />
            <div className="min-w-0">
              <p className="font-label text-[10px] uppercase text-on-surface-variant">
                Check-In · Check-Out
              </p>
              <p className="font-body text-title-md text-on-surface truncate">
                {checkIn && checkOut
                  ? `${formatShortDisplayDate(checkIn)} – ${formatShortDisplayDate(checkOut)}`
                  : checkIn
                    ? `${formatShortDisplayDate(checkIn)} – Add check-out`
                    : "Select your stay dates"}
              </p>
            </div>
          </div>

          {nights > 0 && (
            <span className="shrink-0 font-label text-label-sm uppercase text-secondary bg-secondary-container/70 px-2.5 py-0.5 rounded-sm tabular-nums">
              {nights} {nights === 1 ? "Night" : "Nights"}
            </span>
          )}
        </button>

        {/* Guests Trigger */}
        <button
          type="button"
          onClick={() =>
            setOpenPopover((p) => (p === "guests" ? null : "guests"))
          }
          className={`md:col-span-3 flex items-center justify-between gap-3 px-4 py-2.5 rounded-sm border text-left transition-colors ${
            openPopover === "guests"
              ? "border-primary bg-surface-container-low"
              : "border-outline-variant/80 bg-surface-bright hover:border-primary"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Users className="h-4 w-4 text-secondary shrink-0" />
            <div className="min-w-0">
              <p className="font-label text-[10px] uppercase text-on-surface-variant">
                Guests
              </p>
              <p className="font-body text-title-md text-on-surface truncate">
                {adults} {adults === 1 ? "Adult" : "Adults"}
                {children > 0
                  ? `, ${children} ${children === 1 ? "Child" : "Children"}`
                  : ""}
              </p>
            </div>
          </div>
        </button>

        {/* Submit / Search Button */}
        <div className="md:col-span-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => commitSearch()}
            className="flex-1 h-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2.5 font-body text-label-lg transition-colors duration-150"
          >
            <Search className="h-4 w-4" />
            <span>Check Availability</span>
          </button>

          {(checkIn || checkOut) && onSearch && (
            <button
              type="button"
              aria-label="Clear search dates"
              onClick={() => {
                commitSearch({ checkIn: "", checkOut: "" });
              }}
              className="h-11 w-11 shrink-0 rounded-full border border-outline-variant bg-surface-container-lowest hover:border-primary flex items-center justify-center text-on-surface-variant hover:text-primary transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Visual Calendar Popover */}
      {openPopover === "dates" && (
        <div className="absolute left-0 right-0 md:right-auto md:w-[640px] mt-2 z-30 bg-surface-container-lowest border border-outline-variant rounded-md shadow-xl p-5">
          <AvailabilityDatePicker
            checkIn={checkIn}
            checkOut={checkOut}
            onChange={({ checkIn: nextIn, checkOut: nextOut }) => {
              setDateDraft({ checkIn: nextIn, checkOut: nextOut });
              setInternal((prev) => ({
                ...prev,
                checkIn: nextIn,
                checkOut: nextOut,
              }));
              if (nextIn && nextOut && onSearch) {
                setDateDraft(null);
                onSearch({
                  checkIn: nextIn,
                  checkOut: nextOut,
                  adults,
                  children,
                });
                setOpenPopover(null);
              }
            }}
            monthsToShow={2}
            compact
          />
          <div className="mt-4 pt-3 border-t border-outline-variant flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="rounded-full border border-outline-variant px-4 py-1.5 font-body text-label-md text-on-surface-variant hover:text-primary"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Guests Stepper Popover */}
      {openPopover === "guests" && (
        <div className="absolute left-0 md:left-auto md:right-0 mt-2 z-30 w-full md:w-80 bg-surface-container-lowest border border-outline-variant rounded-md shadow-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-body text-title-md text-on-surface">Adults</p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Ages 13+
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Decrease adults"
                disabled={adults <= 1}
                onClick={() => {
                  const next = Math.max(1, adults - 1);
                  setInternal((prev) => ({ ...prev, adults: next }));
                  if (onSearch) onSearch({ checkIn, checkOut, adults: next, children });
                }}
                className="h-8 w-8 rounded-full border border-outline-variant flex items-center justify-center text-on-surface hover:border-primary disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-6 text-center font-label text-label-lg tabular-nums">
                {adults}
              </span>
              <button
                type="button"
                aria-label="Increase adults"
                disabled={adults >= 10}
                onClick={() => {
                  const next = Math.min(10, adults + 1);
                  setInternal((prev) => ({ ...prev, adults: next }));
                  if (onSearch) onSearch({ checkIn, checkOut, adults: next, children });
                }}
                className="h-8 w-8 rounded-full border border-outline-variant flex items-center justify-center text-on-surface hover:border-primary disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-outline-variant">
            <div>
              <p className="font-body text-title-md text-on-surface">
                Children
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Ages 0–12
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Decrease children"
                disabled={children <= 0}
                onClick={() => {
                  const next = Math.max(0, children - 1);
                  setInternal((prev) => ({ ...prev, children: next }));
                  if (onSearch) onSearch({ checkIn, checkOut, adults, children: next });
                }}
                className="h-8 w-8 rounded-full border border-outline-variant flex items-center justify-center text-on-surface hover:border-primary disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-6 text-center font-label text-label-lg tabular-nums">
                {children}
              </span>
              <button
                type="button"
                aria-label="Increase children"
                disabled={children >= 8}
                onClick={() => {
                  const next = Math.min(8, children + 1);
                  setInternal((prev) => ({ ...prev, children: next }));
                  if (onSearch) onSearch({ checkIn, checkOut, adults, children: next });
                }}
                className="h-8 w-8 rounded-full border border-outline-variant flex items-center justify-center text-on-surface hover:border-primary disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-outline-variant flex justify-end">
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              className="rounded-full bg-primary text-on-primary px-5 py-1.5 font-body text-label-md hover:bg-primary-container transition-colors"
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
