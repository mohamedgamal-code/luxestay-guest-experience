import { notFound, redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { normalizeRoomRecord } from "@/lib/services/roomUtils";
import AdminRoomEditorClient from "@/components/admin/AdminRoomEditorClient";
import type { ConnectedRoomSummary } from "@/lib/types/rooms";

export const dynamic = "force-dynamic";

export default async function AdminRoomEditPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect(`/login?next=/admin/rooms/${id}/edit`);

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") redirect("/");

  const admin = createAdminClient();
  const [roomRes, imagesRes, connectionsRes, allRoomsRes] = await Promise.all([
    admin.from("rooms").select("*").eq("id", id).maybeSingle(),
    admin.from("room_images").select("*").eq("room_id", id),
    admin
      .from("room_connections")
      .select("room_id, connected_room_id, connection_note")
      .eq("room_id", id),
    admin
      .from("rooms")
      .select("id, name, category, price_per_night, status")
      .order("created_at", { ascending: false }),
  ]);

  if (roomRes.error || !roomRes.data) {
    notFound();
  }

  const allRooms = (
    (allRoomsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    category: String(r.category ?? "Luxury"),
    price_per_night: Number(r.price_per_night ?? 0),
    status: String(r.status ?? "active"),
  }));

  const roomMap = new Map(allRooms.map((r) => [r.id, r]));

  const connectedRooms: ConnectedRoomSummary[] = (
    connectionsRes.error ? [] : (connectionsRes.data ?? [])
  )
    .map((c): ConnectedRoomSummary | null => {
      const target = roomMap.get(String(c.connected_room_id));
      if (!target) return null;
      return {
        id: target.id,
        name: target.name,
        category: target.category,
        price_per_night: target.price_per_night,
        connection_note: String(
          c.connection_note ?? "Connecting interior door"
        ),
      };
    })
    .filter((x): x is ConnectedRoomSummary => x !== null);

  const suite = normalizeRoomRecord(
    roomRes.data as Record<string, unknown>,
    imagesRes.error
      ? []
      : ((imagesRes.data ?? []) as Array<Record<string, unknown>>),
    connectedRooms
  );

  return (
    <AdminRoomEditorClient
      initialSuite={suite}
      otherSuites={allRooms.filter((r) => r.id !== suite.id)}
    />
  );
}
