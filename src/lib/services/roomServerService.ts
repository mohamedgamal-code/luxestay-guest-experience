import "server-only";

import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/utils/supabase/admin";
import { normalizeRoomRecord } from "@/lib/services/roomUtils";
import type { SuiteRecord } from "@/lib/types/rooms";

export const ROOMS_CATALOG_CACHE_TAG = "rooms-catalog";

async function fetchFeaturedSuitesUncached(limit: number): Promise<SuiteRecord[]> {
  try {
    const admin = createAdminClient();
    const [roomsRes, imagesRes] = await Promise.all([
      admin
        .from("rooms")
        .select("*")
        .eq("is_featured", true)
        .order("created_at", { ascending: false }),
      admin.from("room_images").select("*"),
    ]);

    if (roomsRes.error || !roomsRes.data) return [];

    const imagesByRoom = new Map<string, Array<Record<string, unknown>>>();
    if (!imagesRes.error) {
      for (const img of (imagesRes.data ?? []) as Array<Record<string, unknown>>) {
        const rid = String(img.room_id);
        const arr = imagesByRoom.get(rid) ?? [];
        arr.push(img);
        imagesByRoom.set(rid, arr);
      }
    }

    return (roomsRes.data as Array<Record<string, unknown>>)
      .map((r) => normalizeRoomRecord(r, imagesByRoom.get(String(r.id)) ?? [], []))
      .filter((r) => r.is_featured === true && r.status === "active")
      .sort((a, b) => {
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return b.created_at.localeCompare(a.created_at);
      })
      .slice(0, limit);
  } catch {
    return [];
  }
}

export const getCachedFeaturedSuites = unstable_cache(
  async (limit = 3) => fetchFeaturedSuitesUncached(limit),
  ["featured-suites-catalog"],
  {
    tags: [ROOMS_CATALOG_CACHE_TAG],
    revalidate: 60,
  }
);
