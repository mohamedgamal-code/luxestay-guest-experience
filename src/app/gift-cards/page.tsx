import type { Metadata } from "next";
import {
  extractActiveSquarePublicConfig,
  getPublicHotelSettings,
} from "@/lib/services/settingsService";
import { isLocalDevMode } from "@/lib/localDevMode";
import GiftCardPurchaseClient from "@/components/vouchers/GiftCardPurchaseClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Digital Gift Cards & Stay Vouchers",
  description:
    "Gift a heritage stay at Pender & Silk in Vancouver's Chinatown. Instant email delivery, flexible CAD denominations, and partial-balance redemption.",
};

export default async function GiftCardsPage() {
  const settings = await getPublicHotelSettings();
  const square = extractActiveSquarePublicConfig(settings);

  return (
    <GiftCardPurchaseClient
      hotelName={settings.hotel_name}
      currency={settings.currency || "CAD"}
      square={square}
      localDevMode={isLocalDevMode()}
    />
  );
}
