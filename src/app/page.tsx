/** @format */

import { redirect } from "next/navigation";
import { isLocalDevMode } from "@/lib/localDevMode";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { getCachedFeaturedSuites } from "@/lib/services/roomServerService";
import HotelGuide from "@/components/guide/HotelGuide";
import HeroSection from "@/components/hero/HeroSection";
import FeaturedRooms from "@/components/rooms/FeaturedRooms";
import AvailabilitySearchBar from "@/components/rooms/AvailabilitySearchBar";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (
    !isLocalDevMode() &&
    (!process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  ) {
    redirect("/setup");
  }

  const [settings, featuredSuites] = await Promise.all([
    getPublicHotelSettings(),
    getCachedFeaturedSuites(3),
  ]);

  return (
    <div className="bg-surface">
      <HeroSection
        hotelName={settings.hotel_name}
        contactAddress={settings.contact_address}
        checkinHour={settings.checkin_hour}
        checkoutHour={settings.checkout_hour}
      />

      {/* Global Live Availability Search Band */}
      <section
        aria-label="Search suite availability"
        className="max-w-7xl mx-auto px-4 md:px-8 pb-12 md:pb-16"
      >
        <AvailabilitySearchBar redirectToRooms />
      </section>

      <FeaturedRooms rooms={featuredSuites} />
      <HotelGuide />
    </div>
  );
}
