/** @format */
import CancelBookingButton from "@/components/CancelBookingButton";
import PayBalanceButton from "@/components/profile/PayBalanceButton";
import { createClient } from "@/utils/supabase/server";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { calculateRefundEligibility } from "@/lib/services/pricing";
import { fallbackConfirmationCode } from "@/lib/services/guestBookingUtils";
import { formatCurrency } from "@/lib/utils";
import type { BookingPaymentRecord } from "@/lib/types/payments";
import {
  User as UserIcon,
  Calendar,
  ShieldCheck,
  ArrowLeft,
  LogOut,
  Star,
  History,
  ChevronRight,
  ExternalLink,
  CreditCard,
  FileText,
  Search,
  Wallet,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signOutAction } from "@/app/(auth)/login/actions";

function getPaymentBadge(status: string) {
  switch (status) {
    case "paid":
      return {
        label: "Paid in Full",
        cls: "bg-emerald-50 text-emerald-800 border border-emerald-200",
      };
    case "deposit_paid":
      return {
        label: "Deposit Paid",
        cls: "bg-secondary-container text-on-secondary-container border border-secondary/30",
      };
    case "refunded":
      return {
        label: "Refunded",
        cls: "bg-surface-container text-on-surface-variant border border-outline-variant",
      };
    case "partially_refunded":
      return {
        label: "Partially Refunded",
        cls: "bg-on-primary-container text-primary border border-primary/20",
      };
    case "disputed":
      return {
        label: "Disputed",
        cls: "bg-error text-on-error border border-error",
      };
    case "failed":
      return {
        label: "Payment Failed",
        cls: "bg-error-container text-on-error-container border border-error/30",
      };
    default:
      return {
        label: "Pending",
        cls: "bg-surface-container-low text-on-surface-variant border border-outline-variant",
      };
  }
}

export default async function ProfilePage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: bookings }, settings] = await Promise.all([
    supabase.from("profiles").select("role").eq("id", user.id).single(),
    supabase
      .from("bookings")
      .select("*, rooms(name, category, image_url), booking_payments(*)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),
    getPublicHotelSettings(),
  ]);

  const isAdmin = profile?.role === "admin";
  const userAvatar =
    user.user_metadata?.avatar_url || user.user_metadata?.picture;
  const fullName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    `${settings.hotel_name} Guest`;

  const upcomingCount = (bookings ?? []).filter((b: Record<string, unknown>) => {
    const status = String(b.status || "");
    const co = String(b.check_out || "");
    return (
      (status === "confirmed" || status === "checked_in") &&
      new Date(co) >= new Date()
    );
  }).length;

  return (
    <main className="min-h-screen bg-surface pb-24 text-on-surface selection:bg-secondary-container">
      {/* Editorial Header Band */}
      <div className="bg-primary border-b border-outline-variant pt-28 pb-16">
        <div className="max-w-7xl mx-auto px-4 md:px-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-inverse-primary hover:text-on-primary transition-colors font-label text-label-sm uppercase group"
          >
            <ArrowLeft
              size={14}
              className="group-hover:-translate-x-0.5 transition-transform"
            />
            Back to {settings.hotel_name}
          </Link>

          <div className="mt-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <p className="font-label text-label-sm uppercase text-secondary-container mb-1.5">
                Guest Account · {settings.contact_address}
              </p>
              <h1 className="font-headline text-display-md-mobile md:text-display-md text-on-primary">
                Your Residence &amp; Stays
              </h1>
            </div>

            <Link
              href="/rooms"
              className="inline-flex items-center justify-center gap-2 self-start md:self-auto rounded-full bg-secondary hover:bg-accent text-on-secondary px-6 py-2.5 font-body text-label-lg transition-colors"
            >
              Reserve a Stay
              <ChevronRight size={16} />
            </Link>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 md:px-8 mt-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Guest Profile Card */}
          <aside className="lg:col-span-4 space-y-5">
            <div className="bg-surface-container-lowest rounded-md p-6 md:p-8 border border-outline-variant flex flex-col items-center text-center">
              <div className="relative mb-5">
                <div className="relative h-28 w-28 rounded-full overflow-hidden border-2 border-outline-variant bg-surface-container-low">
                  {userAvatar ? (
                    <Image
                      src={userAvatar}
                      alt={fullName}
                      fill
                      unoptimized
                      sizes="112px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-surface-container text-primary">
                      <UserIcon size={44} strokeWidth={1.6} />
                    </div>
                  )}
                </div>
                <div
                  className={`absolute bottom-0 right-0 p-2 rounded-full border-2 border-surface-container-lowest ${
                    isAdmin
                      ? "bg-secondary text-on-secondary"
                      : "bg-primary text-on-primary"
                  }`}
                  title={isAdmin ? "Property Administrator" : "Verified Guest"}
                >
                  {isAdmin ? (
                    <Star size={14} fill="currentColor" />
                  ) : (
                    <ShieldCheck size={14} />
                  )}
                </div>
              </div>

              <span className="font-label text-[10px] uppercase text-secondary tracking-widest mb-1">
                {isAdmin ? "Property Administrator" : "Direct Member"}
              </span>
              <h2 className="font-headline text-headline-md text-on-surface">
                {fullName}
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant mt-1 mb-6 break-all">
                {user.email}
              </p>

              <div className="w-full grid grid-cols-2 gap-3 mb-6">
                <div className="p-3.5 bg-surface-container-low rounded-sm border border-outline-variant">
                  <p className="font-label text-[10px] text-on-surface-variant uppercase mb-1">
                    Total Stays
                  </p>
                  <p className="font-headline text-headline-md text-primary tabular-nums">
                    {bookings?.length ?? 0}
                  </p>
                </div>
                <div className="p-3.5 bg-surface-container-low rounded-sm border border-outline-variant">
                  <p className="font-label text-[10px] text-on-surface-variant uppercase mb-1">
                    Upcoming
                  </p>
                  <p className="font-headline text-headline-md text-secondary tabular-nums">
                    {upcomingCount}
                  </p>
                </div>
              </div>

              <div className="w-full space-y-2.5">
                {isAdmin && (
                  <Link
                    href="/admin/dashboard"
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-5 bg-primary hover:bg-primary-container text-on-primary rounded-full font-body text-label-lg transition-colors"
                  >
                    Open Operations PMS
                    <ChevronRight size={15} />
                  </Link>
                )}

                <Link
                  href="/manage-booking"
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-5 bg-surface-container-low hover:border-primary text-on-surface border border-outline-variant rounded-full font-body text-label-lg transition-colors"
                >
                  <Search size={15} className="text-secondary" />
                  Look Up Booking by Code
                </Link>

                <form action={signOutAction} className="w-full pt-1">
                  <button
                    type="submit"
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-5 bg-surface-container-lowest hover:bg-error-container hover:text-on-error-container hover:border-error/40 text-on-surface-variant border border-outline-variant rounded-full font-body text-label-lg transition-colors"
                  >
                    <LogOut size={15} />
                    Sign Out
                  </button>
                </form>
              </div>
            </div>

            {/* Concierge Info Box */}
            <div className="bg-surface-container-lowest rounded-md p-6 border border-outline-variant space-y-2">
              <p className="font-label text-[10px] uppercase text-secondary">
                Front Desk &amp; Concierge
              </p>
              <p className="font-body text-body-sm text-on-surface-variant leading-relaxed">
                Need early check-in, an airport sedan transfer, or a modified
                stay? Contact our desk directly.
              </p>
              <p className="font-label text-label-sm text-primary pt-1">
                {settings.contact_phone} · {settings.contact_email}
              </p>
            </div>
          </aside>

          {/* Bookings History Column */}
          <section className="lg:col-span-8">
            <div className="bg-surface-container-lowest rounded-md p-6 md:p-8 border border-outline-variant min-h-[540px]">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-6 mb-6 border-b border-outline-variant">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-sm bg-secondary-container text-secondary">
                    <History size={18} />
                  </div>
                  <div>
                    <h3 className="font-headline text-headline-md text-on-surface">
                      Reservation History
                    </h3>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Settle balances, print Canadian tax folios, and view
                      Square receipts.
                    </p>
                  </div>
                </div>
                <span className="font-label text-[10px] uppercase px-3 py-1 rounded-full bg-surface-container-low border border-outline-variant text-on-surface-variant">
                  {bookings?.length ?? 0}{" "}
                  {(bookings?.length ?? 0) === 1 ? "Record" : "Records"}
                </span>
              </div>

              <div className="space-y-5">
                {bookings && bookings.length > 0 ? (
                  bookings.map((booking: Record<string, unknown>) => {
                    const id = String(booking.id);
                    const confirmationCode = booking.confirmation_code
                      ? String(booking.confirmation_code)
                      : fallbackConfirmationCode(id);
                    const checkIn = String(booking.check_in);
                    const checkOut = String(booking.check_out);
                    const status = String(booking.status || "confirmed");
                    const paymentStatus = String(
                      booking.payment_status || "paid"
                    );
                    const currency = String(
                      booking.currency || settings.currency || "CAD"
                    );
                    const totalCents =
                      Number(booking.amount_total_cents || 0) ||
                      Math.round(Number(booking.total_price || 0) * 100);
                    const paidCents = Number(booking.amount_paid_cents || 0);
                    const refundedCents = Number(
                      booking.amount_refunded_cents || 0
                    );
                    const remainingCents = Math.max(0, totalCents - paidCents);
                    const isPast = new Date(checkOut) < new Date();
                    const isCancelled =
                      status === "cancelled" ||
                      status === "failed" ||
                      status === "expired";

                    const room = booking.rooms as
                      | { name?: string; category?: string; image_url?: string }
                      | null
                      | undefined;
                    const payments = (booking.booking_payments ??
                      []) as BookingPaymentRecord[];
                    const receipts = payments.filter((p) =>
                      Boolean(p.receipt_url)
                    );

                    const refundPreview = calculateRefundEligibility(
                      {
                        check_in: checkIn,
                        nightly_rate_cents: Number(
                          booking.nightly_rate_cents || 0
                        ),
                        deposit_required_cents: Number(
                          booking.deposit_required_cents || 0
                        ),
                        amount_paid_cents: paidCents,
                        amount_refunded_cents: refundedCents,
                      },
                      settings
                    );

                    const badge = getPaymentBadge(paymentStatus);

                    return (
                      <article
                        key={id}
                        className={`rounded-md border p-5 md:p-6 transition-colors ${
                          isPast || isCancelled
                            ? "bg-surface-container-low/60 border-outline-variant/70"
                            : "bg-surface-bright border-outline-variant hover:border-primary/60"
                        }`}
                      >
                        <div className="flex flex-col md:flex-row gap-6">
                          {/* Suite Thumbnail */}
                          <div className="relative h-36 w-full md:w-44 rounded-sm overflow-hidden border border-outline-variant shrink-0 bg-surface-container">
                            {room?.image_url && (
                              <Image
                                src={room.image_url}
                                alt={room.name || "Suite"}
                                fill
                                sizes="(max-width: 768px) 100vw, 176px"
                                className="object-cover"
                              />
                            )}
                          </div>

                          {/* Stay Metadata */}
                          <div className="flex-1 min-w-0 space-y-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`font-label text-[10px] uppercase px-2.5 py-0.5 rounded-full ${
                                    isCancelled
                                      ? "bg-error-container text-on-error-container"
                                      : isPast
                                        ? "bg-surface-container text-on-surface-variant"
                                        : "bg-primary text-on-primary"
                                  }`}
                                >
                                  {isCancelled
                                    ? status.replace(/_/g, " ")
                                    : isPast
                                      ? "Completed"
                                      : status.replace(/_/g, " ")}
                                </span>
                                <span
                                  className={`font-label text-[10px] uppercase px-2.5 py-0.5 rounded-full ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                              <span className="font-label text-[11px] uppercase text-primary bg-surface-container-low border border-outline-variant px-2 py-0.5 rounded-sm">
                                {confirmationCode}
                              </span>
                            </div>

                            <div>
                              {room?.category && (
                                <p className="font-label text-[10px] uppercase text-secondary">
                                  {room.category}
                                </p>
                              )}
                              <h4 className="font-headline text-headline-md text-on-surface">
                                {room?.name || "Boutique Suite"}
                              </h4>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                              <div className="flex items-center gap-2.5 text-on-surface-variant">
                                <div className="p-2 bg-surface-container-low rounded-sm border border-outline-variant text-secondary">
                                  <Calendar size={14} />
                                </div>
                                <div className="flex flex-col">
                                  <span className="font-label text-[10px] uppercase text-outline">
                                    Stay Dates
                                  </span>
                                  <span className="font-body text-body-sm font-semibold text-on-surface tabular-nums">
                                    {checkIn.slice(0, 10)} →{" "}
                                    {checkOut.slice(0, 10)}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-2.5 text-on-surface-variant">
                                <div className="p-2 bg-surface-container-low rounded-sm border border-outline-variant text-secondary">
                                  <Wallet size={14} />
                                </div>
                                <div className="flex flex-col">
                                  <span className="font-label text-[10px] uppercase text-outline">
                                    Paid / Balance
                                  </span>
                                  <span className="font-body text-body-sm font-semibold text-on-surface tabular-nums">
                                    {formatCurrency(paidCents, currency)} paid
                                    {remainingCents > 0 && !isCancelled
                                      ? ` · ${formatCurrency(remainingCents, currency)} due`
                                      : ""}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Folio & Square Receipt Links */}
                            <div className="flex flex-wrap gap-2 pt-1">
                              <Link
                                href={`/folio/${id}`}
                                className="inline-flex items-center gap-1.5 font-label text-[10px] uppercase text-primary bg-surface-container-low hover:border-primary px-3 py-1.5 rounded-full border border-outline-variant transition-colors"
                              >
                                <FileText size={12} className="text-secondary" />
                                Tax Invoice / Folio
                              </Link>
                              {receipts.map((pay) => (
                                <a
                                  key={pay.id}
                                  href={pay.receipt_url!}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 font-label text-[10px] uppercase text-on-secondary-container bg-secondary-container/60 hover:bg-secondary-container px-3 py-1.5 rounded-full border border-secondary/30 transition-colors"
                                >
                                  <CreditCard size={12} />
                                  {pay.kind} Receipt
                                  {pay.card_last_4
                                    ? ` (••${pay.card_last_4})`
                                    : ""}
                                  <ExternalLink size={11} />
                                </a>
                              ))}
                            </div>
                          </div>

                          {/* Totals & Guest Actions */}
                          <div className="flex flex-col md:items-end justify-between border-t md:border-t-0 md:border-l pt-4 md:pt-0 md:pl-6 border-outline-variant gap-4 shrink-0">
                            <div className="md:text-right">
                              <p className="font-label text-[10px] text-on-surface-variant uppercase mb-0.5">
                                Total ({currency})
                              </p>
                              <p className="font-headline text-headline-md text-primary tabular-nums">
                                {formatCurrency(totalCents, currency)}
                              </p>
                              {refundedCents > 0 && (
                                <p className="font-label text-[10px] uppercase text-emerald-700 mt-1 tabular-nums">
                                  Refunded:{" "}
                                  {formatCurrency(refundedCents, currency)}
                                </p>
                              )}
                            </div>

                            {!isPast && !isCancelled && (
                              <div className="flex flex-col sm:flex-row md:flex-col items-stretch md:items-end gap-2">
                                {remainingCents > 0 &&
                                  status === "confirmed" &&
                                  settings.enable_guest_balance_links && (
                                    <PayBalanceButton
                                      bookingId={id}
                                      remainingBalanceCents={remainingCents}
                                      currency={currency}
                                    />
                                  )}
                                <CancelBookingButton
                                  bookingId={id}
                                  currency={currency}
                                  isFreeWindow={refundPreview.isFreeWindow}
                                  freeCancellationHours={
                                    refundPreview.freeCancellationHours
                                  }
                                  estimatedRefundCents={
                                    refundPreview.refundableCents
                                  }
                                  retainedDepositCents={
                                    refundPreview.retainedDepositCents
                                  }
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })
                ) : (
                  <div className="py-20 flex flex-col items-center justify-center text-center">
                    <div className="h-16 w-16 bg-surface-container-low rounded-full flex items-center justify-center mb-5 border border-outline-variant text-secondary">
                      <Calendar size={26} />
                    </div>
                    <h4 className="font-headline text-headline-md text-on-surface">
                      No Stays Yet
                    </h4>
                    <p className="font-body text-body-md text-on-surface-variant mt-2 mb-8 max-w-sm">
                      Explore our heritage suites along East Pender Street or
                      look up a guest checkout reservation using your
                      confirmation code.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <Link
                        href="/rooms"
                        className="group inline-flex items-center gap-2 bg-primary text-on-primary px-6 py-2.5 rounded-full font-body text-label-lg hover:bg-primary-container transition-colors"
                      >
                        Explore Suites
                        <ChevronRight
                          size={16}
                          className="group-hover:translate-x-0.5 transition-transform"
                        />
                      </Link>
                      <Link
                        href="/manage-booking"
                        className="inline-flex items-center gap-2 border border-outline-variant bg-surface-container-low hover:border-primary text-on-surface px-6 py-2.5 rounded-full font-body text-label-lg transition-colors"
                      >
                        Look Up by Code
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}