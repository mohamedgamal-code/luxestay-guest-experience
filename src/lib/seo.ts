import type { PublicHotelSettings } from "@/lib/types/payments";
import type { SuiteRecord } from "@/lib/types/rooms";

export function getSiteOrigin(): string {
  const fromEnv = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    return vercelUrl.startsWith("http")
      ? vercelUrl.replace(/\/$/, "")
      : `https://${vercelUrl.replace(/\/$/, "")}`;
  }
  return "https://penderandsilk.ca";
}

function formatHourIso(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00:00`;
}

export function buildHotelJsonLd(
  settings: PublicHotelSettings,
  origin: string
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Hotel",
    name: settings.hotel_name,
    description: settings.hotel_tagline,
    url: origin,
    image: `${origin}/images/HeroSection.avif`,
    telephone: settings.contact_phone,
    email: settings.contact_email,
    priceRange: "$$$",
    currenciesAccepted: settings.currency || "CAD",
    checkinTime: formatHourIso(settings.checkin_hour),
    checkoutTime: formatHourIso(settings.checkout_hour),
    address: {
      "@type": "PostalAddress",
      streetAddress: settings.contact_address,
      addressLocality: "Vancouver",
      addressRegion: "BC",
      addressCountry: "CA",
    },
    amenityFeature: [
      { "@type": "LocationFeatureSpecification", name: "Complimentary Gigabit Wi-Fi", value: true },
      { "@type": "LocationFeatureSpecification", name: "Cedar Sauna & Gym", value: true },
      { "@type": "LocationFeatureSpecification", name: "Dim Sum Parlour & Tea Room", value: true },
      { "@type": "LocationFeatureSpecification", name: "24-Hour Concierge", value: true },
    ],
  };
}

export function buildSuiteJsonLd(
  room: SuiteRecord,
  settings: PublicHotelSettings,
  origin: string
): Record<string, unknown> {
  const suiteUrl = `${origin}/rooms/${room.slug || room.id}`;
  const images =
    room.images && room.images.length > 0
      ? room.images.map((i) => i.url)
      : room.image_url
        ? [room.image_url]
        : [];

  return {
    "@context": "https://schema.org",
    "@type": "HotelRoom",
    name: room.name,
    description: room.short_description || room.description,
    url: suiteUrl,
    image: images,
    occupancy: {
      "@type": "QuantitativeValue",
      maxValue: room.capacity || room.max_adults || 2,
    },
    floorSize:
      room.size_sqft && room.size_sqft > 0
        ? {
            "@type": "QuantitativeValue",
            value: room.size_sqft,
            unitCode: "FTK",
          }
        : undefined,
    offers: {
      "@type": "Offer",
      url: suiteUrl,
      priceCurrency: settings.currency || "CAD",
      price: room.price_per_night,
      availability:
        room.status === "active"
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
    },
  };
}
