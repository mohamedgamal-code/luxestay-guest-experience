import type { MetadataRoute } from "next";
import { createAdminClient } from "@/utils/supabase/admin";
import { getSiteOrigin } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = getSiteOrigin();
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${origin}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${origin}/rooms`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${origin}/guide`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${origin}/contact`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${origin}/policies`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
  ];

  try {
    const admin = createAdminClient();
    const { data: rooms } = await admin
      .from("rooms")
      .select("id, slug, status, updated_at");

    const suiteRoutes: MetadataRoute.Sitemap = (
      (rooms ?? []) as Array<Record<string, unknown>>
    )
      .filter((r) => String(r.status ?? "active") === "active")
      .map((r) => ({
        url: `${origin}/rooms/${String(r.slug || r.id)}`,
        lastModified: r.updated_at ? new Date(String(r.updated_at)) : now,
        changeFrequency: "weekly" as const,
        priority: 0.85,
      }));

    return [...staticRoutes, ...suiteRoutes];
  } catch {
    return staticRoutes;
  }
}
