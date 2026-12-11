"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  CalendarRange,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  ExternalLink,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  RotateCcw,
  Search,
  UserX,
  FileText,
  Send,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { adminRefundBooking } from "@/lib/services/bookingAction";
import { transitionBookingStatus } from "@/lib/services/adminCalendarAction";
import { triggerBookingEmail } from "@/lib/services/adminHousekeepingAction";
import { formatPreCheckinChips } from "@/lib/services/preCheckinUtils";
import { formatCurrency } from "@/lib/utils";
import type {
  BookingPaymentRecord,
  BookingRefundRecord,
} from "@/lib/types/payments";
import type { BookingLifecycleStatus } from "@/lib/types/pms";

export interface AdminBookingItem {
  id: string;
  confirmation_code?: string;
  user_id: string;
  guest_name: string;
  guest_email: string;
  guest_phone?: string;
  estimated_arrival_time?: string;
  special_requests?: string;
  pre_checkin_completed_at?: string | null;
  valet_vehicle_plate?: string;
  pillow_preference?: string;
  welcome_beverage?: string;
  pre_checkin_notes?: string;
  source_name: string;
  source_color: string;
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
  created_at: string;
  payments: BookingPaymentRecord[];
  refunds: BookingRefundRecord[];
}

export default function AdminBookingsClient({
  initialBookings,
}: {
  initialBookings: AdminBookingItem[];
}) {
  const [bookings, setBookings] = useState<AdminBookingItem[]>(initialBookings);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [stayStatusFilter, setStayStatusFilter] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [linkLoadingId, setLinkLoadingId] = useState<string | null>(null);
  const [statusLoadingId, setStatusLoadingId] = useState<string | null>(null);
  const [generatedLinks, setGeneratedLinks] = useState<Record<string, string>>(
    {}
  );

  // Refund modal state
  const [refundTarget, setRefundTarget] = useState<AdminBookingItem | null>(
    null
  );
  const [refundDollars, setRefundDollars] = useState("");
  const [refundReason, setRefundReason] = useState("Admin override refund");
  const [refunding, setRefunding] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== "all" && b.payment_status !== statusFilter) {
        return false;
      }
      if (stayStatusFilter !== "all" && b.status !== stayStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        b.id.toLowerCase().includes(q) ||
        (b.confirmation_code || "").toLowerCase().includes(q) ||
        b.guest_name.toLowerCase().includes(q) ||
        b.guest_email.toLowerCase().includes(q) ||
        b.source_name.toLowerCase().includes(q) ||
        b.room_name.toLowerCase().includes(q)
      );
    });
  }, [bookings, search, statusFilter, stayStatusFilter]);

  const handleQuickTransition = async (
    booking: AdminBookingItem,
    nextStatus: BookingLifecycleStatus
  ) => {
    if (
      nextStatus === "no_show" &&
      !confirm(
        `Mark ${booking.guest_name} as No-Show? This retains the 1-night deposit and releases remaining nights back to inventory.`
      )
    ) {
      return;
    }
    try {
      setStatusLoadingId(booking.id);
      const res = await transitionBookingStatus({
        bookingId: booking.id,
        nextStatus,
      });
      if (!res.success) {
        toast.error(res.error || "Could not update stay status.");
        return;
      }
      setBookings((prev) =>
        prev.map((item) =>
          item.id === booking.id ? { ...item, status: nextStatus } : item
        )
      );
      toast.success(`Updated status to ${nextStatus.replace(/_/g, " ")}.`);
    } finally {
      setStatusLoadingId(null);
    }
  };

  const handleGenerateBalanceLink = async (booking: AdminBookingItem) => {
    try {
      setLinkLoadingId(booking.id);
      const res = await fetch("/api/payments/square/balance-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId: booking.id }),
      });

      const data = await res.json();
      if (!res.ok || !data.url) {
        throw new Error(data.error || "Could not generate balance link.");
      }

      setGeneratedLinks((prev) => ({ ...prev, [booking.id]: data.url }));
      await navigator.clipboard.writeText(data.url).catch(() => {});
      toast.success("Square Balance Payment Link generated & copied!");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to create payment link."
      );
    } finally {
      setLinkLoadingId(null);
    }
  };

  const openRefundModal = (booking: AdminBookingItem) => {
    const maxRefundCents = Math.max(
      0,
      booking.amount_paid_cents - booking.amount_refunded_cents
    );
    setRefundTarget(booking);
    setRefundDollars((maxRefundCents / 100).toFixed(2));
    setRefundReason("Admin override refund");
  };

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    const amountCents = Math.round(Number(refundDollars) * 100);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      toast.warning("Enter a valid positive refund amount.");
      return;
    }

    try {
      setRefunding(true);
      const res = await adminRefundBooking({
        bookingId: refundTarget.id,
        amountCents,
        reason: refundReason,
      });

      if (!res.success) {
        toast.error(res.error || "Square refund failed.");
        return;
      }

      const refundedNow = Number(res.refundedCents || 0);
      setBookings((prev) =>
        prev.map((b) => {
          if (b.id !== refundTarget.id) return b;
          const nextRefunded = b.amount_refunded_cents + refundedNow;
          return {
            ...b,
            amount_refunded_cents: nextRefunded,
            payment_status:
              nextRefunded >= b.amount_paid_cents
                ? "refunded"
                : "partially_refunded",
          };
        })
      );

      toast.success(
        `Refunded ${formatCurrency(refundedNow, refundTarget.currency)} via Square.`
      );
      setRefundTarget(null);
    } finally {
      setRefunding(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">
            Bookings & Square Ledger
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage guest check-ins, no-shows, booking sources, Square Payment
            Links, and full or partial override refunds.
          </p>
        </div>
        <Link href="/admin/calendar">
          <Button
            type="button"
            variant="outline"
            className="rounded-2xl font-bold border-slate-200 bg-white hover:bg-slate-900 hover:text-white"
          >
            <CalendarRange className="h-4 w-4 mr-2" />
            Open Tape Chart
          </Button>
        </Link>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ref, guest name/email, source, or suite..."
            className="w-full pl-11 pr-4 py-3 rounded-2xl border border-slate-200 bg-white text-sm font-medium outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>
        <select
          value={stayStatusFilter}
          onChange={(e) => setStayStatusFilter(e.target.value)}
          className="px-4 py-3 rounded-2xl border border-slate-200 bg-white text-sm font-bold text-slate-700"
        >
          <option value="all">All Stay Statuses</option>
          <option value="confirmed">Confirmed</option>
          <option value="checked_in">Checked In</option>
          <option value="checked_out">Checked Out</option>
          <option value="no_show">No-Show</option>
          <option value="pending_payment">Pending Hold</option>
          <option value="cancelling">Cancelling (Needs Recovery)</option>
          <option value="cancelled">Cancelled</option>
          <option value="expired">Expired</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-4 py-3 rounded-2xl border border-slate-200 bg-white text-sm font-bold text-slate-700"
        >
          <option value="all">All Payment Statuses</option>
          <option value="deposit_paid">Deposit Paid</option>
          <option value="paid">Paid in Full</option>
          <option value="partially_refunded">Partially Refunded</option>
          <option value="refunded">Refunded</option>
          <option value="disputed">Disputed</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-14 text-center text-sm text-slate-400">
            No bookings match your current filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((b) => {
              const remainingCents = Math.max(
                0,
                b.amount_total_cents - b.amount_paid_cents
              );
              const refundableCents = Math.max(
                0,
                b.amount_paid_cents - b.amount_refunded_cents
              );
              const isExpanded = expandedId === b.id;
              const generatedLink = generatedLinks[b.id];
              const isStatusBusy = statusLoadingId === b.id;

              return (
                <div key={b.id} className="p-6 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-black text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg">
                          {b.confirmation_code || b.id.slice(0, 8).toUpperCase()}
                        </span>
                        <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-slate-900 text-white">
                          {b.status.replace(/_/g, " ")}
                        </span>
                        <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
                          {b.payment_status.replace(/_/g, " ")}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: b.source_color }}
                          />
                          {b.source_name}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-slate-900">
                        {b.room_name} — {b.check_in.slice(0, 10)} →{" "}
                        {b.check_out.slice(0, 10)} ({b.nights}n)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Guest:{" "}
                        <span className="font-semibold text-slate-700">
                          {b.guest_name}
                        </span>
                        {b.guest_email && b.guest_email !== b.guest_name
                          ? ` (${b.guest_email})`
                          : ""}
                        {b.guest_phone ? ` · ${b.guest_phone}` : ""}
                        {b.estimated_arrival_time
                          ? ` · ETA: ${b.estimated_arrival_time}`
                          : ""}
                      </p>
                      {b.pre_checkin_completed_at && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          <span className="text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            Pre-Checked In
                          </span>
                          {formatPreCheckinChips({
                            pillowPreference: b.pillow_preference,
                            welcomeBeverage: b.welcome_beverage,
                            valetVehiclePlate: b.valet_vehicle_plate,
                          }).map((chip) => (
                            <span
                              key={chip}
                              className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>
                      )}
                      {b.special_requests && (
                        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 mt-1">
                          <span className="font-bold text-slate-700">
                            Request:
                          </span>{" "}
                          {b.special_requests}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <div className="text-left lg:text-right">
                        <p className="text-xs text-slate-400 font-semibold">
                          Total {formatCurrency(b.amount_total_cents, b.currency)}
                        </p>
                        <p className="text-sm font-black text-emerald-700">
                          Paid {formatCurrency(b.amount_paid_cents, b.currency)}
                        </p>
                        {remainingCents > 0 &&
                          (b.status === "confirmed" ||
                            b.status === "checked_in") && (
                            <p className="text-xs font-bold text-amber-700">
                              Balance{" "}
                              {formatCurrency(remainingCents, b.currency)}
                            </p>
                          )}
                        {b.amount_refunded_cents > 0 && (
                          <p className="text-xs font-bold text-blue-600">
                            Refunded{" "}
                            {formatCurrency(b.amount_refunded_cents, b.currency)}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {b.status === "confirmed" && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              disabled={isStatusBusy}
                              onClick={() =>
                                handleQuickTransition(b, "checked_in")
                              }
                              className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold"
                            >
                              <LogIn className="h-3.5 w-3.5 mr-1" />
                              Check In
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isStatusBusy}
                              onClick={() =>
                                handleQuickTransition(b, "no_show")
                              }
                              className="rounded-xl text-xs font-bold border-rose-200 text-rose-700 hover:bg-rose-50"
                            >
                              <UserX className="h-3.5 w-3.5 mr-1" />
                              No-Show
                            </Button>
                          </>
                        )}

                        {b.status === "checked_in" && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={isStatusBusy}
                            onClick={() =>
                              handleQuickTransition(b, "checked_out")
                            }
                            className="bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold"
                          >
                            <LogOut className="h-3.5 w-3.5 mr-1" />
                            Check Out
                          </Button>
                        )}

                        {b.status === "cancelling" && (
                          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-1.5">
                            <span className="text-[11px] font-bold text-red-700">
                              Stuck mid-cancellation:
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              disabled={isStatusBusy}
                              onClick={() =>
                                handleQuickTransition(b, "cancelled")
                              }
                              className="bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold h-7 px-2.5"
                            >
                              Finalize Cancelled
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isStatusBusy}
                              onClick={() =>
                                handleQuickTransition(b, "confirmed")
                              }
                              className="rounded-lg text-xs font-bold h-7 px-2.5 border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                            >
                              Restore Confirmed
                            </Button>
                          </div>
                        )}

                        {remainingCents > 0 &&
                          (b.status === "confirmed" ||
                            b.status === "checked_in") && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={linkLoadingId === b.id}
                              onClick={() => handleGenerateBalanceLink(b)}
                              className="bg-amber-500 hover:bg-slate-950 text-white rounded-xl text-xs font-bold"
                            >
                              {linkLoadingId === b.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                              ) : (
                                <Link2 className="h-3.5 w-3.5 mr-1.5" />
                              )}
                              Balance Link
                            </Button>
                          )}

                        {refundableCents > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openRefundModal(b)}
                            className="rounded-xl text-xs font-bold border-red-200 text-red-600 hover:bg-red-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                            Refund
                          </Button>
                        )}

                        <Link
                          href={`/folio/${b.id}`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:border-slate-400 px-3 py-1.5 text-xs font-bold text-slate-700 transition-colors"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Folio
                        </Link>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const res = await triggerBookingEmail({
                              bookingId: b.id,
                              template: "booking_confirmed",
                            });
                            if (!res.success) {
                              toast.error(
                                res.error || "Could not dispatch email."
                              );
                            } else {
                              toast.success(
                                res.status === "sent"
                                  ? `Confirmation email sent to ${b.guest_email}.`
                                  : `Confirmation email logged in Outbox for ${b.guest_email}.`
                              );
                            }
                          }}
                          className="rounded-xl text-xs font-bold border-slate-200 text-slate-700 hover:bg-slate-100"
                        >
                          <Send className="h-3.5 w-3.5 mr-1.5" />
                          Resend Email
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setExpandedId(isExpanded ? null : b.id)
                          }
                          className="rounded-xl text-xs font-bold text-slate-500"
                        >
                          Ledger
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4 ml-1" />
                          ) : (
                            <ChevronDown className="h-4 w-4 ml-1" />
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>

                  {generatedLink && (
                    <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-xs font-mono text-amber-900 break-all">
                        {generatedLink}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await navigator.clipboard.writeText(generatedLink);
                          toast.success("Payment Link copied!");
                        }}
                        className="shrink-0 rounded-xl text-xs font-bold"
                      >
                        <Copy className="h-3.5 w-3.5 mr-1" /> Copy
                      </Button>
                    </div>
                  )}

                  {isExpanded && (
                    <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-4">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">
                          Square Payments ({b.payments.length})
                        </p>
                        {b.payments.length === 0 ? (
                          <p className="text-xs text-slate-400">
                            No payments recorded.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {b.payments.map((p) => (
                              <div
                                key={p.id}
                                className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-slate-200 text-xs"
                              >
                                <div className="flex items-center gap-2">
                                  <CreditCard className="h-4 w-4 text-slate-400" />
                                  <span className="font-bold capitalize">
                                    {p.kind}
                                  </span>
                                  <span className="text-slate-500">
                                    ({p.method.replace(/_/g, " ")})
                                  </span>
                                  <span className="font-black">
                                    {formatCurrency(p.amount_cents, p.currency)}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold uppercase">
                                    {p.status}
                                  </span>
                                  {p.square_payment_id && (
                                    <span className="font-mono text-[10px] text-slate-400">
                                      {p.square_payment_id}
                                    </span>
                                  )}
                                </div>
                                {p.receipt_url && (
                                  <a
                                    href={p.receipt_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 font-bold text-amber-700 hover:underline"
                                  >
                                    Receipt <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {b.refunds.length > 0 && (
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">
                            Square Refunds ({b.refunds.length})
                          </p>
                          <div className="space-y-2">
                            {b.refunds.map((r) => (
                              <div
                                key={r.id}
                                className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-blue-100 text-xs"
                              >
                                <div>
                                  <span className="font-black text-blue-700">
                                    {formatCurrency(r.amount_cents, r.currency)}
                                  </span>{" "}
                                  <span className="text-slate-500">
                                    — {r.reason || "Refund"}
                                  </span>
                                  {r.is_admin_override && (
                                    <span className="ml-2 text-[10px] font-black uppercase bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">
                                      Admin Override
                                    </span>
                                  )}
                                </div>
                                <span className="font-mono text-[10px] text-slate-400">
                                  {r.square_refund_id || r.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Refund Override Modal */}
      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-8 shadow-2xl space-y-5">
            <div>
              <h3 className="text-xl font-black text-slate-900">
                Issue Square Refund
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                REF {refundTarget.id.slice(0, 8).toUpperCase()} • Max
                refundable:{" "}
                <strong>
                  {formatCurrency(
                    Math.max(
                      0,
                      refundTarget.amount_paid_cents -
                        refundTarget.amount_refunded_cents
                    ),
                    refundTarget.currency
                  )}
                </strong>
              </p>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Refund Amount ({refundTarget.currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={refundDollars}
                  onChange={(e) => setRefundDollars(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 font-bold text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">
                  Reason
                </label>
                <input
                  type="text"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={refunding}
                onClick={() => setRefundTarget(null)}
                className="flex-1 rounded-xl"
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={refunding}
                onClick={handleConfirmRefund}
                className="flex-1 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold"
              >
                {refunding ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "Confirm Refund"
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
