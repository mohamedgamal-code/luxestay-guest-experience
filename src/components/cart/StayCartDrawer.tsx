"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  X,
  Trash2,
  ArrowRight,
  Layers,
  Calendar,
  Plus,
} from "lucide-react";
import { MAX_STAY_CART_SUITES, useStayCart } from "./StayCartContext";

export default function StayCartDrawer() {
  const pathname = usePathname();
  const {
    items,
    checkIn,
    checkOut,
    drawerOpen,
    removeSuite,
    clearCart,
    closeDrawer,
  } = useStayCart();

  // Never show the guest Stay Cart drawer inside Admin PMS
  if (pathname?.startsWith("/admin") || !drawerOpen) {
    return null;
  }

  const nightlySubtotal = items.reduce(
    (sum, item) => sum + Number(item.price_per_night || 0),
    0
  );

  const checkoutHref =
    items.length === 1
      ? `/checkout/${items[0].id}${
          checkIn && checkOut
            ? `?checkIn=${encodeURIComponent(checkIn)}&checkOut=${encodeURIComponent(checkOut)}`
            : ""
        }`
      : "/checkout/group";

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-primary/35 backdrop-blur-[2px]"
        onClick={closeDrawer}
        aria-hidden="true"
      />

      {/* Drawer Panel */}
      <aside
        aria-label="Multi-Suite Stay Cart"
        className="relative z-10 flex h-full w-full max-w-md flex-col bg-surface border-l border-outline-variant shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-outline-variant px-6 py-5 bg-surface-container-lowest">
          <div className="flex items-center gap-2.5">
            <Layers className="h-5 w-5 text-secondary" />
            <div>
              <h2 className="font-headline text-title-lg text-on-surface">
                Stay Cart
              </h2>
              <p className="font-label text-[10px] uppercase text-on-surface-variant">
                {items.length} of {MAX_STAY_CART_SUITES} suites selected
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Close stay cart"
            className="rounded-full p-2 text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Shared Dates Banner */}
        <div className="px-6 py-3 bg-surface-container-low border-b border-outline-variant flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-label text-[11px] uppercase text-on-surface-variant">
            <Calendar className="h-3.5 w-3.5 text-secondary" />
            {checkIn && checkOut
              ? `${checkIn} → ${checkOut}`
              : "Choose shared stay dates at checkout"}
          </span>
          {items.length > 0 && (
            <button
              type="button"
              onClick={clearCart}
              className="font-label text-[10px] uppercase text-on-surface-variant hover:text-error transition-colors"
            >
              Clear All
            </button>
          )}
        </div>

        {/* Suite List */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-3">
          {items.length === 0 ? (
            <div className="rounded-md border border-dashed border-outline-variant bg-surface-container-lowest p-8 text-center space-y-3">
              <Layers className="h-8 w-8 text-secondary mx-auto opacity-80" />
              <p className="font-headline text-title-md text-on-surface">
                Your Stay Cart is empty
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Bundle 2 to 4 suites—or adjoining suites—to reserve together in
                a single Square payment.
              </p>
              <Link
                href="/rooms"
                onClick={closeDrawer}
                className="inline-flex items-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2.5 font-body text-label-md transition-colors"
              >
                Browse Suites
              </Link>
            </div>
          ) : (
            <>
              {items.map((suite) => (
                <div
                  key={suite.id}
                  className="flex items-center gap-3.5 rounded-md border border-outline-variant bg-surface-container-lowest p-3"
                >
                  <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-sm bg-surface-container">
                    <Image
                      src={suite.image_url || "/placeholder-room.jpg"}
                      alt={suite.name}
                      fill
                      sizes="80px"
                      className="object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-label text-[10px] uppercase text-secondary truncate">
                      {suite.category || "Heritage Suite"}
                    </p>
                    <p className="font-headline text-title-md text-on-surface truncate">
                      {suite.name}
                    </p>
                    <p className="font-body text-body-sm text-on-surface-variant tabular-nums">
                      CA${suite.price_per_night} / night
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeSuite(suite.id)}
                    aria-label={`Remove ${suite.name}`}
                    className="rounded-full p-2 text-on-surface-variant hover:bg-error-container hover:text-error transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}

              {items.length < MAX_STAY_CART_SUITES && (
                <Link
                  href="/rooms"
                  onClick={closeDrawer}
                  className="flex items-center justify-center gap-2 rounded-md border border-dashed border-outline-variant hover:border-primary bg-surface-container-low/60 py-3 px-4 font-label text-label-sm uppercase text-on-surface-variant hover:text-primary transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Another Suite ({MAX_STAY_CART_SUITES - items.length} left)
                </Link>
              )}
            </>
          )}
        </div>

        {/* Footer CTA */}
        {items.length > 0 && (
          <div className="border-t border-outline-variant bg-surface-container-lowest px-6 py-5 space-y-4">
            <div className="flex items-baseline justify-between">
              <span className="font-label text-label-sm uppercase text-on-surface-variant">
                Combined Base Nightly Rate
              </span>
              <span className="font-headline text-headline-sm text-primary tabular-nums">
                CA${nightlySubtotal.toLocaleString()} / night
              </span>
            </div>

            <Link
              href={checkoutHref}
              onClick={closeDrawer}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary py-3.5 px-6 font-body text-label-lg transition-colors"
            >
              <span>
                {items.length >= 2
                  ? `Group Checkout (${items.length} Suites)`
                  : "Continue to Suite Checkout"}
              </span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}
      </aside>
    </div>
  );
}
