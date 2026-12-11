/** @format */

import type { Metadata } from "next";
import {
  Wix_Madefor_Display,
  Instrument_Sans,
  Red_Hat_Mono,
} from "next/font/google";
import "./globals.css";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import AdminAwareFooter from "@/components/layout/AdminAwareFooter";
import { Toaster } from "@/components/ui/sonner";
import { StayCartProvider } from "@/components/cart/StayCartContext";
import StayCartDrawer from "@/components/cart/StayCartDrawer";
import { getPublicHotelSettings } from "@/lib/services/settingsService";
import { buildHotelJsonLd, getSiteOrigin } from "@/lib/seo";

const wixDisplay = Wix_Madefor_Display({
  variable: "--font-wix-display",
  subsets: ["latin"],
  weight: ["500", "600"],
  display: "swap",
});

const instrumentSans = Instrument_Sans({
  variable: "--font-instrument-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const redHatMono = Red_Hat_Mono({
  variable: "--font-red-hat-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getPublicHotelSettings();
  const origin = getSiteOrigin();
  const titleDefault = `${settings.hotel_name} | Boutique Heritage Hotel — Vancouver`;

  return {
    metadataBase: new URL(origin),
    title: {
      default: titleDefault,
      template: `%s | ${settings.hotel_name}`,
    },
    description: settings.hotel_tagline,
    openGraph: {
      type: "website",
      locale: "en_CA",
      url: origin,
      siteName: settings.hotel_name,
      title: titleDefault,
      description: settings.hotel_tagline,
      images: [
        {
          url: "/images/HeroSection.avif",
          width: 1600,
          height: 1200,
          alt: `${settings.hotel_name} — Vancouver Heritage Residence`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: titleDefault,
      description: settings.hotel_tagline,
      images: ["/images/HeroSection.avif"],
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const settings = await getPublicHotelSettings();
  const hotelJsonLd = buildHotelJsonLd(settings, getSiteOrigin());

  return (
    <html lang="en" className="scroll-smooth">
      <body
        className={`${wixDisplay.variable} ${instrumentSans.variable} ${redHatMono.variable} font-body antialiased bg-surface text-on-surface flex flex-col min-h-screen`}
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(hotelJsonLd) }}
        />
        <StayCartProvider>
          <Navbar />
          <main className="flex-grow">{children}</main>
          <AdminAwareFooter>
            <Footer />
          </AdminAwareFooter>
          <StayCartDrawer />
        </StayCartProvider>
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}