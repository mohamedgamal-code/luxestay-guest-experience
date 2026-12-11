import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

interface HeroSectionProps {
  hotelName?: string;
  contactAddress?: string;
  checkinHour?: number;
  checkoutHour?: number;
}

function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

export default function HeroSection({
  hotelName = "Pender & Silk",
  contactAddress = "142 East Pender St, Vancouver, BC V6A 1T3",
  checkinHour = 14,
  checkoutHour = 12,
}: HeroSectionProps) {
  return (
    <section className="bg-surface text-on-surface pt-28 md:pt-32 pb-12 md:pb-16">
      <div className="max-w-7xl mx-auto px-4 md:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left Editorial Column */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <div className="flex flex-col gap-4">
              <span className="font-label text-label-md text-secondary uppercase tabular-nums">
                East Pender &amp; Keefer · Est. 1912
              </span>
              <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-on-surface text-balance">
                A quiet merchant hall restored for slow stays.
              </h1>
              <p className="font-body text-body-lg text-on-surface-variant text-pretty max-w-prose">
                {hotelName} is an intimate 28-suite heritage residence in the
                heart of Vancouver&rsquo;s Chinatown—pairing Douglas fir timber,
                hand-laid terrazzo, and serene proximity to classical gardens
                and late-night dining.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/rooms"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-3 font-body text-label-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <span>Reserve a Stay</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/guide"
                className="inline-flex items-center justify-center gap-2 rounded-full border border-outline-variant bg-surface-container-lowest hover:border-primary text-on-surface px-6 py-3 font-body text-label-lg transition-colors duration-150"
              >
                <span>Chinatown Guide</span>
              </Link>
            </div>

            {/* Architectural Metadata Strip */}
            <div className="grid grid-cols-3 gap-4 pt-6 mt-2 border-t border-outline-variant">
              <div className="flex flex-col gap-1">
                <span className="font-headline text-headline-md text-on-surface tabular-nums">
                  {formatHour(checkinHour)}
                </span>
                <span className="font-label text-label-sm text-on-surface-variant uppercase">
                  Check-In
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="font-headline text-headline-md text-on-surface tabular-nums">
                  {formatHour(checkoutHour)}
                </span>
                <span className="font-label text-label-sm text-on-surface-variant uppercase">
                  Check-Out
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="font-headline text-headline-md text-on-surface tabular-nums">
                  28
                </span>
                <span className="font-label text-label-sm text-on-surface-variant uppercase">
                  Heritage Suites
                </span>
              </div>
            </div>
          </div>

          {/* Right Framed Editorial Photograph */}
          <div className="lg:col-span-7">
            <figure className="bg-surface-container-lowest border border-outline-variant rounded-md p-2">
              <div className="relative w-full aspect-[4/3] overflow-hidden rounded-sm bg-surface-container">
                <Image
                  src="/images/HeroSection.avif"
                  alt={`${hotelName} suite interior along East Pender Street`}
                  fill
                  priority
                  className="object-cover"
                  sizes="(max-width: 1024px) 100vw, 58vw"
                />
              </div>
              <figcaption className="px-2 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-3">
                <span className="font-label text-label-md text-on-surface-variant uppercase">
                  {hotelName} · Heritage Suite Interior
                </span>
                <span className="font-label text-label-md text-on-surface-variant uppercase tabular-nums">
                  {contactAddress}
                </span>
              </figcaption>
            </figure>
          </div>
        </div>
      </div>
    </section>
  );
}