import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  isUuidString,
  normalizeRoomRecord,
} from "@/lib/services/roomUtils";
import type { ConnectedRoomSummary } from "@/lib/types/rooms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function isAdminSession(): Promise<boolean> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return false;
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    return profile?.role === "admin";
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const idOrSlug = (searchParams.get("id") || searchParams.get("slug") || "").trim();
    const featured = searchParams.get("featured");
    const wantDrafts = searchParams.get("includeDrafts") === "true";

    const admin = createAdminClient();
    const allowDrafts = wantDrafts ? await isAdminSession() : false;

    if (idOrSlug) {
      const lookupByUuid = isUuidString(idOrSlug);
      const { data, error } = lookupByUuid
        ? await admin.from("rooms").select("*").eq("id", idOrSlug).maybeSingle()
        : await admin.from("rooms").select("*").eq("slug", idOrSlug).maybeSingle();

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      if (!data) {
        return NextResponse.json({ error: "Room not found" }, { status: 404 });
      }

      if (String(data.status ?? "active") === "draft" && !allowDrafts) {
        const isAdmin = await isAdminSession();
        if (!isAdmin) {
          return NextResponse.json({ error: "Room not found" }, { status: 404 });
        }
      }

      const roomId = String(data.id);
      const [imagesRes, connectionsRes] = await Promise.all([
        admin.from("room_images").select("*").eq("room_id", roomId),
        admin
          .from("room_connections")
          .select("room_id, connected_room_id, connection_note")
          .eq("room_id", roomId),
      ]);

      const rawConnections = connectionsRes.error ? [] : (connectionsRes.data ?? []);
      const connectedIds = rawConnections
        .map((c) => String(c.connected_room_id))
        .filter(Boolean);

      const roomMap = new Map<string, Record<string, unknown>>();
      if (connectedIds.length > 0) {
        const { data: targetRooms } = await admin
          .from("rooms")
          .select("id, name, slug, category, price_per_night, status")
          .in("id", connectedIds);
        for (const r of targetRooms ?? []) {
          roomMap.set(String(r.id), r as Record<string, unknown>);
        }
      }

      const connectedRooms: ConnectedRoomSummary[] = rawConnections
        .map((c) => {
          const target = roomMap.get(String(c.connected_room_id));
          if (!target) return null;
          if (!allowDrafts && String(target.status ?? "active") === "draft") {
            return null;
          }
          return {
            id: String(target.id),
            name: String(target.name),
            slug: target.slug ? String(target.slug) : undefined,
            category: String(target.category ?? ""),
            price_per_night: Number(target.price_per_night ?? 0),
            connection_note: String(
              c.connection_note ?? "Connecting interior door"
            ),
          } as ConnectedRoomSummary;
        })
        .filter((x): x is ConnectedRoomSummary => x !== null);

      const normalized = normalizeRoomRecord(
        data as Record<string, unknown>,
        imagesRes.error
          ? []
          : ((imagesRes.data ?? []) as Array<Record<string, unknown>>),
        connectedRooms
      );

      const headers: HeadersInit = allowDrafts
        ? { "Cache-Control": "private, no-store" }
        : { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120" };

      return NextResponse.json({ room: normalized }, { headers });
    }

    let query = admin.from("rooms").select("*");
    if (featured === "true") {
      query = query.eq("is_featured", true);
    }

    const [roomsRes, imagesRes, connectionsRes] = await Promise.all([
      query.order("created_at", { ascending: false }),
      admin.from("room_images").select("*"),
      admin
        .from("room_connections")
        .select("room_id, connected_room_id, connection_note"),
    ]);

    if (roomsRes.error) {
      return NextResponse.json(
        { error: roomsRes.error.message },
        { status: 500 }
      );
    }

    const rawRooms = ((roomsRes.data ?? []) as Array<Record<string, unknown>>).filter(
      (r) => allowDrafts || String(r.status ?? "active") !== "draft"
    );

    const roomMap = new Map<string, Record<string, unknown>>();
    for (const r of rawRooms) {
      roomMap.set(String(r.id), r);
    }

    const imagesByRoom = new Map<string, Array<Record<string, unknown>>>();
    if (!imagesRes.error) {
      for (const img of (imagesRes.data ?? []) as Array<Record<string, unknown>>) {
        const rid = String(img.room_id);
        const arr = imagesByRoom.get(rid) ?? [];
        arr.push(img);
        imagesByRoom.set(rid, arr);
      }
    }

    const connectionsByRoom = new Map<string, ConnectedRoomSummary[]>();
    if (!connectionsRes.error) {
      for (const c of connectionsRes.data ?? []) {
        const fromId = String(c.room_id);
        const target = roomMap.get(String(c.connected_room_id));
        if (!target) continue;
        const arr = connectionsByRoom.get(fromId) ?? [];
        arr.push({
          id: String(target.id),
          name: String(target.name),
          slug: target.slug ? String(target.slug) : undefined,
          connection_note: String(
            c.connection_note ?? "Connecting interior door"
          ),
        });
        connectionsByRoom.set(fromId, arr);
      }
    }

    const hydrated = rawRooms
      .map((r) =>
        normalizeRoomRecord(
          r,
          imagesByRoom.get(String(r.id)) ?? [],
          connectionsByRoom.get(String(r.id)) ?? []
        )
      )
      .sort((a, b) => {
        if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
        return b.created_at.localeCompare(a.created_at);
      });

    const headers: HeadersInit = allowDrafts
      ? { "Cache-Control": "private, no-store" }
      : { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120" };

    return NextResponse.json({ rooms: hydrated }, { headers });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to load suites.",
      },
      { status: 500 }
    );
  }
}
