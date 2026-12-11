import type { Metadata } from "next";
import Link from "next/link";
import { MapPin, Phone, Mail, Clock, Train } from "lucide-react";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import ContactInquiryForm from "@/components/contact/ContactInquiryForm";

export const metadata: Metadata = {
  title: "Contact, Directions & Group Inquiries",
  description:
    "Reach the Pender & Silk front desk at 142 East Pender Street, Vancouver, arrange YVR transfers, or inquire about group blocks and private events.",
};

export default async function ContactPage() {
  const settings = await getPublicHotelSettings();

  return (
    <main className="min-h-screen bg-surface pt-28 pb-24 text-on-surface">
      <div className="max-w-7xl mx-auto px-4 md:px-8 space-y-10">
        <header className="max-w-2xl space-y-3">
          <p className="font-label text-label-sm uppercase text-secondary">
            East Pender &amp; Keefer · 24/7 Front Desk
          </p>
          <h1 className="font-headline text-display-md-mobile md:text-display-lg text-on-surface">
            Contact &amp; Group Inquiries
          </h1>
          <p className="font-body text-body-lg text-on-surface-variant">
            Whether you are arranging an airport transfer, reserving adjoining
            suites for family, or planning a private salon gathering, our team
            at {settings.hotel_name} is here to help.
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Contact Details & Transit */}
          <aside className="lg:col-span-5 space-y-5">
            <div className="bg-surface-container-lowest rounded-md border border-outline-variant p-6 md:p-8 space-y-5">
              <h2 className="font-headline text-headline-md text-on-surface">
                Residence Details
              </h2>

              <div className="space-y-4 font-body text-body-md">
                <div className="flex items-start gap-3">
                  <MapPin className="h-5 w-5 text-secondary shrink-0 mt-0.5" />
                  <div>
                    <p className="font-label text-[10px] uppercase text-on-surface-variant">
                      Address
                    </p>
                    <p className="text-on-surface font-medium">
                      {settings.contact_address}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Phone className="h-5 w-5 text-secondary shrink-0 mt-0.5" />
                  <div>
                    <p className="font-label text-[10px] uppercase text-on-surface-variant">
                      Front Desk &amp; Reservations
                    </p>
                    <p className="text-on-surface font-medium tabular-nums">
                      {settings.contact_phone}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Mail className="h-5 w-5 text-secondary shrink-0 mt-0.5" />
                  <div>
                    <p className="font-label text-[10px] uppercase text-on-surface-variant">
                      Concierge Email
                    </p>
                    <p className="text-on-surface font-medium">
                      {settings.contact_email}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Clock className="h-5 w-5 text-secondary shrink-0 mt-0.5" />
                  <div>
                    <p className="font-label text-[10px] uppercase text-on-surface-variant">
                      Check-In &amp; Check-Out
                    </p>
                    <p className="text-on-surface font-medium tabular-nums">
                      Check-in {String(settings.checkin_hour).padStart(2, "0")}:00
                      · Check-out{" "}
                      {String(settings.checkout_hour).padStart(2, "0")}:00 (
                      {settings.timezone})
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-surface-container-lowest rounded-md border border-outline-variant p-6 space-y-3">
              <div className="flex items-center gap-2 text-secondary">
                <Train className="h-4 w-4" />
                <span className="font-label text-[10px] uppercase">
                  Arriving from YVR &amp; Downtown
                </span>
              </div>
              <p className="font-body text-body-sm text-on-surface-variant leading-relaxed">
                Take the Canada Line SkyTrain from YVR Airport to Waterfront
                Station (26 min) or Stadium–Chinatown Station (6-minute walk).
                Private electric sedan transfers and overnight EV valet parking
                can be added directly during checkout.
              </p>
              <Link
                href="/policies"
                className="inline-block font-label text-label-sm uppercase text-primary hover:text-secondary pt-1"
              >
                View Cancellation &amp; House Policies →
              </Link>
            </div>
          </aside>

          {/* Inquiry Form */}
          <div className="lg:col-span-7">
            <ContactInquiryForm />
          </div>
        </div>
      </div>
    </main>
  );
}
