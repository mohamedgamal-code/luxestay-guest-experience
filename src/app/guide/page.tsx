"use client";

import { useState } from "react";
import Image from "next/image";

type PlaceCategory = "all" | "tea-dining" | "architecture";

interface NeighborhoodPlace {
  id: string;
  category: Exclude<PlaceCategory, "all">;
  meta: string;
  title: string;
  description: string;
  hours: string;
}

const PLACES: NeighborhoodPlace[] = [
  {
    id: "sun-yat-sen",
    category: "architecture",
    meta: "2 Min Walk · 578 Carrall St",
    title: "Dr. Sun Yat-Sen Garden",
    description:
      "First authentic Ming-style scholar’s garden built outside China, crafted with hand-fired Suzhou tiles and Taihu limestone.",
    hours: "Open Wed – Sun · 09:30 – 16:00",
  },
  {
    id: "treasure-green",
    category: "tea-dining",
    meta: "3 Min Walk · 227 E Georgia St",
    title: "Treasure Green Tea",
    description:
      "Family-run tea house since 1981 offering single-origin Wuyi rock oolongs, aged pu-erh cakes, and private gongfu tastings.",
    hours: "Open Daily · 11:00 – 17:30",
  },
  {
    id: "keefer-bar",
    category: "tea-dining",
    meta: "3 Min Walk · 135 Keefer St",
    title: "The Keefer Bar",
    description:
      "Apothecary-inspired cocktail room tucked behind a heritage storefront, pairing botanical infusions with dim sum bites.",
    hours: "Open Daily · 17:00 – 01:00",
  },
  {
    id: "new-town",
    category: "tea-dining",
    meta: "1 Min Walk · 148 E Pender St",
    title: "New Town Bakery",
    description:
      "Neighbourhood institution two doors east, known for warm steamed char siu bao, coconut buns, and flaky egg tarts.",
    hours: "Open Daily · 06:30 – 19:00",
  },
  {
    id: "rennie-museum",
    category: "architecture",
    meta: "4 Min Walk · 51 E Pender St",
    title: "Rennie Museum (Wing Sang)",
    description:
      "Contemporary art exhibitions housed inside Chinatown’s oldest surviving 1889 brick merchant building and rooftop garden.",
    hours: "By Appointment · Thu – Sun",
  },
  {
    id: "storytelling-centre",
    category: "architecture",
    meta: "2 Min Walk · 168 E Pender St",
    title: "Chinatown Storytelling Centre",
    description:
      "Interactive oral-history archive and photography gallery preserving over a century of East Pender community life.",
    hours: "Open Wed – Sun · 10:00 – 17:00",
  },
];

const TABS: Array<{ id: PlaceCategory; label: string }> = [
  { id: "all", label: "All Places" },
  { id: "tea-dining", label: "Tea & Culinary" },
  { id: "architecture", label: "Gardens & Galleries" },
];

export default function HotelGuidePage() {
  const [filter, setFilter] = useState<PlaceCategory>("all");

  const visiblePlaces =
    filter === "all" ? PLACES : PLACES.filter((p) => p.category === filter);

  return (
    <div className="min-h-screen bg-surface text-on-surface pt-20">
      {/* Neighborhood Editorial Hero */}
      <section className="max-w-7xl mx-auto px-4 md:px-8 py-12 md:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 flex flex-col gap-6">
            <div className="flex flex-col gap-4">
              <span className="font-label text-label-md text-secondary uppercase tabular-nums">
                East Pender &amp; Keefer · Est. 1885
              </span>
              <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-on-surface text-balance">
                Steps from Vancouver&rsquo;s living heritage.
              </h1>
              <p className="font-body text-body-lg text-on-surface-variant text-pretty max-w-prose">
                Set along East Pender&rsquo;s historic merchant corridor, the
                hotel sits within a five-minute walk of classical Suzhou
                gardens, family-run tea vaults, and Chinatown&rsquo;s late-night
                dining rooms.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-6 border-t border-outline-variant">
              <div className="flex flex-col gap-1">
                <span className="font-headline text-headline-md text-on-surface tabular-nums">
                  2 min
                </span>
                <span className="font-label text-label-md text-on-surface-variant uppercase">
                  Sun Yat-Sen Garden
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="font-headline text-headline-md text-on-surface tabular-nums">
                  3 min
                </span>
                <span className="font-label text-label-md text-on-surface-variant uppercase">
                  Keefer Street
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="font-headline text-headline-md text-on-surface tabular-nums">
                  4 min
                </span>
                <span className="font-label text-label-md text-on-surface-variant uppercase">
                  Wing Sang 1889
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <figure className="bg-surface-container-lowest border border-outline-variant rounded-md p-2">
              <div className="relative w-full aspect-[4/3] overflow-hidden rounded-sm bg-surface-container">
                <Image
                  src="/images/guide/sun-yat-sen-garden.jpg"
                  alt="Dr. Sun Yat-Sen Classical Chinese Garden in misty morning light two minutes from Pender and Silk"
                  fill
                  priority
                  className="object-cover"
                  sizes="(max-width: 1024px) 100vw, 58vw"
                />
              </div>
              <figcaption className="px-2 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-4">
                <span className="font-label text-label-md text-on-surface-variant uppercase">
                  Dr. Sun Yat-Sen Classical Garden · Morning Mist
                </span>
                <span className="font-label text-label-md text-on-surface-variant tabular-nums">
                  578 CARRALL ST
                </span>
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* Curated Neighborhood Directory with Category Tabs */}
      <section className="bg-surface-container-low border-y border-outline-variant py-16">
        <div className="max-w-7xl mx-auto px-4 md:px-8 flex flex-col gap-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="flex flex-col gap-2 max-w-xl">
              <h2 className="font-headline text-display-md-mobile md:text-display-md text-on-surface text-balance">
                Neighbourhood Directory
              </h2>
              <p className="font-body text-body-md text-on-surface-variant text-pretty">
                Independent tea merchants, heritage bakeries, and cultural
                landmarks within a gentle walk of our front door.
              </p>
            </div>

            <div
              role="tablist"
              aria-label="Neighborhood categories"
              className="inline-flex flex-wrap items-center gap-2"
            >
              {TABS.map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => setFilter(tab.id)}
                    className={`rounded-full px-6 py-2 font-body text-label-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      active
                        ? "bg-primary text-on-primary"
                        : "bg-surface-container-lowest text-on-surface-variant border border-outline-variant hover:text-on-surface hover:border-primary"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {visiblePlaces.map((place) => (
              <article
                key={place.id}
                className="h-full bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col justify-between gap-4"
              >
                <div className="flex flex-col gap-2">
                  <span className="font-label text-label-md text-secondary uppercase tabular-nums">
                    {place.meta}
                  </span>
                  <h3 className="font-body text-title-lg text-on-surface">
                    {place.title}
                  </h3>
                  <p className="font-body text-body-md text-on-surface-variant text-pretty">
                    {place.description}
                  </p>
                </div>
                <span className="font-label text-label-sm text-on-surface-variant uppercase tabular-nums pt-3 border-t border-outline-variant">
                  {place.hours}
                </span>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 1912 Building Provenance & Architectural Timeline */}
      <section className="max-w-7xl mx-auto px-4 md:px-8 py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 grid grid-cols-2 gap-4">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-1">
              <div className="relative w-full aspect-[4/3] overflow-hidden rounded-sm">
                <Image
                  src="/images/guide/east-pender-balconies.jpg"
                  alt="Historic recessed brick balconies along Keefer and East Pender streets at twilight"
                  fill
                  loading="eager"
                  className="object-cover"
                  sizes="(max-width: 1024px) 50vw, 25vw"
                />
              </div>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-1">
              <div className="relative w-full aspect-[4/3] overflow-hidden rounded-sm">
                <Image
                  src="/images/guide/heritage-tea-vault.jpg"
                  alt="Heritage wooden tea drawers and ceramic canisters on East Pender Street"
                  fill
                  loading="eager"
                  className="object-cover"
                  sizes="(max-width: 1024px) 50vw, 25vw"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <span className="font-label text-label-md text-secondary uppercase">
                Architectural Provenance
              </span>
              <h2 className="font-headline text-display-md-mobile md:text-display-md text-on-surface text-balance">
                From silk merchant hall to quiet sanctuary.
              </h2>
              <p className="font-body text-body-md text-on-surface-variant text-pretty max-w-prose">
                Constructed in 1912 with recessed upper balconies and
                heavy-timber Douglas fir framing, 142 East Pender served for
                decades as a textile importer and herbalist shop before its
                careful architectural restoration.
              </p>
            </div>

            <div className="divide-y divide-outline-variant border-y border-outline-variant">
              <div className="py-4 flex items-baseline justify-between gap-4">
                <span className="font-label text-label-md text-secondary uppercase tabular-nums">
                  1912
                </span>
                <span className="font-body text-title-md text-on-surface text-right">
                  Original Silk &amp; Herbalist Merchant Hall
                </span>
              </div>
              <div className="py-4 flex items-baseline justify-between gap-4">
                <span className="font-label text-label-md text-secondary uppercase tabular-nums">
                  1968
                </span>
                <span className="font-body text-title-md text-on-surface text-right">
                  Hand-Laid Terrazzo Thresholds
                </span>
              </div>
              <div className="py-4 flex items-baseline justify-between gap-4">
                <span className="font-label text-label-md text-secondary uppercase tabular-nums">
                  2025
                </span>
                <span className="font-body text-title-md text-on-surface text-right">
                  Pender &amp; Silk 28-Suite Restoration
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Morning-to-Midnight Walking Itinerary */}
      <section className="bg-surface-container border-t border-outline-variant py-16">
        <div className="max-w-7xl mx-auto px-4 md:px-8 flex flex-col gap-8">
          <div className="flex flex-col gap-2 max-w-xl">
            <h2 className="font-headline text-headline-lg text-on-surface">
              A Day on East Pender
            </h2>
            <p className="font-body text-body-md text-on-surface-variant text-pretty">
              Our concierge&rsquo;s unhurried pacing from morning courtyard mist
              to midnight dim sum.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-2">
              <span className="font-label text-label-md text-secondary uppercase tabular-nums">
                08:30 · Morning
              </span>
              <h3 className="font-body text-title-lg text-on-surface">
                Oolong &amp; Scholar&rsquo;s Garden
              </h3>
              <p className="font-body text-body-md text-on-surface-variant text-pretty">
                Pick up warm steamed buns on East Pender, then walk two minutes
                to Dr. Sun Yat-Sen Garden as the morning mist lifts off the
                pond.
              </p>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-2">
              <span className="font-label text-label-md text-secondary uppercase tabular-nums">
                14:00 · Afternoon
              </span>
              <h3 className="font-body text-title-lg text-on-surface">
                Wing Sang &amp; Tea Tasting
              </h3>
              <p className="font-body text-body-md text-on-surface-variant text-pretty">
                Tour the current exhibition inside the 1889 Wing Sang Building
                before a guided gongfu tasting on East Georgia Street.
              </p>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-6 flex flex-col gap-2">
              <span className="font-label text-label-md text-secondary uppercase tabular-nums">
                22:00 · Late Evening
              </span>
              <h3 className="font-body text-title-lg text-on-surface">
                Keefer Street &amp; Mezzanine
              </h3>
              <p className="font-body text-body-md text-on-surface-variant text-pretty">
                Begin with a botanical pour on Keefer Street and return to
                Pender &amp; Silk&rsquo;s Dim Sum Parlour for hand-folded har
                gow until 01:00.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}