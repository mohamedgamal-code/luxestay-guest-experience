import type { Metadata } from "next";
import { createAdminClient } from "@/utils/supabase/admin";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { isUuidString, normalizeRoomRecord } from "@/lib/services/roomUtils";
import { buildSuiteJsonLd, getSiteOrigin } from "@/lib/seo";

async function loadSuiteForMetadata(idOrSlug: string) {
  try {
    const admin = createAdminClient();
    const lookupByUuid = isUuidString(idOrSlug);
    const { data } = lookupByUuid
      ? await admin.from("rooms").select("*").eq("id", idOrSlug).maybeSingle()
      : await admin.from("rooms").select("*").eq("slug", idOrSlug).maybeSingle();
    if (!data || String(data.status ?? "active") === "draft") return null;
    return normalizeRoomRecord(data as Record<string, unknown>, [], []);
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const [room, settings] = await Promise.all([
    loadSuiteForMetadata(id),
    getPublicHotelSettings(),
  ]);

  if (!room) {
    return {
      title: `Suite Details`,
      description: settings.hotel_tagline,
    };
  }

  const origin = getSiteOrigin();
  const currency = settings.currency || "CAD";
  const description =
    room.short_description ||
    room.description.slice(0, 155) ||
    `${room.name} from ${currency} $${room.price_per_night}/night at ${settings.hotel_name}.`;

  return {
    title: `${room.name} — From ${currency} $${room.price_per_night}/night`,
    description,
    alternates: {
      canonical: `${origin}/rooms/${room.slug || room.id}`,
    },
    openGraph: {
      title: `${room.name} | ${settings.hotel_name}`,
      description,
      type: "website",
      url: `${origin}/rooms/${room.slug || room.id}`,
      images: room.image_url ? [{ url: room.image_url, alt: room.name }] : [],
    },
    twitter: {
      card: "summary_large_image",
      title: `${room.name} | ${settings.hotel_name}`,
      description,
      images: room.image_url ? [room.image_url] : [],
    },
  };
}

export default async function SuiteDetailLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [room, settings] = await Promise.all([
    loadSuiteForMetadata(id),
    getPublicHotelSettings(),
  ]);

  const jsonLd = room
    ? buildSuiteJsonLd(room, settings, getSiteOrigin())
    : null;

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      )}
      {children}
    </>
  );
}
