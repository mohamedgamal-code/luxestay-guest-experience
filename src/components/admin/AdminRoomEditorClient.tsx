"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  CheckCircle2,
  ExternalLink,
  Images,
  Link2,
  Loader2,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  deleteAdminRoomImage,
  reorderAdminRoomImages,
  setAdminRoomCoverImage,
  updateAdminRoomDetails,
  updateAdminRoomImage,
  updateRoomConnections,
  uploadAdminRoomImages,
} from "@/lib/services/adminRoomAction";
import {
  formatBedSummary,
  slugifyRoomName,
  sortRoomImages,
  sqftToSqm,
} from "@/lib/services/roomUtils";
import {
  AMENITY_CATALOG,
  AMENITY_GROUPS,
  BED_TYPE_LABELS,
  BED_TYPES,
  ROOM_IMAGE_CATEGORIES,
  ROOM_IMAGE_CATEGORY_LABELS,
  ROOM_STATUS_LABELS,
  ROOM_STATUSES,
  VIEW_TYPE_OPTIONS,
  type BedConfigItem,
  type BedType,
  type RoomImageCategory,
  type RoomImageRecord,
  type RoomStatus,
  type SuiteRecord,
} from "@/lib/types/rooms";

type EditorTab = "details" | "gallery" | "amenities" | "policies";

interface OtherSuiteSummary {
  id: string;
  name: string;
  category: string;
  price_per_night: number;
  status: string;
}

export default function AdminRoomEditorClient({
  initialSuite,
  otherSuites,
}: {
  initialSuite: SuiteRecord;
  otherSuites: OtherSuiteSummary[];
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<EditorTab>("details");
  const [savingDetails, setSavingDetails] = useState(false);

  // Suite detail fields
  const [name, setName] = useState(initialSuite.name);
  const [slug, setSlug] = useState(initialSuite.slug);
  const [roomNumber, setRoomNumber] = useState(initialSuite.room_number);
  const [status, setStatus] = useState<RoomStatus>(initialSuite.status);
  const [category, setCategory] = useState(initialSuite.category);
  const [pricePerNight, setPricePerNight] = useState(
    String(initialSuite.price_per_night)
  );
  const [shortDescription, setShortDescription] = useState(
    initialSuite.short_description
  );
  const [description, setDescription] = useState(initialSuite.description);
  const [sizeSqft, setSizeSqft] = useState(initialSuite.size_sqft);
  const [bathrooms, setBathrooms] = useState(initialSuite.bathrooms);
  const [floorLabel, setFloorLabel] = useState(initialSuite.floor_label);
  const [viewType, setViewType] = useState(initialSuite.view_type);
  const [maxAdults, setMaxAdults] = useState(initialSuite.max_adults);
  const [maxChildren, setMaxChildren] = useState(initialSuite.max_children);
  const [bedConfig, setBedConfig] = useState<BedConfigItem[]>(
    initialSuite.bed_configuration
  );
  const [amenities, setAmenities] = useState<string[]>(initialSuite.amenities);
  const [highlights, setHighlights] = useState<string[]>(
    initialSuite.highlights
  );
  const [newHighlight, setNewHighlight] = useState("");
  const [petFriendly, setPetFriendly] = useState(initialSuite.pet_friendly);
  const [accessible, setAccessible] = useState(initialSuite.accessible);
  const [smokingAllowed, setSmokingAllowed] = useState(
    initialSuite.smoking_allowed
  );
  const [minNights, setMinNights] = useState(initialSuite.min_nights);
  const [maxNights, setMaxNights] = useState(initialSuite.max_nights);
  const [isFeatured, setIsFeatured] = useState(initialSuite.is_featured);
  const [sortOrder, setSortOrder] = useState(initialSuite.sort_order);

  // Photo gallery state
  const [images, setImages] = useState<RoomImageRecord[]>(
    sortRoomImages(
      initialSuite.images.filter((i) => !i.id.startsWith("legacy-cover-"))
    )
  );
  const [uploadCategory, setUploadCategory] =
    useState<RoomImageCategory>("bedroom");
  const [uploading, setUploading] = useState(false);
  const [busyImageId, setBusyImageId] = useState<string | null>(null);

  // Adjoining suites state
  const [connectedIds, setConnectedIds] = useState<string[]>(
    initialSuite.connected_rooms.map((c) => c.id)
  );
  const [connectionNote, setConnectionNote] = useState(
    initialSuite.connected_rooms[0]?.connection_note ||
      "Connecting interior door"
  );
  const [savingConnections, setSavingConnections] = useState(false);

  const handleSaveAllDetails = async () => {
    try {
      setSavingDetails(true);
      const res = await updateAdminRoomDetails({
        id: initialSuite.id,
        name,
        slug: slug.trim() || slugifyRoomName(name),
        room_number: roomNumber,
        short_description: shortDescription,
        description,
        category,
        status,
        price_per_night: Number(pricePerNight),
        max_adults: maxAdults,
        max_children: maxChildren,
        size_sqft: sizeSqft,
        bathrooms,
        floor_label: floorLabel,
        view_type: viewType,
        bed_configuration: bedConfig,
        amenities,
        highlights,
        pet_friendly: petFriendly,
        accessible,
        smoking_allowed: smokingAllowed,
        min_nights: minNights,
        max_nights: maxNights,
        is_featured: isFeatured,
        sort_order: sortOrder,
      });

      if (!res.success) {
        toast.error(res.error || "Could not save suite details.");
        return;
      }

      if (res.slug) setSlug(res.slug);
      toast.success("Suite details saved.");
      router.refresh();
    } finally {
      setSavingDetails(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    try {
      setUploading(true);
      const payload = new FormData();
      payload.set("roomId", initialSuite.id);
      payload.set("category", uploadCategory);
      for (const file of Array.from(fileList)) {
        payload.append("images", file);
      }

      const res = await uploadAdminRoomImages(payload);
      if (!res.success || !res.images) {
        toast.error(res.error || "Photo upload failed.");
        return;
      }

      setImages((prev) =>
        sortRoomImages([...prev, ...(res.images as RoomImageRecord[])])
      );
      toast.success(
        `Uploaded ${res.images.length} photo${res.images.length === 1 ? "" : "s"}.`
      );
      router.refresh();
    } finally {
      setUploading(false);
    }
  };

  const handleSaveImageMeta = async (img: RoomImageRecord) => {
    try {
      setBusyImageId(img.id);
      const res = await updateAdminRoomImage({
        roomId: initialSuite.id,
        imageId: img.id,
        caption: img.caption,
        alt_text: img.alt_text,
        category: img.category,
      });
      if (!res.success) {
        toast.error(res.error || "Could not update photo details.");
        return;
      }
      toast.success("Photo details saved.");
      router.refresh();
    } finally {
      setBusyImageId(null);
    }
  };

  const handleSetCover = async (img: RoomImageRecord) => {
    try {
      setBusyImageId(img.id);
      const res = await setAdminRoomCoverImage({
        roomId: initialSuite.id,
        imageId: img.id,
      });
      if (!res.success) {
        toast.error(res.error || "Could not set cover photo.");
        return;
      }
      setImages((prev) =>
        sortRoomImages(
          prev.map((item) => ({
            ...item,
            is_cover: item.id === img.id,
          }))
        )
      );
      toast.success("Cover photo updated.");
      router.refresh();
    } finally {
      setBusyImageId(null);
    }
  };

  const handleMoveImage = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= images.length) return;

    const next = [...images];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    const reindexed = next.map((item, idx) => ({ ...item, sort_order: idx }));
    setImages(reindexed);

    const res = await reorderAdminRoomImages({
      roomId: initialSuite.id,
      orderedImageIds: reindexed.map((i) => i.id),
    });
    if (!res.success) {
      toast.error(res.error || "Could not save gallery order.");
      return;
    }
    toast.success("Gallery order updated.");
    router.refresh();
  };

  const handleDeleteImage = async (img: RoomImageRecord) => {
    if (!confirm("Permanently remove this photo from the suite gallery?")) {
      return;
    }
    try {
      setBusyImageId(img.id);
      const res = await deleteAdminRoomImage({
        roomId: initialSuite.id,
        imageId: img.id,
      });
      if (!res.success) {
        toast.error(res.error || "Could not delete photo.");
        return;
      }
      setImages((prev) => {
        const remaining = prev.filter((item) => item.id !== img.id);
        if (res.promotedCoverId) {
          return sortRoomImages(
            remaining.map((item) => ({
              ...item,
              is_cover: item.id === res.promotedCoverId,
            }))
          );
        }
        return remaining;
      });
      toast.success("Photo removed.");
      router.refresh();
    } finally {
      setBusyImageId(null);
    }
  };

  const handleAddHighlight = () => {
    const trimmed = newHighlight.trim();
    if (!trimmed) return;
    setHighlights((prev) => [...prev, trimmed]);
    setNewHighlight("");
  };

  const toggleAmenity = (key: string) => {
    setAmenities((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSaveConnections = async () => {
    try {
      setSavingConnections(true);
      const res = await updateRoomConnections({
        roomId: initialSuite.id,
        connectedRoomIds: connectedIds,
        connectionNote,
      });
      if (!res.success) {
        toast.error(res.error || "Could not save adjoining suites.");
        return;
      }
      toast.success("Adjoining suites saved.");
      router.refresh();
    } finally {
      setSavingConnections(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-24">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/admin/rooms"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-400 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Inventory
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-black tracking-tight text-slate-900">
              {name || "Edit Suite"}
            </h1>
            <span
              className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full border ${
                status === "active"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : status === "draft"
                    ? "bg-amber-50 text-amber-800 border-amber-200"
                    : "bg-red-50 text-red-700 border-red-200"
              }`}
            >
              {ROOM_STATUS_LABELS[status]}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {formatBedSummary(bedConfig)} · {sizeSqft} sq ft ({sqftToSqm(sizeSqft)} m²) ·{" "}
            {images.length} gallery photo{images.length === 1 ? "" : "s"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={`/rooms/${slug || initialSuite.id}`}
            target="_blank"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Preview Guest Page
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
          <Button
            type="button"
            disabled={savingDetails}
            onClick={handleSaveAllDetails}
            className="rounded-2xl bg-slate-900 hover:bg-amber-600 text-white font-bold px-6 py-5 shadow-md"
          >
            {savingDetails ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : (
              <Save className="h-4 w-4 mr-2" />
            )}
            Save Suite Details
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            { id: "details", label: "Details & Specs", icon: BedDouble },
            {
              id: "gallery",
              label: `Photo Gallery (${images.length})`,
              icon: Images,
            },
            {
              id: "amenities",
              label: `Amenities & Highlights (${amenities.length})`,
              icon: Sparkles,
            },
            {
              id: "policies",
              label: "Stay Rules & Adjoining",
              icon: ShieldCheck,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-2 transition-all ${
                isActive
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: DETAILS & SPECS */}
      {activeTab === "details" && (
        <div className="space-y-6">
          <section className="bg-white rounded-3xl border border-slate-200 p-6 md:p-8 shadow-sm space-y-6">
            <h2 className="text-lg font-black text-slate-900">
              Identity, Pricing &amp; Publishing
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              <div className="md:col-span-2 space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Suite Name *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Publishing Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as RoomStatus)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                >
                  {ROOM_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {ROOM_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2 space-y-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>URL Slug (`/rooms/{slug}`)</span>
                  <button
                    type="button"
                    onClick={() => setSlug(slugifyRoomName(name))}
                    className="text-[11px] font-bold text-amber-700 hover:underline"
                  >
                    Auto-generate from name
                  </button>
                </label>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase())}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Nightly Rate (CAD) *
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={pricePerNight}
                  onChange={(e) => setPricePerNight(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-black outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                >
                  <option value="Standard">Standard</option>
                  <option value="Suite">Suite</option>
                  <option value="Luxury">Luxury</option>
                  {!["Standard", "Suite", "Luxury"].includes(category) && (
                    <option value={category}>{category}</option>
                  )}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Room Number / Unit Code
                </label>
                <input
                  type="text"
                  value={roomNumber}
                  onChange={(e) => setRoomNumber(e.target.value)}
                  placeholder="e.g., 804 or PH-01"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Catalog Sort Order
                </label>
                <input
                  type="number"
                  min={0}
                  value={sortOrder}
                  onChange={(e) => setSortOrder(Number(e.target.value) || 0)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold"
                />
              </div>
            </div>

            <div className="flex items-center justify-between p-4 rounded-2xl bg-amber-50/70 border border-amber-100">
              <label
                htmlFor="editor-featured"
                className="flex items-center gap-2 text-xs font-bold text-amber-900 cursor-pointer"
              >
                <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                Feature this suite on the homepage hero showcase
              </label>
              <input
                id="editor-featured"
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
                className="h-5 w-5 accent-amber-600 cursor-pointer"
              />
            </div>
          </section>

          {/* Physical Specifications & Bed Configuration */}
          <section className="bg-white rounded-3xl border border-slate-200 p-6 md:p-8 shadow-sm space-y-6">
            <h2 className="text-lg font-black text-slate-900">
              Physical Specifications &amp; Bed Configuration
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Suite Size (sq ft) —{" "}
                  <span className="text-amber-700">
                    {sqftToSqm(sizeSqft)} m²
                  </span>
                </label>
                <input
                  type="number"
                  min={100}
                  max={20000}
                  value={sizeSqft}
                  onChange={(e) =>
                    setSizeSqft(Math.max(100, Number(e.target.value) || 100))
                  }
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Bathrooms
                </label>
                <input
                  type="number"
                  min={0.5}
                  max={10}
                  step={0.5}
                  value={bathrooms}
                  onChange={(e) =>
                    setBathrooms(Math.max(0.5, Number(e.target.value) || 1))
                  }
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Floor / Wing
                </label>
                <input
                  type="text"
                  value={floorLabel}
                  onChange={(e) => setFloorLabel(e.target.value)}
                  placeholder="e.g., Floor 8 or Penthouse"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Suite View
                </label>
                <input
                  list="view-type-presets"
                  value={viewType}
                  onChange={(e) => setViewType(e.target.value)}
                  placeholder="Harbour View"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                />
                <datalist id="view-type-presets">
                  {VIEW_TYPE_OPTIONS.map((v) => (
                    <option key={v} value={v} />
                  ))}
                </datalist>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Max Adults
                </label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={maxAdults}
                  onChange={(e) =>
                    setMaxAdults(Math.max(1, Number(e.target.value) || 1))
                  }
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Max Children
                </label>
                <input
                  type="number"
                  min={0}
                  max={12}
                  value={maxChildren}
                  onChange={(e) =>
                    setMaxChildren(Math.max(0, Number(e.target.value) || 0))
                  }
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                />
              </div>
            </div>

            {/* Dynamic Bed Configuration */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-slate-700">
                    Bed Configuration
                  </p>
                  <p className="text-xs text-slate-500">
                    Preview: <strong>{formatBedSummary(bedConfig)}</strong>
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setBedConfig((prev) => [
                      ...prev,
                      { type: "sofa_bed", count: 1 },
                    ])
                  }
                  className="rounded-xl text-xs font-bold"
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Add Bed
                </Button>
              </div>

              <div className="space-y-2">
                {bedConfig.map((bed, idx) => (
                  <div
                    key={`${bed.type}-${idx}`}
                    className="flex flex-wrap items-center gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200"
                  >
                    <select
                      value={bed.type}
                      onChange={(e) =>
                        setBedConfig((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, type: e.target.value as BedType }
                              : item
                          )
                        )
                      }
                      className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold"
                    >
                      {BED_TYPES.map((bt) => (
                        <option key={bt} value={bt}>
                          {BED_TYPE_LABELS[bt]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={bed.count}
                      onChange={(e) =>
                        setBedConfig((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  count: Math.max(
                                    1,
                                    Math.min(6, Number(e.target.value) || 1)
                                  ),
                                }
                              : item
                          )
                        )
                      }
                      className="w-20 px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-bold text-center"
                    />
                    {bedConfig.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setBedConfig((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="ml-auto p-2 rounded-xl text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Editorial Copy */}
          <section className="bg-white rounded-3xl border border-slate-200 p-6 md:p-8 shadow-sm space-y-5">
            <h2 className="text-lg font-black text-slate-900">
              Editorial Descriptions
            </h2>
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Short Summary (shown on suite cards &amp; SEO meta)
              </label>
              <input
                type="text"
                maxLength={280}
                value={shortDescription}
                onChange={(e) => setShortDescription(e.target.value)}
                placeholder="Sunlit corner suite overlooking Coal Harbour with freestanding soaking tub."
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Full Editorial Description *
              </label>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: MULTI-PHOTO GALLERY MANAGER */}
      {activeTab === "gallery" && (
        <div className="space-y-6">
          {/* Upload Box */}
          <section className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  Upload Suite Gallery Photos
                </h2>
                <p className="text-xs text-slate-500">
                  Select up to 10 photos at once (JPG, PNG, WebP, or AVIF, max 5
                  MB each). Choose a category tag for the batch before
                  uploading.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">
                  Batch Category:
                </span>
                <select
                  value={uploadCategory}
                  onChange={(e) =>
                    setUploadCategory(e.target.value as RoomImageCategory)
                  }
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
                >
                  {ROOM_IMAGE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {ROOM_IMAGE_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex flex-col items-center justify-center gap-2 p-8 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 hover:border-amber-500 hover:bg-amber-50/30 cursor-pointer transition-all text-center">
              {uploading ? (
                <>
                  <Loader2 className="h-8 w-8 animate-spin text-amber-600" />
                  <span className="text-sm font-bold text-slate-700">
                    Uploading photos to gallery...
                  </span>
                </>
              ) : (
                <>
                  <UploadCloud className="h-8 w-8 text-amber-600" />
                  <span className="text-sm font-bold text-slate-800">
                    Click to choose multiple suite photos
                  </span>
                  <span className="text-xs text-slate-400">
                    Bedroom, bathroom, living area, views, balcony, or floorplan
                  </span>
                </>
              )}
              <input
                type="file"
                multiple
                disabled={uploading}
                accept="image/jpeg,image/png,image/webp,image/avif"
                onChange={(e) => {
                  void handleUploadFiles(e.target.files);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </label>
          </section>

          {/* Gallery Cards */}
          {images.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-14 text-center text-sm text-slate-400">
              No gallery photos yet. Upload photos above to build the suite
              lightbox gallery.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {images.map((img, idx) => {
                const isBusy = busyImageId === img.id;
                return (
                  <div
                    key={img.id}
                    className={`bg-white rounded-3xl border overflow-hidden shadow-sm flex flex-col ${
                      img.is_cover
                        ? "border-amber-400 ring-2 ring-amber-200"
                        : "border-slate-200"
                    }`}
                  >
                    <div className="relative aspect-[16/10] bg-slate-100">
                      <Image
                        src={img.url}
                        alt={img.alt_text || name}
                        fill
                        sizes="(max-width: 768px) 100vw, 50vw"
                        className="object-cover"
                      />
                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        {img.is_cover && (
                          <span className="inline-flex items-center gap-1 bg-amber-500 text-slate-950 text-[10px] font-black uppercase px-2.5 py-1 rounded-full shadow">
                            <Star className="h-3 w-3 fill-current" />
                            Cover Photo
                          </span>
                        )}
                        <span className="bg-slate-950/75 text-white text-[10px] font-bold uppercase px-2.5 py-1 rounded-full backdrop-blur-xs">
                          #{idx + 1} · {ROOM_IMAGE_CATEGORY_LABELS[img.category]}
                        </span>
                      </div>
                    </div>

                    <div className="p-4 space-y-3 flex-1 flex flex-col">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label className="text-[10px] font-black uppercase text-slate-400">
                            Category
                          </label>
                          <select
                            value={img.category}
                            onChange={(e) =>
                              setImages((prev) =>
                                prev.map((item) =>
                                  item.id === img.id
                                    ? {
                                        ...item,
                                        category: e.target
                                          .value as RoomImageCategory,
                                      }
                                    : item
                                )
                              )
                            }
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
                          >
                            {ROOM_IMAGE_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {ROOM_IMAGE_CATEGORY_LABELS[cat]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] font-black uppercase text-slate-400">
                            Alt Text (SEO)
                          </label>
                          <input
                            type="text"
                            value={img.alt_text}
                            onChange={(e) =>
                              setImages((prev) =>
                                prev.map((item) =>
                                  item.id === img.id
                                    ? { ...item, alt_text: e.target.value }
                                    : item
                                )
                              )
                            }
                            placeholder="Suite bedroom with king bed"
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] font-black uppercase text-slate-400">
                          Lightbox Caption
                        </label>
                        <input
                          type="text"
                          value={img.caption}
                          onChange={(e) =>
                            setImages((prev) =>
                              prev.map((item) =>
                                item.id === img.id
                                  ? { ...item, caption: e.target.value }
                                  : item
                              )
                            )
                          }
                          placeholder="Optional caption displayed in the full-screen lightbox"
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 mt-auto border-t border-slate-100">
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={idx === 0 || isBusy}
                            onClick={() => handleMoveImage(idx, -1)}
                            className="rounded-xl px-2.5"
                            title="Move earlier"
                          >
                            <ArrowLeft className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={idx === images.length - 1 || isBusy}
                            onClick={() => handleMoveImage(idx, 1)}
                            className="rounded-xl px-2.5"
                            title="Move later"
                          >
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Button>
                          {!img.is_cover && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => handleSetCover(img)}
                              className="rounded-xl text-xs font-bold border-amber-200 text-amber-800 hover:bg-amber-50"
                            >
                              <Star className="h-3.5 w-3.5 mr-1" />
                              Set Cover
                            </Button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleSaveImageMeta(img)}
                            className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white text-xs font-bold"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <>
                                <Save className="h-3.5 w-3.5 mr-1" />
                                Save
                              </>
                            )}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => handleDeleteImage(img)}
                            className="rounded-xl border-red-200 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: AMENITIES & HIGHLIGHTS */}
      {activeTab === "amenities" && (
        <div className="space-y-6">
          {/* Suite Accessibility & Policy Flags */}
          <section className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
            <h2 className="text-lg font-black text-slate-900">
              Suite Badges &amp; Guest Policies
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {[
                {
                  label: "Pet-Friendly Suite",
                  desc: "Welcomes dogs with bed & bowls",
                  checked: petFriendly,
                  onChange: setPetFriendly,
                },
                {
                  label: "Wheelchair Accessible",
                  desc: "Step-free entry & accessible bath",
                  checked: accessible,
                  onChange: setAccessible,
                },
                {
                  label: "Smoking Permitted",
                  desc: "Leave unchecked for 100% smoke-free",
                  checked: smokingAllowed,
                  onChange: setSmokingAllowed,
                },
              ].map((flag) => (
                <label
                  key={flag.label}
                  className="flex items-center justify-between p-4 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {flag.label}
                    </p>
                    <p className="text-xs text-slate-500">{flag.desc}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={flag.checked}
                    onChange={(e) => flag.onChange(e.target.checked)}
                    className="h-5 w-5 accent-amber-600"
                  />
                </label>
              ))}
            </div>
          </section>

          {/* Categorized Amenity Checkboxes */}
          <section className="bg-white rounded-3xl border border-slate-200 p-6 md:p-8 shadow-sm space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-black text-slate-900">
                  Suite Amenities ({amenities.length} selected)
                </h2>
                <p className="text-xs text-slate-500">
                  Selected amenities appear with icons on the guest suite page
                  and sync to OTA/Google feeds.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={handleSaveAllDetails}
                disabled={savingDetails}
                className="rounded-xl bg-slate-900 text-white font-bold"
              >
                <Save className="h-3.5 w-3.5 mr-1.5" />
                Save
              </Button>
            </div>

            <div className="space-y-6">
              {AMENITY_GROUPS.map((group) => {
                const groupItems = AMENITY_CATALOG.filter(
                  (a) => a.group === group
                );
                return (
                  <div key={group} className="space-y-2.5">
                    <h3 className="text-xs font-black uppercase tracking-widest text-amber-700">
                      {group}
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {groupItems.map((item) => {
                        const checked = amenities.includes(item.key);
                        return (
                          <label
                            key={item.key}
                            className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer transition-all ${
                              checked
                                ? "bg-amber-50 border-amber-300 text-slate-900"
                                : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleAmenity(item.key)}
                              className="h-4 w-4 accent-amber-600 shrink-0"
                            />
                            <span className="text-xs font-bold">
                              {item.label}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Suite Highlights Bullets */}
          <section className="bg-white rounded-3xl border border-slate-200 p-6 md:p-8 shadow-sm space-y-4">
            <div>
              <h2 className="text-lg font-black text-slate-900">
                Signature Suite Highlights
              </h2>
              <p className="text-xs text-slate-500">
                Add 3–5 short stand-out selling points shown prominently on the
                suite page.
              </p>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newHighlight}
                onChange={(e) => setNewHighlight(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddHighlight();
                  }
                }}
                placeholder="e.g., Private terrace overlooking Coal Harbour"
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
              />
              <Button
                type="button"
                onClick={handleAddHighlight}
                className="rounded-xl bg-slate-900 text-white font-bold"
              >
                <Plus className="h-4 w-4 mr-1" />
                Add
              </Button>
            </div>

            <div className="space-y-2">
              {highlights.map((hl, idx) => (
                <div
                  key={`${hl}-${idx}`}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                >
                  <span className="flex items-center gap-2 font-medium text-slate-800">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    {hl}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setHighlights((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-red-500 hover:text-red-700 p-1"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: STAY RULES & ADJOINING SUITES */}
      {activeTab === "policies" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5 h-fit">
            <div>
              <h2 className="text-lg font-black text-slate-900">
                Length-of-Stay Restrictions
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Enforced automatically in `/api/rooms/[id]/availability` and
                Square checkout.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Minimum Nights
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={minNights}
                  onChange={(e) =>
                    setMinNights(Math.max(1, Number(e.target.value) || 1))
                  }
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Maximum Nights
                </label>
                <input
                  type="number"
                  min={minNights}
                  max={365}
                  value={maxNights}
                  onChange={(e) =>
                    setMaxNights(
                      Math.max(minNights, Number(e.target.value) || minNights)
                    )
                  }
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold"
                />
              </div>
            </div>

            <Button
              type="button"
              disabled={savingDetails}
              onClick={handleSaveAllDetails}
              className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white font-bold"
            >
              {savingDetails ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Save className="h-4 w-4 mr-2" />
              )}
              Save Stay Rules
            </Button>
          </section>

          <section className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-5">
            <div>
              <h2 className="text-lg font-black text-slate-900">
                Adjoining / Connecting Suites
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Select suites physically connected to {name}. Links are updated
                symmetrically.
              </p>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {otherSuites.map((candidate) => {
                const checked = connectedIds.includes(candidate.id);
                return (
                  <label
                    key={candidate.id}
                    className={`flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer transition-all ${
                      checked
                        ? "bg-amber-50 border-amber-300"
                        : "bg-slate-50 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {candidate.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {candidate.category} · CA${candidate.price_per_night}
                        /night
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setConnectedIds((prev) =>
                          prev.includes(candidate.id)
                            ? prev.filter((id) => id !== candidate.id)
                            : [...prev, candidate.id]
                        )
                      }
                      className="h-5 w-5 accent-amber-600"
                    />
                  </label>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">
                Connection Note
              </label>
              <input
                type="text"
                value={connectionNote}
                onChange={(e) => setConnectionNote(e.target.value)}
                placeholder="Connecting interior door"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>

            <Button
              type="button"
              disabled={savingConnections}
              onClick={handleSaveConnections}
              className="rounded-xl bg-slate-900 hover:bg-amber-600 text-white font-bold"
            >
              {savingConnections ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Link2 className="h-4 w-4 mr-2" />
              )}
              Save Adjoining Links
            </Button>
          </section>
        </div>
      )}
    </div>
  );
}
