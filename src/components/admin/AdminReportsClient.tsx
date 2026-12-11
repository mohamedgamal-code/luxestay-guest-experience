"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  BarChart3,
  BedDouble,
  DollarSign,
  Download,
  Loader2,
  Percent,
  Plus,
  Receipt,
  Save,
  Tag,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import { addIsoDays } from "@/lib/services/calendarUtils";
import {
  buildCsv,
  computeHotelReport,
  type ReportBookingInput,
  type ReportRoomInput,
} from "@/lib/services/reportsUtils";
import {
  createBookingSource,
  deleteBookingSource,
  updateBookingSource,
} from "@/lib/services/adminSourcesAction";
import {
  BOOKING_SOURCE_CATEGORIES,
  DIRECT_WEB_SOURCE_ID,
  type BookingSourceCategory,
  type BookingSourceRecord,
  type RoomBlockRecord,
} from "@/lib/types/pms";

type DatePreset = "7d" | "30d" | "month" | "quarter" | "ytd" | "custom";

function computePresetRange(
  preset: Exclude<DatePreset, "custom">,
  todayIso: string
): { from: string; to: string } {
  const [y, m] = todayIso.split("-").map(Number);
  if (preset === "7d") {
    return { from: addIsoDays(todayIso, -6), to: todayIso };
  }
  if (preset === "30d") {
    return { from: addIsoDays(todayIso, -29), to: todayIso };
  }
  if (preset === "month") {
    const first = `${y}-${String(m).padStart(2, "0")}-01`;
    const nextMonthFirst =
      m === 12
        ? `${y + 1}-01-01`
        : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    return { from: first, to: addIsoDays(nextMonthFirst, -1) };
  }
  if (preset === "quarter") {
    const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
    const first = `${y}-${String(qStartMonth).padStart(2, "0")}-01`;
    return { from: first, to: todayIso };
  }
  return { from: `${y}-01-01`, to: todayIso };
}

function triggerCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const CATEGORY_LABELS: Record<BookingSourceCategory, string> = {
  direct: "Direct Web",
  walk_in: "Walk-In",
  phone: "Phone",
  corporate: "Corporate",
  travel_agent: "Travel Agent",
  ota: "OTA Channel",
  metasearch: "Metasearch",
};

export default function AdminReportsClient({
  rooms,
  bookings,
  blocks,
  initialSources,
  currency,
  todayIso,
}: {
  rooms: ReportRoomInput[];
  bookings: ReportBookingInput[];
  blocks: RoomBlockRecord[];
  initialSources: BookingSourceRecord[];
  currency: string;
  todayIso: string;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"analytics" | "sources">(
    "analytics"
  );
  const [sources, setSources] =
    useState<BookingSourceRecord[]>(initialSources);

  // Date & filter state (defaults to Current Month)
  const initialRange = useMemo(
    () => computePresetRange("month", todayIso),
    [todayIso]
  );
  const [preset, setPreset] = useState<DatePreset>("month");
  const [fromDate, setFromDate] = useState(initialRange.from);
  const [toDate, setToDate] = useState(initialRange.to);
  const [sourceFilterId, setSourceFilterId] = useState("all");

  // New Booking Source form state
  const [newName, setNewName] = useState("");
  const [newCode, setNewCode] = useState("");
  const [newCategory, setNewCategory] =
    useState<BookingSourceCategory>("corporate");
  const [newCommissionPct, setNewCommissionPct] = useState("0");
  const [newColor, setNewColor] = useState("#4f46e5");
  const [creatingSource, setCreatingSource] = useState(false);
  const [busySourceId, setBusySourceId] = useState<string | null>(null);

  const report = useMemo(
    () =>
      computeHotelReport({
        fromDate,
        toDate,
        currency,
        rooms,
        bookings,
        blocks,
        sources,
        sourceFilterId,
      }),
    [fromDate, toDate, currency, rooms, bookings, blocks, sources, sourceFilterId]
  );

  const applyPreset = (next: Exclude<DatePreset, "custom">) => {
    const r = computePresetRange(next, todayIso);
    setPreset(next);
    setFromDate(r.from);
    setToDate(r.to);
  };

  const handleExportBookingsCsv = () => {
    const headers = [
      "Booking Ref",
      "Guest Name",
      "Guest Email",
      "Suite",
      "Source",
      "Business Note",
      "Status",
      "Payment Status",
      "Check-In",
      "Check-Out",
      "Total Nights",
      "Nights in Period",
      `Pro-Rated Subtotal (${currency})`,
      `Pro-Rated Gross (${currency})`,
      `Paid (${currency})`,
      `Refunded (${currency})`,
    ];

    const rows = report.windowBookings.map((b) => [
      b.id.slice(0, 8).toUpperCase(),
      b.guest_name,
      b.guest_email,
      b.room_name,
      b.sourceName,
      b.business_source_note,
      b.status,
      b.payment_status,
      b.check_in,
      b.check_out,
      b.nights,
      b.overlapNights,
      (b.proRatedSubtotalCents / 100).toFixed(2),
      (b.proRatedGrossCents / 100).toFixed(2),
      (b.amount_paid_cents / 100).toFixed(2),
      (b.amount_refunded_cents / 100).toFixed(2),
    ]);

    triggerCsvDownload(
      `bookings-ledger-${report.fromDate}-to-${report.toDate}.csv`,
      buildCsv(headers, rows)
    );
    toast.success("Downloaded Bookings Ledger CSV.");
  };

  const handleExportTaxesCsv = () => {
    const headers = [
      "Tax / Fee Name",
      "Type",
      "Rate (%)",
      "Applicable Stays",
      `Remittance Total (${currency})`,
    ];
    const rows = report.taxRemittance.map((t) => [
      t.name,
      t.kind.toUpperCase(),
      t.rate !== undefined ? (t.rate * 100).toFixed(3) : "",
      t.bookingCount,
      (t.amountCents / 100).toFixed(2),
    ]);
    triggerCsvDownload(
      `tax-remittance-${report.fromDate}-to-${report.toDate}.csv`,
      buildCsv(headers, rows)
    );
    toast.success("Downloaded Tax Remittance CSV.");
  };

  const handleExportSourcesCsv = () => {
    const headers = [
      "Booking Source",
      "Code",
      "Category",
      "Bookings",
      "Occupied Room-Nights",
      `Room Subtotal (${currency})`,
      `Gross Revenue (${currency})`,
      "Commission Rate (%)",
      `Est. Commission (${currency})`,
      `Net Revenue (${currency})`,
      "Revenue Share (%)",
    ];
    const rows = report.sourceAttribution.map((s) => [
      s.name,
      s.code,
      s.category,
      s.bookingCount,
      s.occupiedNights,
      (s.roomSubtotalCents / 100).toFixed(2),
      (s.grossRevenueCents / 100).toFixed(2),
      (s.commissionRate * 100).toFixed(2),
      (s.estimatedCommissionCents / 100).toFixed(2),
      (s.netRevenueCents / 100).toFixed(2),
      s.revenueSharePct.toFixed(1),
    ]);
    triggerCsvDownload(
      `source-attribution-${report.fromDate}-to-${report.toDate}.csv`,
      buildCsv(headers, rows)
    );
    toast.success("Downloaded Source Attribution CSV.");
  };

  const handleCreateSource = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedCode = (
      newCode || newName.toLowerCase().replace(/[^a-z0-9]+/g, "_")
    )
      .replace(/^_+|_+$/g, "")
      .slice(0, 40);
    const rate = Math.max(0, Math.min(50, Number(newCommissionPct) || 0)) / 100;

    try {
      setCreatingSource(true);
      const res = await createBookingSource({
        code: normalizedCode,
        name: newName.trim(),
        category: newCategory,
        commission_rate: rate,
        color_hex: newColor,
        is_active: true,
      });

      if (!res.success || !res.source) {
        toast.error(res.error || "Could not create booking source.");
        return;
      }

      setSources((prev) =>
        [...prev, res.source as BookingSourceRecord].sort((a, b) =>
          a.name.localeCompare(b.name)
        )
      );
      setNewName("");
      setNewCode("");
      setNewCommissionPct("0");
      toast.success("Booking source added.");
      router.refresh();
    } finally {
      setCreatingSource(false);
    }
  };

  const handleUpdateSource = async (src: BookingSourceRecord) => {
    try {
      setBusySourceId(src.id);
      const res = await updateBookingSource({
        id: src.id,
        name: src.name,
        category: src.category,
        commission_rate: Number(src.commission_rate || 0),
        color_hex: src.color_hex,
        is_active: src.is_active,
      });
      if (!res.success) {
        toast.error(res.error || "Could not update source.");
        return;
      }
      toast.success(`Saved ${src.name}.`);
      router.refresh();
    } finally {
      setBusySourceId(null);
    }
  };

  const handleDeleteSource = async (src: BookingSourceRecord) => {
    if (
      !confirm(
        `Delete custom source "${src.name}"? Existing bookings keep their financials and fall back to Direct Website.`
      )
    ) {
      return;
    }
    try {
      setBusySourceId(src.id);
      const res = await deleteBookingSource(src.id);
      if (!res.success) {
        toast.error(res.error || "Could not delete source.");
        return;
      }
      setSources((prev) => prev.filter((item) => item.id !== src.id));
      toast.success(`Deleted ${src.name}.`);
      router.refresh();
    } finally {
      setBusySourceId(null);
    }
  };

  const maxDailyRevenue = Math.max(
    1,
    ...report.dailyTrend.map((d) => d.roomRevenueCents)
  );

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-amber-600 mb-1">
            <BarChart3 className="h-5 w-5" />
            <span className="text-[11px] font-black uppercase tracking-widest">
              Hospitality Intelligence &amp; Attribution
            </span>
          </div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">
            Hotel Reports &amp; Booking Sources
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Occupancy %, ADR, RevPAR, BC tax remittance summaries, channel
            attribution, and sanitized CSV exports.
          </p>
        </div>

        {/* Tab switcher */}
        <div className="inline-flex rounded-2xl bg-slate-200/70 p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab("analytics")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              activeTab === "analytics"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <TrendingUp className="h-4 w-4" />
            Analytics &amp; Exports
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("sources")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
              activeTab === "sources"
                ? "bg-slate-900 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Tag className="h-4 w-4" />
            Booking Sources ({sources.length})
          </button>
        </div>
      </div>

      {activeTab === "analytics" ? (
        <>
          {/* Filter & Export Bar */}
          <div className="bg-white rounded-3xl border border-slate-200 p-4 md:p-5 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["7d", "Last 7 Days"],
                    ["30d", "Last 30 Days"],
                    ["month", "This Month"],
                    ["quarter", "This Quarter"],
                    ["ytd", "Year to Date"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyPreset(key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      preset === key
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setPreset("custom");
                    setFromDate(e.target.value);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold"
                />
                <span className="text-xs font-bold text-slate-400">to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setPreset("custom");
                    setToDate(e.target.value);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold"
                />
                <select
                  value={sourceFilterId}
                  onChange={(e) => setSourceFilterId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700"
                >
                  <option value="all">All Booking Sources</option>
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <p className="text-xs text-slate-500 font-medium">
                Period:{" "}
                <strong className="text-slate-800">
                  {report.fromDate} → {report.toDate}
                </strong>{" "}
                ({report.windowDays} days · {report.sellableRoomNights} sellable
                room-nights
                {report.outOfOrderNights > 0
                  ? `, ${report.outOfOrderNights} out-of-order`
                  : ""}
                )
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleExportBookingsCsv}
                  className="rounded-xl text-xs font-bold"
                >
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Bookings CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleExportTaxesCsv}
                  className="rounded-xl text-xs font-bold"
                >
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Tax Remittance CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleExportSourcesCsv}
                  className="rounded-xl text-xs font-bold"
                >
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Sources CSV
                </Button>
              </div>
            </div>
          </div>

          {/* Core Hospitality KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              icon={<Percent className="h-5 w-5 text-blue-600" />}
              label="Occupancy Rate"
              value={`${(report.occupancyRate * 100).toFixed(1)}%`}
              sub={`${report.occupiedRoomNights} / ${report.sellableRoomNights} sellable nights`}
            />
            <KpiCard
              icon={<DollarSign className="h-5 w-5 text-emerald-600" />}
              label="ADR (Avg Daily Rate)"
              value={formatCurrency(report.adrCents, report.currency)}
              sub={`RevPAR: ${formatCurrency(report.revparCents, report.currency)}`}
            />
            <KpiCard
              icon={<TrendingUp className="h-5 w-5 text-amber-600" />}
              label="Gross Stay Revenue"
              value={formatCurrency(report.grossRevenueCents, report.currency)}
              sub={`Room: ${formatCurrency(report.roomSubtotalCents, report.currency)} · Taxes/Fees: ${formatCurrency(report.taxCents + report.feeCents, report.currency)}`}
            />
            <KpiCard
              icon={<Receipt className="h-5 w-5 text-purple-600" />}
              label="Net Collected Cash"
              value={formatCurrency(report.netCollectedCents, report.currency)}
              sub={`Balance Due: ${formatCurrency(report.outstandingBalanceCents, report.currency)} · Cancel/No-Show: ${((report.cancellationRate + report.noShowRate) * 100).toFixed(1)}%`}
            />
          </div>

          {/* Daily Occupancy & Room Revenue Trend */}
          <section className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  Daily Occupancy &amp; Room Revenue Trend
                </h2>
                <p className="text-xs text-slate-500">
                  Hover any bar to inspect daily occupied suites and room
                  subtotal revenue.
                </p>
              </div>
              <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
                {report.activeOrCompletedBookings} active stays ·{" "}
                {report.cancelledBookings} cancelled · {report.noShowBookings}{" "}
                no-show
              </span>
            </div>

            {report.dailyTrend.length > 0 && (
              <div className="overflow-x-auto pb-2">
                <div
                  className="flex items-end gap-1.5 h-44 pt-6"
                  style={{
                    minWidth: `${Math.max(520, report.dailyTrend.length * 22)}px`,
                  }}
                >
                  {report.dailyTrend.map((point) => {
                    const heightPct = Math.max(
                      4,
                      Math.round(
                        (point.roomRevenueCents / maxDailyRevenue) * 100
                      )
                    );
                    const occPct = Math.round(point.occupancyRate * 100);
                    return (
                      <div
                        key={point.date}
                        className="flex-1 flex flex-col items-center justify-end h-full group relative"
                      >
                        <div className="hidden group-hover:block absolute -top-2 z-20 whitespace-nowrap rounded-lg bg-slate-900 text-white text-[10px] font-bold px-2 py-1 shadow-lg pointer-events-none">
                          {point.date}: {occPct}% ({point.occupiedRooms}/
                          {point.sellableRooms}) ·{" "}
                          {formatCurrency(
                            point.roomRevenueCents,
                            report.currency
                          )}
                        </div>
                        <div
                          style={{ height: `${heightPct}%` }}
                          className={`w-full max-w-[26px] rounded-t-lg transition-all ${
                            point.occupiedRooms > 0
                              ? "bg-amber-500 group-hover:bg-slate-900"
                              : "bg-slate-100"
                          }`}
                        />
                        <span className="text-[9px] text-slate-400 font-semibold mt-1.5">
                          {point.date.slice(8)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Source Attribution & Tax Remittance Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Booking Source Attribution */}
            <section className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  Booking Source Attribution
                </h2>
                <p className="text-xs text-slate-500">
                  Gross stay revenue, estimated OTA commissions, and net revenue
                  by channel.
                </p>
              </div>

              {report.sourceAttribution.length === 0 ? (
                <p className="text-sm text-slate-400 py-8 text-center">
                  No revenue-bearing stays in this date range.
                </p>
              ) : (
                <div className="space-y-4">
                  {report.sourceAttribution.map((src) => (
                    <div key={src.sourceId} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2 font-bold text-slate-900">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: src.colorHex }}
                          />
                          <span>{src.name}</span>
                          <span className="text-[10px] font-semibold text-slate-400">
                            ({src.bookingCount} stays · {src.occupiedNights}n)
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="font-black text-slate-900">
                            {formatCurrency(
                              src.grossRevenueCents,
                              report.currency
                            )}
                          </span>
                          <span className="ml-2 text-[10px] font-bold text-slate-400">
                            {src.revenueSharePct.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(3, src.revenueSharePct)}%`,
                            backgroundColor: src.colorHex,
                          }}
                        />
                      </div>
                      {src.estimatedCommissionCents > 0 && (
                        <p className="text-[11px] text-slate-500">
                          Est. commission ({(src.commissionRate * 100).toFixed(1)}
                          %):{" "}
                          <span className="font-bold text-rose-600">
                            -
                            {formatCurrency(
                              src.estimatedCommissionCents,
                              report.currency
                            )}
                          </span>{" "}
                          → Net:{" "}
                          <span className="font-bold text-emerald-700">
                            {formatCurrency(
                              src.netRevenueCents,
                              report.currency
                            )}
                          </span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Itemized Tax & Fee Remittance */}
            <section className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  Tax &amp; Fee Remittance Summary
                </h2>
                <p className="text-xs text-slate-500">
                  Pro-rated itemized GST, BC PST, MRDT, and fees for accounting
                  remittance.
                </p>
              </div>

              {report.taxRemittance.length === 0 ? (
                <p className="text-sm text-slate-400 py-8 text-center">
                  No tax or fee line items recorded in this period.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {report.taxRemittance.map((row) => (
                    <div
                      key={`${row.kind}:${row.id}:${row.name}`}
                      className="py-3 flex items-center justify-between text-sm"
                    >
                      <div>
                        <p className="font-bold text-slate-900">{row.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {row.kind.toUpperCase()}
                          {row.rate !== undefined
                            ? ` · ${(row.rate * 100).toFixed(2)}%`
                            : ""}{" "}
                          · {row.bookingCount} stay
                          {row.bookingCount === 1 ? "" : "s"}
                        </p>
                      </div>
                      <span className="font-black text-slate-900">
                        {formatCurrency(row.amountCents, report.currency)}
                      </span>
                    </div>
                  ))}
                  <div className="pt-3 flex items-center justify-between text-sm font-black">
                    <span className="text-slate-600 uppercase text-xs tracking-wider">
                      Total Taxes &amp; Fees
                    </span>
                    <span className="text-amber-700">
                      {formatCurrency(
                        report.taxCents + report.feeCents,
                        report.currency
                      )}
                    </span>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Per-Suite Performance Table */}
          <section className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex items-center gap-2.5">
              <BedDouble className="h-5 w-5 text-amber-600" />
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  Suite Performance Breakdown
                </h2>
                <p className="text-xs text-slate-500">
                  Occupancy, ADR, RevPAR, and maintenance downtime per suite.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100 text-sm">
                <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-6 py-3.5 text-left">Suite</th>
                    <th className="px-4 py-3.5 text-right">Sellable</th>
                    <th className="px-4 py-3.5 text-right">Maint. OOO</th>
                    <th className="px-4 py-3.5 text-right">Occupied</th>
                    <th className="px-4 py-3.5 text-right">Occupancy</th>
                    <th className="px-4 py-3.5 text-right">ADR</th>
                    <th className="px-4 py-3.5 text-right">RevPAR</th>
                    <th className="px-6 py-3.5 text-right">Gross Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.suitePerformance.map((suite) => (
                    <tr key={suite.roomId} className="hover:bg-slate-50/70">
                      <td className="px-6 py-4">
                        <p className="font-bold text-slate-900">
                          {suite.roomName}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {suite.category}
                        </p>
                      </td>
                      <td className="px-4 py-4 text-right font-semibold text-slate-600">
                        {suite.sellableNights}n
                      </td>
                      <td className="px-4 py-4 text-right font-semibold text-orange-600">
                        {suite.outOfOrderNights}n
                      </td>
                      <td className="px-4 py-4 text-right font-bold text-slate-900">
                        {suite.occupiedNights}n
                      </td>
                      <td className="px-4 py-4 text-right font-black text-blue-700">
                        {(suite.occupancyRate * 100).toFixed(1)}%
                      </td>
                      <td className="px-4 py-4 text-right font-semibold text-slate-700">
                        {formatCurrency(suite.adrCents, report.currency)}
                      </td>
                      <td className="px-4 py-4 text-right font-semibold text-slate-700">
                        {formatCurrency(suite.revparCents, report.currency)}
                      </td>
                      <td className="px-6 py-4 text-right font-black text-slate-900">
                        {formatCurrency(
                          suite.grossRevenueCents,
                          report.currency
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        /* TAB 2: SOURCE & BUSINESS SOURCE MANAGEMENT */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Add Custom Source Form */}
          <form
            onSubmit={handleCreateSource}
            className="lg:col-span-4 bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4 h-fit"
          >
            <div>
              <h2 className="text-lg font-black text-slate-900">
                Add Business Source
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Track custom corporate accounts, travel agencies, or promotional
                channels in calendar bookings &amp; reports.
              </p>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Display Name *
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., UBC Corporate Account"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Source Code (optional)
                </label>
                <input
                  type="text"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="ubc_corporate"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Category
                </label>
                <select
                  value={newCategory}
                  onChange={(e) =>
                    setNewCategory(e.target.value as BookingSourceCategory)
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                >
                  {BOOKING_SOURCE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    Commission %
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="50"
                    step="0.5"
                    value={newCommissionPct}
                    onChange={(e) => setNewCommissionPct(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">
                    Badge Color
                  </label>
                  <input
                    type="color"
                    value={newColor}
                    onChange={(e) => setNewColor(e.target.value)}
                    className="w-full h-[42px] p-1 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer"
                  />
                </div>
              </div>
            </div>

            <Button
              type="submit"
              disabled={creatingSource}
              className="w-full rounded-xl bg-slate-900 hover:bg-amber-600 text-white font-bold py-5"
            >
              {creatingSource ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Plus className="h-4 w-4 mr-2" />
              )}
              Add Booking Source
            </Button>
          </form>

          {/* Existing Sources List */}
          <div className="lg:col-span-8 bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div>
              <h2 className="text-lg font-black text-slate-900">
                Configured Booking Sources
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Adjust commission rates, badge colors, or toggle availability in
                the Front-Desk reservation form.
              </p>
            </div>

            <div className="space-y-3">
              {sources.map((src) => {
                const isBusy = busySourceId === src.id;
                const isDefaultDirect = src.id === DIRECT_WEB_SOURCE_ID;

                return (
                  <div
                    key={src.id}
                    className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col md:flex-row md:items-center gap-3"
                  >
                    <input
                      type="color"
                      value={src.color_hex}
                      onChange={(e) =>
                        setSources((prev) =>
                          prev.map((item) =>
                            item.id === src.id
                              ? { ...item, color_hex: e.target.value }
                              : item
                          )
                        )
                      }
                      className="h-9 w-9 rounded-lg border border-slate-200 cursor-pointer shrink-0"
                    />

                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={src.name}
                        onChange={(e) =>
                          setSources((prev) =>
                            prev.map((item) =>
                              item.id === src.id
                                ? { ...item, name: e.target.value }
                                : item
                            )
                          )
                        }
                        className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-sm font-bold"
                      />
                      <select
                        value={src.category}
                        onChange={(e) =>
                          setSources((prev) =>
                            prev.map((item) =>
                              item.id === src.id
                                ? {
                                    ...item,
                                    category: e.target
                                      .value as BookingSourceCategory,
                                  }
                                : item
                            )
                          )
                        }
                        className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                      >
                        {BOOKING_SOURCE_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          max="50"
                          step="0.5"
                          value={Number((src.commission_rate * 100).toFixed(2))}
                          onChange={(e) =>
                            setSources((prev) =>
                              prev.map((item) =>
                                item.id === src.id
                                  ? {
                                      ...item,
                                      commission_rate:
                                        Math.max(
                                          0,
                                          Math.min(50, Number(e.target.value) || 0)
                                        ) / 100,
                                    }
                                  : item
                              )
                            )
                          }
                          className="w-20 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                        />
                        <span className="text-xs font-bold text-slate-400">
                          % comm.
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={src.is_active}
                          onChange={(e) =>
                            setSources((prev) =>
                              prev.map((item) =>
                                item.id === src.id
                                  ? { ...item, is_active: e.target.checked }
                                  : item
                              )
                            )
                          }
                          className="accent-amber-600"
                        />
                        Active
                      </label>

                      <Button
                        type="button"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => handleUpdateSource(src)}
                        className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white text-xs font-bold"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                      </Button>

                      {!isDefaultDirect && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleDeleteSource(src)}
                          className="rounded-xl border-red-200 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
          {label}
        </span>
        <div className="h-9 w-9 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-center">
          {icon}
        </div>
      </div>
      <p className="text-2xl font-black text-slate-900 tracking-tight">
        {value}
      </p>
      <p className="text-[11px] text-slate-500 font-medium">{sub}</p>
    </div>
  );
}
