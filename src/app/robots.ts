import type { MetadataRoute } from "next";
import { getSiteOrigin } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const origin = getSiteOrigin();
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/rooms", "/rooms/", "/guide", "/contact", "/policies"],
        disallow: [
          "/admin",
          "/api",
          "/checkout",
          "/folio",
          "/profile",
          "/login",
          "/setup",
        ],
      },
    ],
    sitemap: `${origin}/sitemap.xml`,
  };
}
