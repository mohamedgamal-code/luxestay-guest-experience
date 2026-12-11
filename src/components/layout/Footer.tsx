/** @format */

import Link from "next/link";
import { getPublicHotelSettings } from "@/lib/services/settingsService";

export default async function Footer() {
  const currentYear = new Date().getFullYear();
  const settings = await getPublicHotelSettings();
  const hotelName = settings.hotel_name || "Pender & Silk";

  const metaParts = [settings.contact_address, settings.contact_phone].filter(
    Boolean
  );

  return (
    <footer className="bg-inverse-surface text-inverse-on-surface border-t border-outline/25 py-12">
      <div className="max-w-7xl mx-auto px-4 md:px-8 flex flex-col gap-8">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex flex-col gap-1.5">
            <Link
              href="/"
              className="font-headline text-headline-md text-inverse-on-surface hover:text-inverse-primary transition-colors"
            >
              {hotelName}
            </Link>
            {metaParts.length > 0 && (
              <span className="font-label text-label-md text-inverse-primary uppercase tabular-nums">
                {metaParts.join(" · ")}
              </span>
            )}
          </div>

          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center gap-6"
          >
            <Link
              href="/rooms"
              className="font-body text-body-sm text-inverse-on-surface hover:text-inverse-primary transition-colors duration-150"
            >
              Suites
            </Link>
            <Link
              href="/#amenities"
              className="font-body text-body-sm text-inverse-on-surface hover:text-inverse-primary transition-colors duration-150"
            >
              Amenities
            </Link>
            <Link
              href="/guide"
              className="font-body text-body-sm text-inverse-on-surface hover:text-inverse-primary transition-colors duration-150"
            >
              Chinatown
            </Link>
            <Link
              href="/gift-cards"
              className="font-body text-body-sm text-inverse-on-surface hover:text-inverse-primary transition-colors duration-150"
            >
              Gift Cards
            </Link>
            <Link
              href="/manage-booking"
              className="font-body text-body-sm text-inverse-on-surface hover:text-inverse-primary transition-colors duration-150"
            >
              Manage Booking
            </Link>
            <Link
              href="/contact"
              className="font-body text-body-sm text-inverse-on-surface hover:text-inverse-primary transition-colors duration-150"
            >
              Contact
            </Link>
            <Link
              href="/policies"
              className="font-body text-body-sm text-inverse-on-surface hover:text-inverse-primary transition-colors duration-150"
            >
              Policies
            </Link>
            <Link
              href="/profile"
              className="font-body text-body-sm text-inverse-on-surface hover:text-inverse-primary transition-colors duration-150"
            >
              My Account
            </Link>
          </nav>
        </div>

        <div className="pt-6 border-t border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <p className="font-label text-label-sm text-inverse-on-surface/70 uppercase">
            © {currentYear} {hotelName} · {settings.contact_email}
          </p>
          <p className="font-label text-label-sm text-inverse-on-surface/60 uppercase">
            {settings.hotel_tagline}
          </p>
        </div>
      </div>
    </footer>
  );
}