/**
 * Room mutations (create/delete) live in src/lib/services/adminRoomAction.ts (admin-verified Server Actions).
 * Read helpers call /api/rooms so they work identically in both Supabase and Local Dev Mode.
 */

import type { SuiteRecord } from "@/lib/types/rooms";

export const getAllRooms = async (options?: {
  includeDrafts?: boolean;
}): Promise<SuiteRecord[]> => {
  const qs = options?.includeDrafts ? "?includeDrafts=true" : "";
  const res = await fetch(`/api/rooms${qs}`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch rooms");
  const json = await res.json();
  return (json.rooms ?? []) as SuiteRecord[];
};

export const getRoomById = async (id: string): Promise<SuiteRecord | null> => {
  try {
    const res = await fetch(`/api/rooms?id=${encodeURIComponent(id)}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = await res.json();
    return (json.room ?? null) as SuiteRecord | null;
  } catch (error) {
    console.error("Error fetching room details:", error);
    return null;
  }
};

export const getFeaturedRooms = async (): Promise<SuiteRecord[]> => {
  const res = await fetch("/api/rooms?featured=true", { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch featured rooms");
  const json = await res.json();
  return (json.rooms ?? []) as SuiteRecord[];
};