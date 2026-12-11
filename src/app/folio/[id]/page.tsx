import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { verifyGuestBookingToken } from "@/lib/guestToken";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { fallbackConfirmationCode } from "@/lib/services/guestBookingUtils";
import { formatCurrency } from "@/lib/utils";
import FolioPrintToolbar from "@/components/folio/FolioPrintToolbar";
import type {
  BookingPaymentRecord,
  BookingRefundRecord,
  PricingLineItem,
} from "@/lib/types/payments";
import type { SelectedAddonSnapshot } from "@/lib/types/revenue";

export const dynamic = "force-dynamic";

function formatHour(hour: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}:00 ${period}`;
}

export default async function GuestFolioPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { id: bookingId } = await params;
  const { token: guestToken } = await searchParams;

  const admin = createAdminClient();
  const [{ data: booking }, settings] = await Promise.all([
    admin
      .from("bookings")
      .select(
        "*, rooms(name, room_number, category), booking_payments(*), booking_refunds(*)"
      )
      .eq("id", bookingId)
      .maybeSingle(),
    getPublicHotelSettings(),
  ]);

  if (!booking) {
    return (
      <main className="min-h-screen bg-surface pt-32 pb-20 px-4 text-center">
        <div className="max-w-md mx-auto bg-surface-container-lowest rounded-md border border-outline-variant p-8 space-y-4">
          <h1 className="font-headline text-headline-md text-on-surface">
            Folio Not Found
          </h1>
          <p className="font-body text-body-md text-on-surface-variant">
            We could not locate a reservation invoice for that reference.
          </p>
          <Link
            href="/manage-booking"
            className="inline-flex rounded-full bg-primary text-on-primary px-6 py-2.5 font-body text-label-lg"
          >
            Look Up Reservation
          </Link>
        </div>
      </main>
    );
  }

  // Authorize: Admin OR Session Owner OR Valid Signed Guest Token
  let isAuthorized = false;
  let isAdmin = false;

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      if (booking.user_id && String(booking.user_id) === user.id) {
        isAuthorized = true;
      } else {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", user.id)
          .maybeSingle();
        if (profile?.role === "admin") {
          isAuthorized = true;
          isAdmin = true;
        }
      }
    }
  } catch {
    // Unauthenticated guest — fall through to token check
  }

  if (!isAuthorized && guestToken) {
    isAuthorized = verifyGuestBookingToken({
      token: guestToken,
      bookingId: String(booking.id),
      guestEmail: booking.guest_email ? String(booking.guest_email) : null,
    });
  }

  if (!isAuthorized) {
    return (
      <main className="min-h-screen bg-surface pt-32 pb-20 px-4 text-center">
        <div className="max-w-md mx-auto bg-surface-container-lowest rounded-md border border-outline-variant p-8 space-y-4">
          <h1 className="font-headline text-headline-md text-on-surface">
            Access Restricted
          </h1>
          <p className="font-body text-body-md text-on-surface-variant">
            Please verify your confirmation code and email address to view or
            print your itemized tax invoice.
          </p>
          <Link
            href="/manage-booking"
            className="inline-flex rounded-full bg-primary text-on-primary px-6 py-2.5 font-body text-label-lg"
          >
            Verify Reservation
          </Link>
        </div>
      </main>
    );
  }

  const confirmationCode = booking.confirmation_code
    ? String(booking.confirmation_code)
    : fallbackConfirmationCode(String(booking.id));
  const folioNumber = `FOL-${confirmationCode}`;
  const currency = String(booking.currency || settings.currency || "CAD");
  const room = booking.rooms as {
    name?: string;
    room_number?: string;
    category?: string;
  } | null;

  const lineItems: PricingLineItem[] = Array.isArray(booking.pricing_breakdown)
    ? (booking.pricing_breakdown as PricingLineItem[])
    : [];
  const selectedAddons: SelectedAddonSnapshot[] = Array.isArray(
    booking.selected_addons
  )
    ? (booking.selected_addons as SelectedAddonSnapshot[])
    : [];
  const payments: BookingPaymentRecord[] = Array.isArray(
    booking.booking_payments
  )
    ? (booking.booking_payments as BookingPaymentRecord[])
    : [];
  const refunds: BookingRefundRecord[] = Array.isArray(booking.booking_refunds)
    ? (booking.booking_refunds as BookingRefundRecord[])
    : [];

  const totalCents =
    Number(booking.amount_total_cents || 0) ||
    Math.round(Number(booking.total_price || 0) * 100);
  const paidCents = Number(booking.amount_paid_cents || 0);
  const refundedCents = Number(booking.amount_refunded_cents || 0);
  const netPaidCents = Math.max(0, paidCents - refundedCents);
  const balanceDueCents =
    booking.status === "cancelled"
      ? 0
      : Math.max(0, totalCents - paidCents);
  const discountCents = Number(booking.discount_cents || 0);
  const promoCode = booking.promo_code ? String(booking.promo_code) : null;

  const issueDate = new Date().toLocaleDateString("en-CA", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const stampLabel =
    booking.status === "cancelled"
      ? "CANCELLED"
      : balanceDueCents === 0 && paidCents > 0
        ? "PAID IN FULL"
        : paidCents > 0
          ? "DEPOSIT PAID"
          : "PENDING PAYMENT";

  const backHref = isAdmin
    ? "/admin/bookings"
    : booking.guest_email
      ? `/manage-booking?code=${encodeURIComponent(confirmationCode)}&email=${encodeURIComponent(String(booking.guest_email))}`
      : "/manage-booking";

  return (
    <main className="min-h-screen bg-surface pt-28 pb-20 px-4 text-on-surface">
      <FolioPrintToolbar
        backHref={backHref}
        backLabel={isAdmin ? "Back to Admin Bookings" : "Back to Reservation"}
        folioNumber={folioNumber}
      />

      <article
        data-folio-sheet="true"
        className="max-w-4xl mx-auto bg-surface-container-lowest rounded-md border border-outline-variant p-6 sm:p-10 md:p-12 space-y-8"
      >
        {/* Letterhead */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6 border-b border-outline-variant pb-8">
          <div className="space-y-1.5">
            <p className="font-label text-[10px] uppercase tracking-widest text-secondary">
              Official Guest Folio &amp; Tax Invoice
            </p>
            <h1 className="font-headline text-display-md-mobile text-primary">
              {settings.hotel_name}
            </h1>
            <p className="font-body text-body-sm text-on-surface-variant">
              {settings.contact_address}
            </p>
            <p className="font-body text-body-sm text-on-surface-variant">
              {settings.contact_phone} · {settings.contact_email}
            </p>
          </div>

          <div className="sm:text-right space-y-2">
            <span
              className={`inline-block font-label text-[11px] uppercase px-3 py-1 rounded-sm border ${
                stampLabel === "PAID IN FULL"
                  ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                  : stampLabel === "CANCELLED"
                    ? "bg-error-container text-on-error-container border-error/40"
                    : "bg-secondary-container text-on-secondary-container border-secondary/30"
              }`}
            >
              {stampLabel}
            </span>
            <div className="font-label text-label-sm text-on-surface-variant space-y-0.5">
              <p>
                Folio #: <strong className="text-on-surface">{folioNumber}</strong>
              </p>
              <p>
                Confirmation:{" "}
                <strong className="text-primary">{confirmationCode}</strong>
              </p>
              <p>Issued: {issueDate}</p>
            </div>
          </div>
        </div>

        {/* Guest & Stay Details Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 bg-surface-container-low rounded-sm border border-outline-variant p-5">
          <div className="space-y-1.5">
            <p className="font-label text-[10px] uppercase text-secondary">
              Billed Guest
            </p>
            <p className="font-body text-title-md text-on-surface">
              {String(booking.guest_name || "Guest")}
            </p>
            {booking.guest_email && (
              <p className="font-body text-body-sm text-on-surface-variant">
                {String(booking.guest_email)}
              </p>
            )}
            {booking.guest_phone && (
              <p className="font-body text-body-sm text-on-surface-variant">
                {String(booking.guest_phone)}
              </p>
            )}
            <p className="font-label text-[11px] text-on-surface-variant pt-1">
              Occupancy: {Number(booking.guest_count_adults ?? 2)} Adult(s)
              {Number(booking.guest_count_children ?? 0) > 0
                ? `, ${Number(booking.guest_count_children)} Child(ren)`
                : ""}
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="font-label text-[10px] uppercase text-secondary">
              Accommodation Details
            </p>
            <p className="font-body text-title-md text-on-surface">
              {room?.name || "Boutique Suite"}
              {room?.room_number ? ` · Suite ${room.room_number}` : ""}
            </p>
            <p className="font-body text-body-sm text-on-surface-variant tabular-nums">
              Check-In: <strong>{String(booking.check_in).slice(0, 10)}</strong>{" "}
              ({formatHour(settings.checkin_hour)})
            </p>
            <p className="font-body text-body-sm text-on-surface-variant tabular-nums">
              Check-Out:{" "}
              <strong>{String(booking.check_out).slice(0, 10)}</strong> (
              {formatHour(settings.checkout_hour)})
            </p>
            <p className="font-label text-[11px] text-on-surface-variant pt-1">
              Duration: {Number(booking.nights || 1)}{" "}
              {Number(booking.nights || 1) === 1 ? "Night" : "Nights"} ·{" "}
              Currency: {currency}
            </p>
          </div>
        </div>

        {/* Itemized Charges & Tax Table */}
        <div className="space-y-3">
          <h2 className="font-label text-label-sm uppercase text-secondary">
            Itemized Charges &amp; Tax Breakdown ({currency})
          </h2>
          <div className="border border-outline-variant rounded-sm overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low border-b border-outline-variant font-label text-[10px] uppercase text-on-surface-variant">
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">Amount ({currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60 font-body text-body-sm">
                {lineItems.length > 0 ? (
                  lineItems.map((line) => (
                    <tr key={line.id}>
                      <td className="py-3 px-4 text-on-surface">
                        {line.name}
                        {line.rate !== undefined
                          ? ` (${Number((line.rate * 100).toFixed(3))}%)`
                          : ""}
                      </td>
                      <td className="py-3 px-4 font-label text-[10px] uppercase text-on-surface-variant">
                        {line.kind}
                      </td>
                      <td className="py-3 px-4 text-right font-medium tabular-nums text-on-surface">
                        {formatCurrency(line.amountCents, currency)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="py-3 px-4 text-on-surface">
                      {room?.name || "Boutique Suite"} ({Number(booking.nights || 1)}{" "}
                      nights)
                    </td>
                    <td className="py-3 px-4 font-label text-[10px] uppercase text-on-surface-variant">
                      room
                    </td>
                    <td className="py-3 px-4 text-right font-medium tabular-nums">
                      {formatCurrency(totalCents, currency)}
                    </td>
                  </tr>
                )}

                {promoCode && discountCents > 0 && (
                  <tr className="bg-emerald-50/40">
                    <td className="py-3 px-4 text-emerald-800">
                      Promotional Savings ({promoCode}) — already reflected in
                      room subtotal
                    </td>
                    <td className="py-3 px-4 font-label text-[10px] uppercase text-emerald-700">
                      promo
                    </td>
                    <td className="py-3 px-4 text-right font-semibold tabular-nums text-emerald-800">
                      -{formatCurrency(discountCents, currency)}
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="bg-surface-container-low border-t border-outline-variant font-body text-title-md text-primary">
                  <td colSpan={2} className="py-3.5 px-4">
                    Total Stay Charges (Taxes &amp; Levies Included)
                  </td>
                  <td className="py-3.5 px-4 text-right tabular-nums">
                    {formatCurrency(totalCents, currency)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {selectedAddons.length > 0 && (
            <p className="font-body text-body-sm text-on-surface-variant">
              Included Curated Enhancements:{" "}
              {selectedAddons
                .map(
                  (a) =>
                    `${a.name} (${formatCurrency(a.total_cents, currency)})`
                )
                .join(" · ")}
            </p>
          )}
        </div>

        {/* Payments & Refunds Ledger */}
        <div className="space-y-3">
          <h2 className="font-label text-label-sm uppercase text-secondary">
            Payments &amp; Adjustments
          </h2>
          <div className="border border-outline-variant rounded-sm overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low border-b border-outline-variant font-label text-[10px] uppercase text-on-surface-variant">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Method &amp; Reference</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Amount ({currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60 font-body text-body-sm">
                {payments
                  .filter((p) => p.status !== "failed" && p.status !== "canceled")
                  .map((pay) => (
                    <tr key={pay.id}>
                      <td className="py-3 px-4 text-on-surface-variant tabular-nums">
                        {(pay.paid_at || pay.created_at || "").slice(0, 10)}
                      </td>
                      <td className="py-3 px-4 text-on-surface">
                        <span className="capitalize font-medium">{pay.kind}</span>
                        {" — "}
                        {pay.card_brand
                          ? `${pay.card_brand} •••• ${pay.card_last_4}`
                          : pay.method.replace(/_/g, " ")}
                      </td>
                      <td className="py-3 px-4 font-label text-[10px] uppercase text-on-surface-variant">
                        {pay.status.replace(/_/g, " ")}
                      </td>
                      <td className="py-3 px-4 text-right font-medium tabular-nums text-emerald-800">
                        {formatCurrency(pay.amount_cents, pay.currency)}
                      </td>
                    </tr>
                  ))}
                {refunds
                  .filter((r) => r.status === "completed")
                  .map((ref) => (
                    <tr key={ref.id} className="bg-error-container/20">
                      <td className="py-3 px-4 text-on-surface-variant tabular-nums">
                        {(ref.created_at || "").slice(0, 10)}
                      </td>
                      <td className="py-3 px-4 text-on-surface">
                        Square Refund — {ref.reason || "Cancellation Refund"}
                      </td>
                      <td className="py-3 px-4 font-label text-[10px] uppercase text-error">
                        refunded
                      </td>
                      <td className="py-3 px-4 text-right font-medium tabular-nums text-error">
                        -{formatCurrency(ref.amount_cents, ref.currency)}
                      </td>
                    </tr>
                  ))}
                {payments.length === 0 && refunds.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-4 px-4 text-center text-on-surface-variant"
                    >
                      No completed payments recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Balance Footer */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 border-t border-outline-variant pt-6">
          <div className="max-w-md space-y-1 font-body text-body-sm text-on-surface-variant">
            <p className="font-semibold text-on-surface">
              Thank you for staying at {settings.hotel_name}.
            </p>
            <p>
              All quoted rates include applicable British Columbia provincial
              and municipal lodging taxes. Retain this folio for business
              expense and tax reimbursement records.
            </p>
          </div>

          <div className="w-full sm:w-64 space-y-1.5 font-body text-body-sm">
            <div className="flex justify-between text-on-surface-variant">
              <span>Net Collected</span>
              <span className="font-semibold text-emerald-800 tabular-nums">
                {formatCurrency(netPaidCents, currency)}
              </span>
            </div>
            {refundedCents > 0 && (
              <div className="flex justify-between text-on-surface-variant">
                <span>Total Refunded</span>
                <span className="font-semibold text-error tabular-nums">
                  {formatCurrency(refundedCents, currency)}
                </span>
              </div>
            )}
            <div className="flex justify-between pt-2 border-t border-outline-variant font-headline text-title-lg text-primary">
              <span>Balance Due</span>
              <span className="tabular-nums">
                {formatCurrency(balanceDueCents, currency)}
              </span>
            </div>
          </div>
        </div>
      </article>
    </main>
  );
}
