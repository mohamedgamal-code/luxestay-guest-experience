import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck, Clock, Accessibility, Lock, ArrowRight } from "lucide-react";
import { getPublicHotelSettings } from "@/lib/services/settingsService";

export const metadata: Metadata = {
  title: "Hotel Policies, Cancellation & Privacy",
  description:
    "Cancellation window, check-in and house rules, accessibility commitments, and Square payment privacy at Pender & Silk.",
};

function formatHour(hour: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}:00 ${period}`;
}

export default async function PoliciesPage() {
  const settings = await getPublicHotelSettings();
  const activeTaxes = settings.tax_and_fee_items.filter((t) => t.active);

  return (
    <main className="min-h-screen bg-surface pt-28 pb-24 text-on-surface">
      <div className="max-w-4xl mx-auto px-4 md:px-8 space-y-10">
        {/* Header */}
        <header className="space-y-3 border-b border-outline-variant pb-8">
          <p className="font-label text-label-sm uppercase text-secondary">
            House Standards &amp; Legal · {settings.hotel_name}
          </p>
          <h1 className="font-headline text-display-md-mobile md:text-display-md text-on-surface">
            Policies, Cancellation &amp; Privacy
          </h1>
          <p className="font-body text-body-lg text-on-surface-variant max-w-2xl">
            Clear, transparent booking terms with all applicable Canadian taxes
            included upfront—no hidden resort fees at check-in.
          </p>
        </header>

        {/* 1. Cancellation & Rate Plans */}
        <section
          id="cancellation"
          className="bg-surface-container-lowest rounded-md border border-outline-variant p-6 md:p-8 space-y-4 scroll-mt-24"
        >
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-sm bg-secondary-container text-secondary">
              <ShieldCheck size={18} />
            </div>
            <h2 className="font-headline text-headline-md text-on-surface">
              Deposits, Rate Plans &amp; Cancellation Policy
            </h2>
          </div>

          <div className="space-y-3 font-body text-body-md text-on-surface-variant leading-relaxed">
            <p>
              <strong className="text-on-surface">
                Best Flexible Rate &amp; Bed &amp; Breakfast Rate:
              </strong>{" "}
              A 1-night deposit secures multi-night stays (or you may pay in
              full at checkout). You may cancel or reschedule free of charge up
              to{" "}
              <strong className="text-primary">
                {settings.free_cancellation_hours} hours prior to check-in
              </strong>
              —any amount paid is refunded automatically to your original Square
              payment method. Cancellations inside{" "}
              {settings.free_cancellation_hours} hours retain the 1-night
              deposit and automatically refund any pre-paid excess nights.
            </p>
            <p>
              <strong className="text-on-surface">
                Advance Purchase (Non-Refundable):
              </strong>{" "}
              Discounted non-refundable rates require full payment at booking
              and are non-refundable upon cancellation. Date modifications may
              be arranged directly with our concierge subject to availability.
            </p>
            <p>
              <strong className="text-on-surface">
                Tax-Inclusive Pricing ({settings.currency}):
              </strong>{" "}
              Every quoted nightly rate already includes{" "}
              {activeTaxes
                .map(
                  (t) => `${Number((t.rate * 100).toFixed(3))}% ${t.name}`
                )
                .join(", ")}
              . An itemized Canadian Tax Invoice / Folio is available
              immediately after booking and inside your confirmation email.
            </p>
          </div>
        </section>

        {/* 2. Check-In & House Rules */}
        <section
          id="house-rules"
          className="bg-surface-container-lowest rounded-md border border-outline-variant p-6 md:p-8 space-y-4 scroll-mt-24"
        >
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-sm bg-secondary-container text-secondary">
              <Clock size={18} />
            </div>
            <h2 className="font-headline text-headline-md text-on-surface">
              Check-In, Check-Out &amp; House Rules
            </h2>
          </div>

          <ul className="space-y-2.5 font-body text-body-md text-on-surface-variant list-disc pl-5">
            <li>
              <strong className="text-on-surface">Check-In:</strong> From{" "}
              {formatHour(settings.checkin_hour)} ({settings.timezone}). Early
              luggage storage is complimentary at our 24/7 front desk.
            </li>
            <li>
              <strong className="text-on-surface">Check-Out:</strong> By{" "}
              {formatHour(settings.checkout_hour)}. Guaranteed 2:00 PM Late
              Check-Out can be added during checkout or arranged with concierge.
            </li>
            <li>
              <strong className="text-on-surface">Smoke-Free Heritage Building:</strong>{" "}
              All 28 suites, balconies, and indoor common salons are 100%
              smoke- and vape-free. A CA$350 deep-cleaning fee applies for
              violations.
            </li>
            <li>
              <strong className="text-on-surface">Quiet Hours:</strong> To
              preserve the tranquil character of our timber-framed residence,
              quiet hours are observed from 10:00 PM to 7:00 AM.
            </li>
            <li>
              <strong className="text-on-surface">Pets:</strong> Select suites
              designated <em>Pet Friendly</em> welcome well-mannered dogs (up to
              40 lbs). Please note pets in your special requests at checkout.
            </li>
          </ul>
        </section>

        {/* 3. Accessibility */}
        <section
          id="accessibility"
          className="bg-surface-container-lowest rounded-md border border-outline-variant p-6 md:p-8 space-y-4 scroll-mt-24"
        >
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-sm bg-secondary-container text-secondary">
              <Accessibility size={18} />
            </div>
            <h2 className="font-headline text-headline-md text-on-surface">
              Accessibility Commitment
            </h2>
          </div>

          <p className="font-body text-body-md text-on-surface-variant leading-relaxed">
            {settings.hotel_name} is committed to barrier-free hospitality and
            WCAG 2.1 AA digital accessibility. Step-free elevator access serves
            all residential floors, and accessible suites featuring roll-in rain
            showers, grab bars, and visual alert devices can be filtered
            directly in our{" "}
            <Link href="/rooms" className="text-primary underline">
              Suites Catalog
            </Link>
            . Contact our desk at{" "}
            <strong className="text-on-surface">{settings.contact_phone}</strong>{" "}
            for personalized assistance.
          </p>
        </section>

        {/* 4. Privacy & Payment Security */}
        <section
          id="privacy"
          className="bg-surface-container-lowest rounded-md border border-outline-variant p-6 md:p-8 space-y-4 scroll-mt-24"
        >
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-sm bg-secondary-container text-secondary">
              <Lock size={18} />
            </div>
            <h2 className="font-headline text-headline-md text-on-surface">
              Privacy &amp; Square Payment Security
            </h2>
          </div>

          <div className="space-y-3 font-body text-body-md text-on-surface-variant leading-relaxed">
            <p>
              We collect only the guest details required to confirm your stay,
              issue Canadian tax invoices, and honor special requests in
              compliance with British Columbia&apos;s Personal Information
              Protection Act (PIPA) and Canada&apos;s PIPEDA.
            </p>
            <p>
              All card, Apple Pay, and Google Pay transactions are tokenized
              directly by <strong className="text-on-surface">Square</strong>{" "}
              using PCI-DSS Level 1 encryption and 3D Secure verification. Your
              full card number never touches or is stored on {settings.hotel_name}{" "}
              servers.
            </p>
          </div>
        </section>

        {/* Footer CTA */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-surface-container-low rounded-md border border-outline-variant p-6">
          <div>
            <p className="font-headline text-title-lg text-on-surface">
              Questions before you book?
            </p>
            <p className="font-body text-body-sm text-on-surface-variant">
              Our Chinatown concierge desk replies promptly to stay, accessibility,
              and group block inquiries.
            </p>
          </div>
          <Link
            href="/contact"
            className="inline-flex items-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-2.5 font-body text-label-lg transition-colors"
          >
            Contact Concierge
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </main>
  );
}
