"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Ban,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  Save,
  Trash2,
  UserX,
  Wrench,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import { calculateInclusiveStayPricing } from "@/lib/services/pricing";
import {
  addIsoDays,
  buildDateRange,
  computeTimelineSpan,
  diffIsoDays,
} from "@/lib/services/calendarUtils";
import {
  createManualBooking,
  createRoomBlock,
  deleteRoomBlock,
  recordManualDeskPayment,
  transitionBookingStatus,
  updateBookingInternalNotes,
} from "@/lib/services/adminCalendarAction";
import type { PublicHotelSettings } from "@/lib/types/payments";
import type {
  BookingLifecycleStatus,
  BookingSourceRecord,
  RoomBlockRecord,
  RoomBlockType,
} from "@/lib/types/pms";

export interface CalendarRoomItem {
  id: string;
  name: string;
  category: string;
  price_per_night: number;
  connected_room_names: string[];
}

export interface CalendarBookingItem {
  id: string;
  room_id: string;
  room_name: string;
  check_in: string;
  check_out: string;
  nights: number;
  status: string;
  payment_status: string;
  currency: string;
  amount_total_cents: number;
  amount_paid_cents: number;
  amount_refunded_cents: number;
  deposit_required_cents: number;
  guest_name: string;
  guest_email: string;
  guest_phone: string;
  internal_notes: string;
  business_source_note: string;
  source_name: string;
  source_color: string;
  checked_in_at: string | null;
  checked_out_at: string | null;
  no_show_at: string | null;
}

const STATUS_STYLES: Record<
  string,
  { bar: string; badge: string; label: string }
> = {
  confirmed: {
    bar: "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    label: "Confirmed",
  },
  checked_in: {
    bar: "bg-blue-600 hover:bg-blue-700 text-white border-blue-700",
    badge: "bg-blue-50 text-blue-700 border-blue-200",
    label: "Checked In",
  },
  checked_out: {
    bar: "bg-slate-500 hover:bg-slate-600 text-white border-slate-600",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    label: "Checked Out",
  },
  pending_payment: {
    bar: "bg-amber-500 hover:bg-amber-600 text-slate-950 border-amber-600",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    label: "Hold / Pending",
  },
  no_show: {
    bar: "bg-rose-600 hover:bg-rose-700 text-white border-rose-700 opacity-75",
    badge: "bg-rose-50 text-rose-700 border-rose-200",
    label: "No-Show",
  },
  cancelled: {
    bar: "bg-zinc-300 hover:bg-zinc-400 text-zinc-700 border-zinc-400 line-through opacity-70",
    badge: "bg-zinc-100 text-zinc-600 border-zinc-200",
    label: "Cancelled",
  },
};

const BLOCK_STYLES: Record<
  RoomBlockType,
  { bar: string; label: string; badge: string }
> = {
  maintenance: {
    bar: "bg-orange-100 hover:bg-orange-200 text-orange-900 border-orange-400 border-dashed",
    badge: "bg-orange-50 text-orange-800 border-orange-200",
    label: "Maintenance",
  },
  renovation: {
    bar: "bg-red-100 hover:bg-red-200 text-red-900 border-red-400 border-dashed",
    badge: "bg-red-50 text-red-800 border-red-200",
    label: "Renovation",
  },
  owner_hold: {
    bar: "bg-purple-100 hover:bg-purple-200 text-purple-900 border-purple-400 border-dashed",
    badge: "bg-purple-50 text-purple-800 border-purple-200",
    label: "Owner Hold",
  },
  ota_sync: {
    bar: "bg-cyan-100 hover:bg-cyan-200 text-cyan-900 border-cyan-400 border-dashed",
    badge: "bg-cyan-50 text-cyan-800 border-cyan-200",
    label: "OTA Sync Block",
  },
};

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatDayHeader(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  return {
    weekday: DAY_NAMES[dow],
    day: d,
    month: MONTH_NAMES[m - 1],
    isWeekend: dow === 5 || dow === 6,
  };
}

export default function BookingCalendarClient({
  initialRooms,
  initialBookings,
  initialBlocks,
  sources,
  settings,
  todayIso,
}: {
  initialRooms: CalendarRoomItem[];
  initialBookings: CalendarBookingItem[];
  initialBlocks: RoomBlockRecord[];
  sources: BookingSourceRecord[];
  settings: PublicHotelSettings;
  todayIso: string;
}) {
  const router = useRouter();
  const [bookings, setBookings] =
    useState<CalendarBookingItem[]>(initialBookings);
  const [blocks, setBlocks] = useState<RoomBlockRecord[]>(initialBlocks);
  const [windowStart, setWindowStart] = useState(addIsoDays(todayIso, -2));
  const [windowDays, setWindowDays] = useState<14 | 30>(14);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [showInactive, setShowInactive] = useState(false);

  // Selected booking drawer state
  const [selectedBooking, setSelectedBooking] =
    useState<CalendarBookingItem | null>(null);
  const [drawerNotes, setDrawerNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [deskPayDollars, setDeskPayDollars] = useState("");
  const [recordingPay, setRecordingPay] = useState(false);
  const [linkLoading, setLinkLoading] = useState(false);

  // Selected block inspector state
  const [selectedBlock, setSelectedBlock] = useState<RoomBlockRecord | null>(
    null
  );
  const [deletingBlock, setDeletingBlock] = useState(false);

  // Create Block modal state
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [blockRoomId, setBlockRoomId] = useState(initialRooms[0]?.id ?? "");
  const [blockStartDate, setBlockStartDate] = useState(todayIso);
  const [blockEndDate, setBlockEndDate] = useState(addIsoDays(todayIso, 2));
  const [blockType, setBlockType] = useState<RoomBlockType>("maintenance");
  const [blockReason, setBlockReason] = useState("");
  const [savingBlock, setSavingBlock] = useState(false);

  // Create Manual Booking modal state
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [newRoomId, setNewRoomId] = useState(initialRooms[0]?.id ?? "");
  const [newCheckIn, setNewCheckIn] = useState(todayIso);
  const [newCheckOut, setNewCheckOut] = useState(addIsoDays(todayIso, 2));
  const [newGuestName, setNewGuestName] = useState("");
  const [newGuestEmail, setNewGuestEmail] = useState("");
  const [newGuestPhone, setNewGuestPhone] = useState("");
  const [newSourceId, setNewSourceId] = useState(
    sources.find((s) => s.code === "walk_in")?.id ?? sources[0]?.id ?? ""
  );
  const [newSourceNote, setNewSourceNote] = useState("");
  const [newInternalNotes, setNewInternalNotes] = useState("");
  const [newPaymentMode, setNewPaymentMode] = useState<
    "unpaid" | "deposit_collected" | "paid_in_full"
  >("deposit_collected");
  const [creatingBooking, setCreatingBooking] = useState(false);

  const dates = useMemo(
    () => buildDateRange(windowStart, windowDays),
    [windowStart, windowDays]
  );

  const categories = useMemo(() => {
    return Array.from(new Set(initialRooms.map((r) => r.category)));
  }, [initialRooms]);

  const visibleRooms = useMemo(() => {
    if (categoryFilter === "all") return initialRooms;
    return initialRooms.filter((r) => r.category === categoryFilter);
  }, [initialRooms, categoryFilter]);

  const visibleBookings = useMemo(() => {
    if (showInactive) return bookings;
    return bookings.filter(
      (b) => b.status !== "cancelled" && b.status !== "no_show"
    );
  }, [bookings, showInactive]);

  const manualBookingPricing = useMemo(() => {
    const room = initialRooms.find((r) => r.id === newRoomId);
    if (!room || !newCheckIn || !newCheckOut || newCheckOut <= newCheckIn) {
      return null;
    }
    const nights = diffIsoDays(newCheckIn, newCheckOut);
    if (nights <= 0 || nights > 60) return null;
    return calculateInclusiveStayPricing({
      nightlyRateDollars: room.price_per_night,
      nights,
      paymentPlan: newPaymentMode === "paid_in_full" ? "full" : "deposit",
      settings,
    });
  }, [initialRooms, newRoomId, newCheckIn, newCheckOut, newPaymentMode, settings]);

  const openBookingDrawer = (b: CalendarBookingItem) => {
    setSelectedBooking(b);
    setDrawerNotes(b.internal_notes);
    const bal = Math.max(0, b.amount_total_cents - b.amount_paid_cents);
    setDeskPayDollars((bal / 100).toFixed(2));
  };

  const openQuickBookingForCell = (roomId: string, isoDate: string) => {
    setNewRoomId(roomId);
    setNewCheckIn(isoDate);
    setNewCheckOut(addIsoDays(isoDate, 2));
    setShowBookingModal(true);
  };

  const openQuickBlockForCell = (roomId: string, isoDate: string) => {
    setBlockRoomId(roomId);
    setBlockStartDate(isoDate);
    setBlockEndDate(addIsoDays(isoDate, 2));
    setBlockType("maintenance");
    setBlockReason("");
    setShowBlockModal(true);
  };

  const handleTransitionStatus = async (
    booking: CalendarBookingItem,
    nextStatus: BookingLifecycleStatus
  ) => {
    if (
      nextStatus === "no_show" &&
      !confirm(
        `Mark ${booking.guest_name}'s stay as No-Show? This retains the 1-night deposit per hotel policy and releases remaining nights back to inventory.`
      )
    ) {
      return;
    }
    if (
      nextStatus === "checked_out" &&
      booking.amount_total_cents > booking.amount_paid_cents
    ) {
      const due = formatCurrency(
        booking.amount_total_cents - booking.amount_paid_cents,
        booking.currency
      );
      if (
        !confirm(
          `This reservation still has an unpaid balance of ${due}. Proceed with Check-Out anyway?`
        )
      ) {
        return;
      }
    }

    try {
      setTransitioning(true);
      const res = await transitionBookingStatus({
        bookingId: booking.id,
        nextStatus,
        internalNotes: drawerNotes,
      });

      if (!res.success) {
        toast.error(res.error || "Status transition failed.");
        return;
      }

      const nowIso = new Date().toISOString();
      const patch: Partial<CalendarBookingItem> = {
        status: nextStatus,
        internal_notes: drawerNotes,
        checked_in_at:
          nextStatus === "checked_in" ? nowIso : booking.checked_in_at,
        checked_out_at:
          nextStatus === "checked_out" ? nowIso : booking.checked_out_at,
        no_show_at: nextStatus === "no_show" ? nowIso : booking.no_show_at,
      };

      setBookings((prev) =>
        prev.map((item) =>
          item.id === booking.id ? { ...item, ...patch } : item
        )
      );
      setSelectedBooking((prev) =>
        prev && prev.id === booking.id ? { ...prev, ...patch } : prev
      );
      toast.success(
        `Reservation marked ${STATUS_STYLES[nextStatus]?.label ?? nextStatus}.`
      );
      router.refresh();
    } finally {
      setTransitioning(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedBooking) return;
    try {
      setSavingNotes(true);
      const res = await updateBookingInternalNotes({
        bookingId: selectedBooking.id,
        internalNotes: drawerNotes,
      });
      if (!res.success) {
        toast.error(res.error || "Could not save notes.");
        return;
      }
      setBookings((prev) =>
        prev.map((b) =>
          b.id === selectedBooking.id
            ? { ...b, internal_notes: drawerNotes }
            : b
        )
      );
      setSelectedBooking((prev) =>
        prev ? { ...prev, internal_notes: drawerNotes } : null
      );
      toast.success("Front-desk notes saved.");
    } finally {
      setSavingNotes(false);
    }
  };

  const handleRecordDeskPayment = async () => {
    if (!selectedBooking) return;
    const cents = Math.round(Number(deskPayDollars) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      toast.warning("Enter a valid positive payment amount.");
      return;
    }
    try {
      setRecordingPay(true);
      const res = await recordManualDeskPayment({
        bookingId: selectedBooking.id,
        amountCents: cents,
      });
      if (!res.success) {
        toast.error(res.error || "Could not record payment.");
        return;
      }
      const applied = Number(res.appliedCents || 0);
      const nextPaid = selectedBooking.amount_paid_cents + applied;
      const nextPayStatus =
        nextPaid >= selectedBooking.amount_total_cents
          ? "paid"
          : "deposit_paid";

      setBookings((prev) =>
        prev.map((b) =>
          b.id === selectedBooking.id
            ? {
                ...b,
                amount_paid_cents: nextPaid,
                payment_status: nextPayStatus,
              }
            : b
        )
      );
      setSelectedBooking((prev) =>
        prev
          ? {
              ...prev,
              amount_paid_cents: nextPaid,
              payment_status: nextPayStatus,
            }
          : null
      );
      const newBal = Math.max(
        0,
        selectedBooking.amount_total_cents - nextPaid
      );
      setDeskPayDollars((newBal / 100).toFixed(2));
      toast.success(
        `Recorded ${formatCurrency(applied, selectedBooking.currency)} desk payment.`
      );
      router.refresh();
    } finally {
      setRecordingPay(false);
    }
  };

  const handleCopyBalanceLink = async (booking: CalendarBookingItem) => {
    try {
      setLinkLoading(true);
      const res = await fetch("/api/payments/square/balance-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Could not create Square balance link.");
      }
      await navigator.clipboard.writeText(data.url).catch(() => {});
      toast.success("Square Balance Payment Link copied to clipboard!");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to create balance link."
      );
    } finally {
      setLinkLoading(false);
    }
  };

  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSavingBlock(true);
      const res = await createRoomBlock({
        room_id: blockRoomId,
        start_date: blockStartDate,
        end_date: blockEndDate,
        block_type: blockType,
        reason: blockReason,
      });
      if (!res.success || !res.block) {
        toast.error(res.error || "Could not create blackout block.");
        return;
      }
      setBlocks((prev) => [...prev, res.block as RoomBlockRecord]);
      setShowBlockModal(false);
      setBlockReason("");
      toast.success("Blackout block added to calendar.");
      router.refresh();
    } finally {
      setSavingBlock(false);
    }
  };

  const handleDeleteBlock = async (block: RoomBlockRecord) => {
    try {
      setDeletingBlock(true);
      const res = await deleteRoomBlock(block.id);
      if (!res.success) {
        toast.error(res.error || "Could not delete block.");
        return;
      }
      setBlocks((prev) => prev.filter((item) => item.id !== block.id));
      setSelectedBlock(null);
      toast.success("Blackout block removed.");
      router.refresh();
    } finally {
      setDeletingBlock(false);
    }
  };

  const handleCreateManualBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setCreatingBooking(true);
      const res = await createManualBooking({
        room_id: newRoomId,
        check_in: newCheckIn,
        check_out: newCheckOut,
        guest_name: newGuestName,
        guest_email: newGuestEmail,
        guest_phone: newGuestPhone,
        booking_source_id: newSourceId || undefined,
        business_source_note: newSourceNote,
        internal_notes: newInternalNotes,
        desk_payment_mode: newPaymentMode,
      });

      if (!res.success || !res.booking) {
        toast.error(res.error || "Could not create reservation.");
        return;
      }

      const b = res.booking as Record<string, unknown>;
      const room = initialRooms.find((r) => r.id === newRoomId);
      const source =
        sources.find((s) => s.id === newSourceId) ?? sources[0];

      const newItem: CalendarBookingItem = {
        id: String(b.id),
        room_id: String(b.room_id),
        room_name: room?.name ?? "Suite",
        check_in: String(b.check_in).slice(0, 10),
        check_out: String(b.check_out).slice(0, 10),
        nights: Number(b.nights || 1),
        status: String(b.status || "confirmed"),
        payment_status: String(b.payment_status || "pending"),
        currency: String(b.currency || settings.currency),
        amount_total_cents: Number(b.amount_total_cents || 0),
        amount_paid_cents: Number(b.amount_paid_cents || 0),
        amount_refunded_cents: 0,
        deposit_required_cents: Number(b.deposit_required_cents || 0),
        guest_name: newGuestName,
        guest_email: newGuestEmail,
        guest_phone: newGuestPhone,
        internal_notes: newInternalNotes,
        business_source_note: newSourceNote,
        source_name: source?.name ?? "Direct Website",
        source_color: source?.color_hex ?? "#059669",
        checked_in_at: null,
        checked_out_at: null,
        no_show_at: null,
      };

      setBookings((prev) => [...prev, newItem]);
      setShowBookingModal(false);
      setNewGuestName("");
      setNewGuestEmail("");
      setNewGuestPhone("");
      setNewSourceNote("");
      setNewInternalNotes("");
      toast.success(`Reservation created for ${newItem.guest_name}.`);
      router.refresh();
    } finally {
      setCreatingBooking(false);
    }
  };

  const colMinWidth = windowDays === 14 ? 66 : 42;

  return (
    <div className="max-w-[1400px] mx-auto space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-amber-600 mb-1">
            <CalendarRange className="h-5 w-5" />
            <span className="text-[11px] font-black uppercase tracking-widest">
              Front-Desk Tape Chart
            </span>
          </div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">
            Visual Booking Calendar
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage suite occupancy, maintenance blackout dates, check-ins,
            no-shows, and walk-in reservations in one timeline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setBlockRoomId(initialRooms[0]?.id ?? "");
              setBlockStartDate(todayIso);
              setBlockEndDate(addIsoDays(todayIso, 2));
              setShowBlockModal(true);
            }}
            className="rounded-xl border-orange-200 bg-orange-50/70 text-orange-800 hover:bg-orange-100 font-bold"
          >
            <Wrench className="h-4 w-4 mr-2" />
            Block Dates
          </Button>
          <Button
            type="button"
            onClick={() => {
              setNewRoomId(initialRooms[0]?.id ?? "");
              setNewCheckIn(todayIso);
              setNewCheckOut(addIsoDays(todayIso, 2));
              setShowBookingModal(true);
            }}
            className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white font-bold shadow-md"
          >
            <Plus className="h-4 w-4 mr-2" />
            New Reservation
          </Button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setWindowStart((s) => addIsoDays(s, -7))}
            className="rounded-xl"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setWindowStart(addIsoDays(todayIso, -2))}
            className="rounded-xl font-bold text-xs"
          >
            Today
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setWindowStart((s) => addIsoDays(s, 7))}
            className="rounded-xl"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          <span className="ml-2 text-xs font-bold text-slate-600">
            {dates[0]} → {dates[dates.length - 1]}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {([14, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setWindowDays(days)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                  windowDays === days
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {days} Days
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700"
          >
            <option value="all">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="accent-amber-600"
            />
            Show Cancelled / No-Show
          </label>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
        {["confirmed", "checked_in", "pending_payment", "checked_out"].map(
          (key) => (
            <span
              key={key}
              className={`px-2.5 py-1 rounded-full border ${STATUS_STYLES[key].badge}`}
            >
              {STATUS_STYLES[key].label}
            </span>
          )
        )}
        {(["maintenance", "owner_hold", "ota_sync"] as const).map((key) => (
          <span
            key={key}
            className={`px-2.5 py-1 rounded-full border border-dashed ${BLOCK_STYLES[key].badge}`}
          >
            {BLOCK_STYLES[key].label}
          </span>
        ))}
        <span className="text-slate-400 font-medium ml-auto hidden md:inline">
          Tip: Click any empty cell to reserve, or Alt+Click to block dates
        </span>
      </div>

      {/* Tape Chart */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <div
            style={{
              minWidth: `${240 + windowDays * colMinWidth}px`,
            }}
          >
            {/* Calendar Header Row */}
            <div
              className="grid border-b border-slate-200 bg-slate-50/90"
              style={{
                gridTemplateColumns: `240px repeat(${windowDays}, minmax(${colMinWidth}px, 1fr))`,
              }}
            >
              <div className="sticky left-0 z-20 bg-slate-50 border-r border-slate-200 px-4 py-3 flex items-center">
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                  Suite ({visibleRooms.length})
                </span>
              </div>
              {dates.map((iso) => {
                const info = formatDayHeader(iso);
                const isToday = iso === todayIso;
                return (
                  <div
                    key={iso}
                    className={`px-1 py-2.5 text-center border-r border-slate-100 last:border-r-0 ${
                      isToday
                        ? "bg-amber-50 border-b-2 border-b-amber-500"
                        : info.isWeekend
                          ? "bg-slate-100/70"
                          : ""
                    }`}
                  >
                    <p className="text-[9px] font-bold uppercase text-slate-400">
                      {info.weekday}
                    </p>
                    <p
                      className={`text-xs font-black mt-0.5 ${
                        isToday ? "text-amber-700" : "text-slate-800"
                      }`}
                    >
                      {info.day}
                    </p>
                    <p className="text-[9px] text-slate-400">{info.month}</p>
                  </div>
                );
              })}
            </div>

            {/* Suite Rows */}
            {visibleRooms.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-400">
                No suites match this filter.
              </div>
            ) : (
              visibleRooms.map((room) => {
                const roomBookings = visibleBookings.filter(
                  (b) => b.room_id === room.id
                );
                const roomBlocks = blocks.filter(
                  (bl) => bl.room_id === room.id
                );

                return (
                  <div
                    key={room.id}
                    className="grid border-b border-slate-100 last:border-b-0 min-h-[78px] relative"
                    style={{
                      gridTemplateColumns: `240px repeat(${windowDays}, minmax(${colMinWidth}px, 1fr))`,
                    }}
                  >
                    {/* Sticky Suite Column */}
                    <div className="sticky left-0 z-20 bg-white border-r border-slate-200 px-4 py-3 flex flex-col justify-center">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {room.name}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                        <span className="font-semibold">{room.category}</span>
                        <span>·</span>
                        <span className="font-bold text-slate-700">
                          CA${room.price_per_night}
                        </span>
                      </div>
                      {room.connected_room_names.length > 0 && (
                        <span
                          className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 truncate"
                          title={`Adjoining: ${room.connected_room_names.join(", ")}`}
                        >
                          <Link2 className="h-3 w-3 shrink-0" />
                          Adjoining: {room.connected_room_names.join(", ")}
                        </span>
                      )}
                    </div>

                    {/* Interactive Day Cells Grid + Overlay Track */}
                    <div
                      className="col-span-full col-start-2 grid relative"
                      style={{
                        gridTemplateColumns: `repeat(${windowDays}, minmax(${colMinWidth}px, 1fr))`,
                      }}
                    >
                      {/* Background Clickable Day Cells */}
                      {dates.map((iso) => {
                        const info = formatDayHeader(iso);
                        const isToday = iso === todayIso;
                        return (
                          <button
                            key={iso}
                            type="button"
                            onClick={(e) =>
                              e.altKey
                                ? openQuickBlockForCell(room.id, iso)
                                : openQuickBookingForCell(room.id, iso)
                            }
                            title={`Click to book ${room.name} starting ${iso} (Alt+Click to block)`}
                            className={`h-full min-h-[78px] border-r border-slate-100 last:border-r-0 transition-colors hover:bg-amber-50/50 ${
                              isToday
                                ? "bg-amber-50/30"
                                : info.isWeekend
                                  ? "bg-slate-50/60"
                                  : "bg-white"
                            }`}
                          />
                        );
                      })}

                      {/* Blackout Block Bars */}
                      {roomBlocks.map((block) => {
                        const span = computeTimelineSpan({
                          itemStart: block.start_date,
                          itemEnd: block.end_date,
                          windowStart,
                          windowDays,
                        });
                        if (!span) return null;
                        const style =
                          BLOCK_STYLES[block.block_type] ??
                          BLOCK_STYLES.maintenance;
                        const leftPct = (span.startCol / windowDays) * 100;
                        const widthPct = (span.colSpan / windowDays) * 100;

                        return (
                          <button
                            key={block.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedBlock(block);
                            }}
                            style={{
                              left: `calc(${leftPct}% + 3px)`,
                              width: `calc(${widthPct}% - 6px)`,
                            }}
                            className={`absolute top-2 bottom-2 z-10 rounded-xl border px-2.5 flex flex-col justify-center text-left transition-all shadow-xs overflow-hidden ${style.bar}`}
                            title={`${style.label}: ${block.start_date} → ${block.end_date}${block.reason ? ` (${block.reason})` : ""}`}
                          >
                            <span className="text-[11px] font-black truncate flex items-center gap-1">
                              <Ban className="h-3 w-3 shrink-0" />
                              {style.label}
                            </span>
                            {block.reason && (
                              <span className="text-[10px] opacity-80 truncate">
                                {block.reason}
                              </span>
                            )}
                          </button>
                        );
                      })}

                      {/* Reservation Bars */}
                      {roomBookings.map((booking) => {
                        const span = computeTimelineSpan({
                          itemStart: booking.check_in,
                          itemEnd: booking.check_out,
                          windowStart,
                          windowDays,
                        });
                        if (!span) return null;
                        const style =
                          STATUS_STYLES[booking.status] ??
                          STATUS_STYLES.confirmed;
                        const leftPct = (span.startCol / windowDays) * 100;
                        const widthPct = (span.colSpan / windowDays) * 100;

                        return (
                          <button
                            key={booking.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openBookingDrawer(booking);
                            }}
                            style={{
                              left: `calc(${leftPct}% + 3px)`,
                              width: `calc(${widthPct}% - 6px)`,
                            }}
                            className={`absolute top-2 bottom-2 z-10 border px-2.5 flex flex-col justify-center text-left transition-all shadow-sm overflow-hidden ${
                              span.clippedLeft
                                ? "rounded-l-none"
                                : "rounded-l-xl"
                            } ${
                              span.clippedRight
                                ? "rounded-r-none"
                                : "rounded-r-xl"
                            } ${style.bar}`}
                            title={`${booking.guest_name} (${booking.source_name}) · ${booking.check_in} → ${booking.check_out}`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="h-2 w-2 rounded-full shrink-0 ring-1 ring-white/70"
                                style={{ backgroundColor: booking.source_color }}
                              />
                              <span className="text-xs font-black truncate">
                                {span.clippedLeft ? "← " : ""}
                                {booking.guest_name}
                                {span.clippedRight ? " →" : ""}
                              </span>
                            </div>
                            <span className="text-[10px] opacity-90 truncate">
                              {booking.source_name} · {style.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Slide-Over Booking Inspector Drawer */}
      {selectedBooking && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full border ${
                      (
                        STATUS_STYLES[selectedBooking.status] ??
                        STATUS_STYLES.confirmed
                      ).badge
                    }`}
                  >
                    {(
                      STATUS_STYLES[selectedBooking.status] ??
                      STATUS_STYLES.confirmed
                    ).label}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: selectedBooking.source_color }}
                    />
                    {selectedBooking.source_name}
                  </span>
                </div>
                <h2 className="text-xl font-black text-slate-900 mt-2">
                  {selectedBooking.guest_name}
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedBooking.guest_email || "No email on file"}
                  {selectedBooking.guest_phone
                    ? ` · ${selectedBooking.guest_phone}`
                    : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {/* Stay Summary */}
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200 text-xs">
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Suite
                  </p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {selectedBooking.room_name}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Stay ({selectedBooking.nights}n)
                  </p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {selectedBooking.check_in} → {selectedBooking.check_out}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Total / Paid
                  </p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {formatCurrency(
                      selectedBooking.amount_total_cents,
                      selectedBooking.currency
                    )}{" "}
                    /{" "}
                    <span className="text-emerald-700">
                      {formatCurrency(
                        selectedBooking.amount_paid_cents,
                        selectedBooking.currency
                      )}
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Balance Due
                  </p>
                  <p className="font-black text-amber-700 mt-0.5">
                    {formatCurrency(
                      Math.max(
                        0,
                        selectedBooking.amount_total_cents -
                          selectedBooking.amount_paid_cents
                      ),
                      selectedBooking.currency
                    )}
                  </p>
                </div>
              </div>

              {/* Front-Desk Lifecycle Actions */}
              <div className="space-y-2.5">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                  Front-Desk Lifecycle Actions
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  {selectedBooking.status === "pending_payment" && (
                    <Button
                      type="button"
                      disabled={transitioning}
                      onClick={() =>
                        handleTransitionStatus(selectedBooking, "confirmed")
                      }
                      className="col-span-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                    >
                      <CheckCircle2 className="h-4 w-4 mr-2" />
                      Confirm Reservation
                    </Button>
                  )}

                  {selectedBooking.status === "confirmed" && (
                    <>
                      <Button
                        type="button"
                        disabled={transitioning}
                        onClick={() =>
                          handleTransitionStatus(selectedBooking, "checked_in")
                        }
                        className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold"
                      >
                        <LogIn className="h-4 w-4 mr-2" />
                        Check In
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={transitioning}
                        onClick={() =>
                          handleTransitionStatus(selectedBooking, "no_show")
                        }
                        className="rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50 font-bold"
                      >
                        <UserX className="h-4 w-4 mr-2" />
                        Mark No-Show
                      </Button>
                    </>
                  )}

                  {selectedBooking.status === "checked_in" && (
                    <Button
                      type="button"
                      disabled={transitioning}
                      onClick={() =>
                        handleTransitionStatus(selectedBooking, "checked_out")
                      }
                      className="col-span-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
                    >
                      <LogOut className="h-4 w-4 mr-2" />
                      Check Out Guest
                    </Button>
                  )}

                  {selectedBooking.status === "no_show" && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={transitioning}
                      onClick={() =>
                        handleTransitionStatus(selectedBooking, "confirmed")
                      }
                      className="col-span-2 rounded-xl border-emerald-200 text-emerald-700 hover:bg-emerald-50 font-bold"
                    >
                      <CheckCircle2 className="h-4 w-4 mr-2" />
                      Reinstate Reservation
                    </Button>
                  )}
                </div>
              </div>

              {/* Collect Remaining Balance */}
              {selectedBooking.amount_total_cents >
                selectedBooking.amount_paid_cents &&
                selectedBooking.status !== "cancelled" && (
                  <div className="space-y-3 p-4 rounded-2xl border border-amber-200 bg-amber-50/50">
                    <p className="text-[10px] font-black uppercase tracking-widest text-amber-800">
                      Collect Remaining Balance
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={deskPayDollars}
                        onChange={(e) => setDeskPayDollars(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-sm font-bold outline-none"
                      />
                      <Button
                        type="button"
                        disabled={recordingPay}
                        onClick={handleRecordDeskPayment}
                        className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white font-bold text-xs shrink-0"
                      >
                        {recordingPay ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          "Mark Desk Paid"
                        )}
                      </Button>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={linkLoading}
                      onClick={() => handleCopyBalanceLink(selectedBooking)}
                      className="w-full rounded-xl bg-white border-amber-200 text-xs font-bold text-slate-800"
                    >
                      {linkLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      ) : (
                        <CreditCard className="h-4 w-4 mr-2 text-amber-600" />
                      )}
                      Generate &amp; Copy Square Balance Link
                    </Button>
                  </div>
                )}

              {/* Internal Front-Desk Notes */}
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                  Internal Front-Desk Notes
                </label>
                <textarea
                  rows={3}
                  value={drawerNotes}
                  onChange={(e) => setDrawerNotes(e.target.value)}
                  placeholder="VIP arrival notes, airport pickup, room preferences..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm outline-none focus:ring-2 focus:ring-amber-500"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={savingNotes}
                  onClick={handleSaveNotes}
                  className="rounded-xl font-bold text-xs"
                >
                  {savingNotes ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Save className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  Save Notes
                </Button>
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
              <span className="text-[10px] font-mono text-slate-400">
                #{selectedBooking.id.slice(0, 8)}
              </span>
              <Link
                href="/admin/bookings"
                className="text-xs font-bold text-amber-700 hover:underline"
              >
                Open Full Ledger &amp; Refunds →
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Block Inspector Modal */}
      {selectedBlock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <span
                  className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full border border-dashed ${
                    (
                      BLOCK_STYLES[selectedBlock.block_type] ??
                      BLOCK_STYLES.maintenance
                    ).badge
                  }`}
                >
                  {(
                    BLOCK_STYLES[selectedBlock.block_type] ??
                    BLOCK_STYLES.maintenance
                  ).label}
                </span>
                <h3 className="text-lg font-black text-slate-900 mt-2">
                  {initialRooms.find((r) => r.id === selectedBlock.room_id)
                    ?.name ?? "Suite Block"}
                </h3>
                <p className="text-xs font-bold text-slate-500 mt-0.5">
                  {selectedBlock.start_date} → {selectedBlock.end_date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBlock(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {selectedBlock.reason && (
              <p className="text-sm text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100">
                {selectedBlock.reason}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSelectedBlock(null)}
                className="rounded-xl"
              >
                Close
              </Button>
              <Button
                type="button"
                disabled={deletingBlock}
                onClick={() => handleDeleteBlock(selectedBlock)}
                className="rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold"
              >
                {deletingBlock ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                ) : (
                  <Trash2 className="h-4 w-4 mr-1.5" />
                )}
                Remove Block
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Create Block Modal */}
      {showBlockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4">
          <form
            onSubmit={handleCreateBlock}
            className="w-full max-w-md bg-white rounded-3xl p-6 md:p-7 shadow-2xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black text-slate-900">
                Block Suite Dates
              </h2>
              <button
                type="button"
                onClick={() => setShowBlockModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Temporarily disable online booking for specific dates without
              taking the entire suite offline.
            </p>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Suite</label>
                <select
                  value={blockRoomId}
                  onChange={(e) => setBlockRoomId(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                >
                  {initialRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={blockStartDate}
                    onChange={(e) => setBlockStartDate(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    End Date (Re-opens)
                  </label>
                  <input
                    type="date"
                    value={blockEndDate}
                    onChange={(e) => setBlockEndDate(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Block Type
                </label>
                <select
                  value={blockType}
                  onChange={(e) =>
                    setBlockType(e.target.value as RoomBlockType)
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                >
                  <option value="maintenance">Maintenance</option>
                  <option value="renovation">Renovation</option>
                  <option value="owner_hold">Owner Hold</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Reason / Notes
                </label>
                <input
                  type="text"
                  value={blockReason}
                  onChange={(e) => setBlockReason(e.target.value)}
                  placeholder="e.g., HVAC servicing or carpet deep clean"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowBlockModal(false)}
                className="rounded-xl"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={savingBlock}
                className="rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold"
              >
                {savingBlock && (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                )}
                Save Blackout Block
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Create Front-Desk Manual Reservation Modal */}
      {showBookingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateManualBooking}
            className="w-full max-w-lg bg-white rounded-3xl p-6 md:p-8 shadow-2xl border border-slate-200 space-y-4 my-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-amber-600">
                  Front-Desk Reservation
                </p>
                <h2 className="text-xl font-black text-slate-900">
                  Create Walk-In / Phone Booking
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowBookingModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-bold text-slate-700">Suite</label>
                <select
                  value={newRoomId}
                  onChange={(e) => setNewRoomId(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                >
                  {initialRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} — CA${r.price_per_night}/night
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Check-In
                </label>
                <input
                  type="date"
                  value={newCheckIn}
                  onChange={(e) => setNewCheckIn(e.target.value)}
                  required
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Check-Out
                </label>
                <input
                  type="date"
                  value={newCheckOut}
                  onChange={(e) => setNewCheckOut(e.target.value)}
                  required
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Guest Full Name *
                </label>
                <input
                  type="text"
                  value={newGuestName}
                  onChange={(e) => setNewGuestName(e.target.value)}
                  placeholder="Alex Mercer"
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Booking Source
                </label>
                <select
                  value={newSourceId}
                  onChange={(e) => setNewSourceId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                >
                  {sources
                    .filter((s) => s.is_active)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Guest Email
                </label>
                <input
                  type="email"
                  value={newGuestEmail}
                  onChange={(e) => setNewGuestEmail(e.target.value)}
                  placeholder="guest@example.ca"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Guest Phone
                </label>
                <input
                  type="text"
                  value={newGuestPhone}
                  onChange={(e) => setNewGuestPhone(e.target.value)}
                  placeholder="+1 (604) 555-0142"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Desk Payment Status
                </label>
                <select
                  value={newPaymentMode}
                  onChange={(e) =>
                    setNewPaymentMode(
                      e.target.value as
                        | "unpaid"
                        | "deposit_collected"
                        | "paid_in_full"
                    )
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                >
                  <option value="deposit_collected">
                    1-Night Deposit Collected
                  </option>
                  <option value="paid_in_full">Paid in Full at Desk</option>
                  <option value="unpaid">Unpaid (Pay at Check-In)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Corporate / Agency Ref (Optional)
                </label>
                <input
                  type="text"
                  value={newSourceNote}
                  onChange={(e) => setNewSourceNote(e.target.value)}
                  placeholder="e.g., Pacific Travel #402"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Internal Notes
                </label>
                <input
                  type="text"
                  value={newInternalNotes}
                  onChange={(e) => setNewInternalNotes(e.target.value)}
                  placeholder="Late arrival, feather-free pillows..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
            </div>

            {manualBookingPricing && (
              <div className="rounded-2xl bg-slate-900 text-white p-4 text-xs flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
                    Tax-Inclusive Total ({manualBookingPricing.nights} nights)
                  </p>
                  <p className="text-slate-300 mt-0.5">
                    Includes{" "}
                    {formatCurrency(
                      manualBookingPricing.taxCents +
                        manualBookingPricing.feeCents,
                      manualBookingPricing.currency
                    )}{" "}
                    in taxes &amp; fees
                  </p>
                </div>
                <p className="text-xl font-black">
                  {formatCurrency(
                    manualBookingPricing.totalCents,
                    manualBookingPricing.currency
                  )}
                </p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowBookingModal(false)}
                className="rounded-xl"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={creatingBooking}
                className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white font-bold"
              >
                {creatingBooking && (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                )}
                Confirm Reservation
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
