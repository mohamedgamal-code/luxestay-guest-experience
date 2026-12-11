"use server";

import crypto from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { slugifyRoomName, sortRoomImages } from "@/lib/services/roomUtils";
import { ROOMS_CATALOG_CACHE_TAG } from "@/lib/services/roomServerService";
import {
  ROOM_IMAGE_CATEGORIES,
  UpdateRoomDetailsSchema,
  UpdateRoomImageMetaSchema,
  type RoomImageCategory,
  type RoomImageRecord,
} from "@/lib/types/rooms";

const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_UPLOAD_BATCH = 10;

const CreateRoomSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(5).max(3000),
  price_per_night: z.coerce.number().positive().max(100000),
  category: z.string().trim().min(2).max(60),
  capacity: z.coerce.number().int().min(1).max(20).default(2),
  is_featured: z.boolean().default(false),
});

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new Error("Authentication required.");

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") {
    throw new Error("Administrator privileges required.");
  }

  return user;
}

function revalidateRoomViews(roomId?: string, slug?: string) {
  revalidateTag(ROOMS_CATALOG_CACHE_TAG, "max");
  revalidatePath("/");
  revalidatePath("/rooms");
  revalidatePath("/admin/rooms");
  revalidatePath("/admin/calendar");
  revalidatePath("/admin/reports");
  revalidatePath("/admin/channels");
  if (roomId) {
    revalidatePath(`/rooms/${roomId}`);
    revalidatePath(`/checkout/${roomId}`);
    revalidatePath(`/admin/rooms/${roomId}/edit`);
  }
  if (slug) {
    revalidatePath(`/rooms/${slug}`);
  }
}

async function resolveUniqueSlug(
  desiredSlug: string,
  excludeRoomId?: string
): Promise<string> {
  const admin = createAdminClient();
  const base = slugifyRoomName(desiredSlug);
  const { data } = await admin.from("rooms").select("id, slug");
  const taken = new Set(
    (data ?? [])
      .filter((r) => !excludeRoomId || String(r.id) !== excludeRoomId)
      .map((r) => String(r.slug ?? ""))
  );
  if (!taken.has(base)) return base;
  for (let i = 2; i <= 99; i++) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${crypto.randomUUID().slice(0, 6)}`;
}

export async function createAdminRoom(formData: FormData) {
  try {
    await requireAdmin();

    const parsed = CreateRoomSchema.safeParse({
      name: formData.get("name"),
      description: formData.get("description"),
      price_per_night: formData.get("price_per_night"),
      category: formData.get("category"),
      capacity: formData.get("capacity") ?? 2,
      is_featured: formData.get("is_featured") === "true",
    });

    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid suite details.",
      };
    }

    const imageEntry = formData.get("image");
    if (!(imageEntry instanceof File) || imageEntry.size === 0) {
      return { success: false, error: "Please upload a suite image." };
    }

    if (imageEntry.size > MAX_IMAGE_BYTES) {
      return {
        success: false,
        error: "Image exceeds maximum allowed size of 5 MB.",
      };
    }

    const safeExt = ALLOWED_IMAGE_TYPES[imageEntry.type];
    if (!safeExt) {
      return {
        success: false,
        error: "Unsupported image format. Please upload JPG, PNG, WebP, or AVIF.",
      };
    }

    const admin = createAdminClient();
    const filePath = `room-photos/${crypto.randomUUID()}.${safeExt}`;
    const arrayBuffer = await imageEntry.arrayBuffer();

    const { error: uploadError } = await admin.storage
      .from("room-images")
      .upload(filePath, arrayBuffer, {
        contentType: imageEntry.type,
        upsert: false,
      });

    if (uploadError) {
      return { success: false, error: uploadError.message };
    }

    const {
      data: { publicUrl },
    } = admin.storage.from("room-images").getPublicUrl(filePath);

    const slug = await resolveUniqueSlug(parsed.data.name);

    const { data: created, error: insertError } = await admin
      .from("rooms")
      .insert([
        {
          ...parsed.data,
          slug,
          status: "active",
          max_adults: parsed.data.capacity,
          max_children: 0,
          size_sqft: 480,
          bathrooms: 1.0,
          bed_configuration: [{ type: "king", count: 1 }],
          amenities: ["gigabit_wifi", "climate_control", "espresso_bar"],
          highlights: [],
          min_nights: 1,
          max_nights: 60,
          image_url: publicUrl,
        },
      ])
      .select("id, slug")
      .single();

    if (insertError || !created) {
      return {
        success: false,
        error: insertError?.message || "Failed to create suite.",
      };
    }

    // Seed the cover photo inside room_images as well
    await admin.from("room_images").insert({
      room_id: created.id,
      url: publicUrl,
      storage_path: filePath,
      alt_text: parsed.data.name,
      caption: "",
      category: "bedroom",
      is_cover: true,
      sort_order: 0,
    });

    revalidateRoomViews(String(created.id), String(created.slug));
    return { success: true, roomId: String(created.id) };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to create suite.",
    };
  }
}

/**
 * Updates all structured hospitality specifications for a suite from /admin/rooms/[id]/edit.
 */
export async function updateAdminRoomDetails(input: unknown) {
  try {
    await requireAdmin();
    const parsed = UpdateRoomDetailsSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid suite details.",
      };
    }

    const { id, slug: rawSlug, ...fields } = parsed.data;
    const slug = await resolveUniqueSlug(rawSlug || fields.name, id);
    const capacity = fields.max_adults + fields.max_children;

    const admin = createAdminClient();
    const { data: updated, error } = await admin
      .from("rooms")
      .update({
        ...fields,
        slug,
        capacity,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();

    if (error || !updated) {
      if (error?.code === "23505") {
        return {
          success: false,
          error: "Another suite already uses that URL slug.",
        };
      }
      return {
        success: false,
        error: error?.message || "Failed to update suite details.",
      };
    }

    revalidateRoomViews(id, slug);
    return { success: true, room: updated, slug };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to update suite details.",
    };
  }
}

/**
 * Multi-file gallery photo upload for a suite (up to 10 images per batch, 5 MB each).
 */
export async function uploadAdminRoomImages(formData: FormData) {
  try {
    await requireAdmin();

    const roomId = String(formData.get("roomId") ?? "").trim();
    if (!roomId) {
      return { success: false, error: "Suite ID is required." };
    }

    const rawCategory = String(formData.get("category") ?? "bedroom");
    const validCats = new Set<string>(ROOM_IMAGE_CATEGORIES);
    const category: RoomImageCategory = validCats.has(rawCategory)
      ? (rawCategory as RoomImageCategory)
      : "bedroom";

    const rawEntries = formData.getAll("images");
    const files = rawEntries.filter(
      (entry): entry is File => entry instanceof File && entry.size > 0
    );

    if (files.length === 0) {
      return { success: false, error: "Select at least one image to upload." };
    }
    if (files.length > MAX_UPLOAD_BATCH) {
      return {
        success: false,
        error: `Upload up to ${MAX_UPLOAD_BATCH} photos per batch.`,
      };
    }

    for (const file of files) {
      if (file.size > MAX_IMAGE_BYTES) {
        return {
          success: false,
          error: `"${file.name}" exceeds the 5 MB file size limit.`,
        };
      }
      if (!ALLOWED_IMAGE_TYPES[file.type]) {
        return {
          success: false,
          error: `"${file.name}" has an unsupported format. Use JPG, PNG, WebP, or AVIF.`,
        };
      }
    }

    const admin = createAdminClient();
    const [{ data: room }, { data: existingImages }] = await Promise.all([
      admin.from("rooms").select("id, name, slug").eq("id", roomId).single(),
      admin.from("room_images").select("id, is_cover, sort_order").eq("room_id", roomId),
    ]);

    if (!room) {
      return { success: false, error: "Suite not found." };
    }

    const existingList = existingImages ?? [];
    const hasCover = existingList.some((img) => Boolean(img.is_cover));
    let nextSortOrder =
      existingList.reduce(
        (max, img) => Math.max(max, Number(img.sort_order ?? 0)),
        -1
      ) + 1;

    const insertedImages: RoomImageRecord[] = [];
    let newCoverUrl: string | null = null;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const safeExt = ALLOWED_IMAGE_TYPES[file.type];
      const filePath = `room-photos/${crypto.randomUUID()}.${safeExt}`;
      const arrayBuffer = await file.arrayBuffer();

      const { error: uploadError } = await admin.storage
        .from("room-images")
        .upload(filePath, arrayBuffer, {
          contentType: file.type,
          upsert: false,
        });

      if (uploadError) {
        return { success: false, error: uploadError.message };
      }

      const {
        data: { publicUrl },
      } = admin.storage.from("room-images").getPublicUrl(filePath);

      const isCover = !hasCover && i === 0;
      const { data: row, error: insertErr } = await admin
        .from("room_images")
        .insert({
          room_id: roomId,
          url: publicUrl,
          storage_path: filePath,
          alt_text: `${String(room.name)} — ${category}`,
          caption: "",
          category,
          is_cover: isCover,
          sort_order: nextSortOrder++,
        })
        .select("*")
        .single();

      if (insertErr || !row) {
        return {
          success: false,
          error: insertErr?.message || "Failed to save uploaded photo record.",
        };
      }

      if (isCover) {
        newCoverUrl = publicUrl;
      }
      insertedImages.push(row as RoomImageRecord);
    }

    if (newCoverUrl) {
      await admin
        .from("rooms")
        .update({ image_url: newCoverUrl, updated_at: new Date().toISOString() })
        .eq("id", roomId);
    }

    revalidateRoomViews(roomId, room.slug ? String(room.slug) : undefined);
    return { success: true, images: insertedImages };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to upload photos.",
    };
  }
}

export async function updateAdminRoomImage(input: unknown) {
  try {
    await requireAdmin();
    const parsed = UpdateRoomImageMetaSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || "Invalid photo details.",
      };
    }

    const { roomId, imageId, caption, alt_text, category } = parsed.data;
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("room_images")
      .update({ caption, alt_text, category })
      .eq("id", imageId)
      .eq("room_id", roomId)
      .select("*")
      .single();

    if (error || !data) {
      return {
        success: false,
        error: error?.message || "Failed to update photo metadata.",
      };
    }

    revalidateRoomViews(roomId);
    return { success: true, image: data as RoomImageRecord };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to update photo metadata.",
    };
  }
}

export async function setAdminRoomCoverImage(input: {
  roomId: string;
  imageId: string;
}) {
  try {
    await requireAdmin();
    const { roomId, imageId } = input;
    if (!roomId || !imageId) {
      return { success: false, error: "Room ID and image ID are required." };
    }

    const admin = createAdminClient();
    const { data: target, error: targetErr } = await admin
      .from("room_images")
      .select("*")
      .eq("id", imageId)
      .eq("room_id", roomId)
      .single();

    if (targetErr || !target) {
      return { success: false, error: "Gallery photo not found." };
    }

    // Clear previous cover first to satisfy partial unique index
    await admin
      .from("room_images")
      .update({ is_cover: false })
      .eq("room_id", roomId)
      .eq("is_cover", true);

    const { error: setErr } = await admin
      .from("room_images")
      .update({ is_cover: true })
      .eq("id", imageId)
      .eq("room_id", roomId);

    if (setErr) {
      return { success: false, error: setErr.message };
    }

    await admin
      .from("rooms")
      .update({
        image_url: String(target.url),
        updated_at: new Date().toISOString(),
      })
      .eq("id", roomId);

    revalidateRoomViews(roomId);
    return { success: true, coverUrl: String(target.url) };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to set cover photo.",
    };
  }
}

export async function reorderAdminRoomImages(input: {
  roomId: string;
  orderedImageIds: string[];
}) {
  try {
    await requireAdmin();
    const { roomId, orderedImageIds } = input;
    if (!roomId || !Array.isArray(orderedImageIds)) {
      return { success: false, error: "Invalid reorder payload." };
    }

    const admin = createAdminClient();
    await Promise.all(
      orderedImageIds.map((imgId, idx) =>
        admin
          .from("room_images")
          .update({ sort_order: idx })
          .eq("id", imgId)
          .eq("room_id", roomId)
      )
    );

    revalidateRoomViews(roomId);
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Failed to reorder gallery.",
    };
  }
}

export async function deleteAdminRoomImage(input: {
  roomId: string;
  imageId: string;
}) {
  try {
    await requireAdmin();
    const { roomId, imageId } = input;
    if (!roomId || !imageId) {
      return { success: false, error: "Room ID and image ID are required." };
    }

    const admin = createAdminClient();
    const { data: target, error: fetchErr } = await admin
      .from("room_images")
      .select("*")
      .eq("id", imageId)
      .eq("room_id", roomId)
      .single();

    if (fetchErr || !target) {
      return { success: false, error: "Gallery photo not found." };
    }

    const { error: delErr } = await admin
      .from("room_images")
      .delete()
      .eq("id", imageId)
      .eq("room_id", roomId);

    if (delErr) {
      return { success: false, error: delErr.message };
    }

    // Best-effort storage cleanup when backed by storage_path
    const storagePath = String(target.storage_path ?? "").trim();
    if (storagePath) {
      await admin.storage
        .from("room-images")
        .remove([storagePath])
        .catch((err: unknown) => {
          console.warn("Room image storage cleanup failed:", err);
        });
    }

    // If cover was deleted, promote the next available image
    let nextCoverId: string | null = null;
    if (target.is_cover) {
      const { data: remaining } = await admin
        .from("room_images")
        .select("*")
        .eq("room_id", roomId);

      const sorted = sortRoomImages((remaining ?? []) as RoomImageRecord[]);
      if (sorted.length > 0) {
        nextCoverId = sorted[0].id;
        await admin
          .from("room_images")
          .update({ is_cover: true })
          .eq("id", nextCoverId);
        await admin
          .from("rooms")
          .update({
            image_url: sorted[0].url,
            updated_at: new Date().toISOString(),
          })
          .eq("id", roomId);
      } else {
        await admin
          .from("rooms")
          .update({ image_url: "", updated_at: new Date().toISOString() })
          .eq("id", roomId);
      }
    }

    revalidateRoomViews(roomId);
    return { success: true, promotedCoverId: nextCoverId };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete photo.",
    };
  }
}

export async function deleteAdminRoom(roomId: string) {
  try {
    await requireAdmin();

    if (!roomId || typeof roomId !== "string") {
      return { success: false, error: "Invalid suite ID." };
    }

    const admin = createAdminClient();
    const { data: images } = await admin
      .from("room_images")
      .select("storage_path")
      .eq("room_id", roomId);

    const storagePaths = (images ?? [])
      .map((i) => String(i.storage_path ?? "").trim())
      .filter((p) => p.length > 0);

    await admin.from("room_images").delete().eq("room_id", roomId);
    const { error } = await admin.from("rooms").delete().eq("id", roomId);

    if (error) {
      return { success: false, error: error.message };
    }

    if (storagePaths.length > 0) {
      await admin.storage
        .from("room-images")
        .remove(storagePaths)
        .catch((err: unknown) => {
          console.warn("Room images storage cleanup failed:", err);
        });
    }

    revalidateRoomViews(roomId);
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete suite.",
    };
  }
}

const UpdateRoomConnectionsSchema = z.object({
  roomId: z.string().uuid("Valid suite ID is required."),
  connectedRoomIds: z.array(z.string().uuid()).max(20),
  connectionNote: z
    .string()
    .trim()
    .max(120)
    .default("Connecting interior door"),
});

/**
 * Updates bidirectional adjoining/connected room links for a suite.
 */
export async function updateRoomConnections(input: unknown) {
  try {
    await requireAdmin();
    const parsed = UpdateRoomConnectionsSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error:
          parsed.error.issues[0]?.message || "Invalid room connection payload.",
      };
    }

    const { roomId, connectionNote } = parsed.data;
    const uniqueTargets = Array.from(
      new Set(parsed.data.connectedRoomIds.filter((id) => id !== roomId))
    );

    const admin = createAdminClient();

    await admin.from("room_connections").delete().eq("room_id", roomId);
    await admin
      .from("room_connections")
      .delete()
      .eq("connected_room_id", roomId);

    if (uniqueTargets.length > 0) {
      const pairs = uniqueTargets.flatMap((targetId) => [
        {
          room_id: roomId,
          connected_room_id: targetId,
          connection_note: connectionNote || "Connecting interior door",
        },
        {
          room_id: targetId,
          connected_room_id: roomId,
          connection_note: connectionNote || "Connecting interior door",
        },
      ]);

      const { error: insertErr } = await admin
        .from("room_connections")
        .upsert(pairs, { onConflict: "room_id,connected_room_id" });

      if (insertErr) {
        return { success: false, error: insertErr.message };
      }
    }

    revalidateRoomViews(roomId);
    for (const targetId of uniqueTargets) {
      revalidatePath(`/rooms/${targetId}`);
      revalidatePath(`/admin/rooms/${targetId}/edit`);
    }

    return { success: true, connectedRoomIds: uniqueTargets };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Failed to update adjoining suites.",
    };
  }
}
