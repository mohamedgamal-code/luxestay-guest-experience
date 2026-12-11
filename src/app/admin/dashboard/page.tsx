import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  CreditCard,
  DollarSign,
  AlertTriangle,
  Settings,
  Wallet,
} from "lucide-react";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  extractActiveSquarePublicConfig,
  getPublicHotelSettings,
} from "@/lib/services/settingsService";
import { formatCurrency } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/admin/dashboard");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  const admin = createAdminClient();
  const [settings, { data: bookings }, { data: recentPayments }] =
    await Promise.all([
      getPublicHotelSettings(),
      admin
        .from("bookings")
        .select(
          "id, status, payment_status, currency, amount_total_cents, amount_paid_cents, amount_refunded_cents, check_in, check_out, created_at, rooms(name)"
        )
        .order("created_at", { ascending: false }),
      admin
        .from("booking_payments")
        .select("id, booking_id, kind, method, status, currency, amount_cents, card_brand, card_last_4, paid_at, created_at")
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

  const square = extractActiveSquarePublicConfig(settings);
  const currency = settings.currency || "CAD";
  const allBookings = bookings ?? [];

  const totalCollectedCents = allBookings.reduce(
    (sum, b) => sum + Number(b.amount_paid_cents || 0),
    0
  );
  const totalRefundedCents = allBookings.reduce(
    (sum, b) => sum + Number(b.amount_refunded_cents || 0),
    0
  );
  const netCollectedCents = Math.max(0, totalCollectedCents - totalRefundedCents);

  const outstandingBalanceCents = allBookings
    .filter((b) => b.status === "confirmed")
    .reduce(
      (sum, b) =>
        sum +
        Math.max(
          0,
          Number(b.amount_total_cents || 0) - Number(b.amount_paid_cents || 0)
        ),
      0
    );

  const confirmedCount = allBookings.filter(
    (b) => b.status === "confirmed"
  ).length;
  const disputedOrRefundedCount = allBookings.filter((b) =>
    ["disputed", "refunded", "partially_refunded"].includes(
      String(b.payment_status)
    )
  ).length;

  return (
    <div className="max-w-6xl mx-auto space-y-8 pb-20">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-slate-900">
            Operations & Revenue Overview
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Real-time Square revenue, deposit balances, and reservation status
            in {currency}.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href={square.isConfigured ? "/admin/settings" : "/admin/setup"}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition ${
              square.isConfigured
                ? square.environment === "production"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                  : "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
                : "bg-red-50 text-red-700 border-red-200 hover:bg-red-100"
            }`}
          >
            <Settings className="h-4 w-4" />
            {square.isConfigured
              ? `Square ${square.environment === "production" ? "Live" : "Sandbox"} Active`
              : "Launch Setup Wizard"}
          </Link>
          <Link
            href="/admin/bookings"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-950 text-white hover:bg-amber-600 transition"
          >
            Manage Bookings <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[10px] font-black uppercase tracking-widest">
              Net Square Collected
            </span>
            <DollarSign className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-black text-slate-950">
            {formatCurrency(netCollectedCents, currency)}
          </p>
          <p className="text-xs text-slate-400">
            Gross {formatCurrency(totalCollectedCents, currency)} • Refunded{" "}
            {formatCurrency(totalRefundedCents, currency)}
          </p>
        </div>

        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[10px] font-black uppercase tracking-widest">
              Outstanding Balances
            </span>
            <Wallet className="h-4 w-4 text-amber-600" />
          </div>
          <p className="text-2xl font-black text-slate-950">
            {formatCurrency(outstandingBalanceCents, currency)}
          </p>
          <p className="text-xs text-slate-400">
            Due at property or via Square Balance Links
          </p>
        </div>

        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[10px] font-black uppercase tracking-widest">
              Confirmed Stays
            </span>
            <CalendarCheck className="h-4 w-4 text-blue-600" />
          </div>
          <p className="text-2xl font-black text-slate-950">{confirmedCount}</p>
          <p className="text-xs text-slate-400">
            Out of {allBookings.length} total reservations
          </p>
        </div>

        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[10px] font-black uppercase tracking-widest">
              Refunds & Disputes
            </span>
            <AlertTriangle className="h-4 w-4 text-red-500" />
          </div>
          <p className="text-2xl font-black text-slate-950">
            {disputedOrRefundedCount}
          </p>
          <p className="text-xs text-slate-400">
            Click Manage Bookings for refund controls
          </p>
        </div>
      </div>

      {/* Recent Square Payments Feed */}
      <section className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-amber-600" />
            <h2 className="text-base font-bold text-slate-900">
              Recent Square Payment Activity
            </h2>
          </div>
          <Link
            href="/admin/bookings"
            className="text-xs font-bold text-amber-700 hover:underline"
          >
            View All Bookings →
          </Link>
        </div>

        {recentPayments && recentPayments.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-sm">
              <thead className="bg-slate-50/60">
                <tr>
                  <th className="px-6 py-3.5 text-left text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Booking Ref
                  </th>
                  <th className="px-6 py-3.5 text-left text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Type & Method
                  </th>
                  <th className="px-6 py-3.5 text-left text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Status
                  </th>
                  <th className="px-6 py-3.5 text-right text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {recentPayments.map((pay) => (
                  <tr key={pay.id} className="hover:bg-slate-50/50">
                    <td className="px-6 py-4 font-mono text-xs font-bold text-slate-700">
                      {String(pay.booking_id).slice(0, 8).toUpperCase()}
                    </td>
                    <td className="px-6 py-4">
                      <span className="font-semibold capitalize text-slate-900">
                        {pay.kind}
                      </span>
                      <span className="text-xs text-slate-400 ml-2">
                        {pay.card_brand
                          ? `${pay.card_brand} •••• ${pay.card_last_4}`
                          : String(pay.method).replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
                        {pay.status === "completed" && (
                          <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        )}
                        {String(pay.status).replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right font-black text-slate-900">
                      {formatCurrency(
                        Number(pay.amount_cents || 0),
                        String(pay.currency || currency)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-12 text-center text-sm text-slate-400">
            No Square payments recorded yet. Configure your Sandbox keys in{" "}
            <Link
              href="/admin/settings"
              className="text-amber-700 font-bold underline"
            >
              Settings
            </Link>{" "}
            to run your first test booking.
          </div>
        )}
      </section>
    </div>
  );
}