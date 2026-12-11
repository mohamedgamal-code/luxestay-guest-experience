"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Expand,
  X,
} from "lucide-react";
import {
  ROOM_IMAGE_CATEGORY_LABELS,
  type RoomImageCategory,
  type RoomImageRecord,
} from "@/lib/types/rooms";

interface SuiteGalleryLightboxProps {
  suiteName: string;
  images: RoomImageRecord[];
  fallbackCoverUrl?: string;
}

export default function SuiteGalleryLightbox({
  suiteName,
  images,
  fallbackCoverUrl,
}: SuiteGalleryLightboxProps) {
  const galleryImages = useMemo<RoomImageRecord[]>(() => {
    if (images && images.length > 0) return images;
    const url = fallbackCoverUrl || "/images/placeholder-room.jpg";
    return [
      {
        id: "cover-fallback",
        room_id: "",
        url,
        storage_path: "",
        alt_text: suiteName,
        caption: "",
        category: "bedroom",
        is_cover: true,
        sort_order: 0,
      },
    ];
  }, [images, fallbackCoverUrl, suiteName]);

  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<
    "all" | RoomImageCategory
  >("all");
  const [activeIndex, setActiveIndex] = useState(0);

  const presentCategories = useMemo(() => {
    const counts = new Map<RoomImageCategory, number>();
    for (const img of galleryImages) {
      counts.set(img.category, (counts.get(img.category) ?? 0) + 1);
    }
    return Array.from(counts.entries());
  }, [galleryImages]);

  const filteredImages = useMemo(() => {
    if (activeCategory === "all") return galleryImages;
    const subset = galleryImages.filter((img) => img.category === activeCategory);
    return subset.length > 0 ? subset : galleryImages;
  }, [galleryImages, activeCategory]);

  const safeIndex = Math.min(
    Math.max(0, activeIndex),
    Math.max(0, filteredImages.length - 1)
  );
  const currentImage = filteredImages[safeIndex] ?? galleryImages[0];

  const openAtPhoto = (imageId: string) => {
    setActiveCategory("all");
    const idx = galleryImages.findIndex((img) => img.id === imageId);
    setActiveIndex(idx >= 0 ? idx : 0);
    setLightboxOpen(true);
  };

  const handleCategoryChange = (cat: "all" | RoomImageCategory) => {
    setActiveCategory(cat);
    setActiveIndex(0);
  };

  const goPrev = () => {
    setActiveIndex((prev) =>
      filteredImages.length <= 1
        ? 0
        : (prev - 1 + filteredImages.length) % filteredImages.length
    );
  };

  const goNext = () => {
    setActiveIndex((prev) =>
      filteredImages.length <= 1 ? 0 : (prev + 1) % filteredImages.length
    );
  };

  useEffect(() => {
    if (!lightboxOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxOpen(false);
      } else if (e.key === "ArrowLeft") {
        setActiveIndex((prev) =>
          filteredImages.length <= 1
            ? 0
            : (prev - 1 + filteredImages.length) % filteredImages.length
        );
      } else if (e.key === "ArrowRight") {
        setActiveIndex((prev) =>
          filteredImages.length <= 1 ? 0 : (prev + 1) % filteredImages.length
        );
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [lightboxOpen, filteredImages.length]);

  const heroImage = galleryImages[0];
  const sideImages = galleryImages.slice(1, 5);
  const totalCount = galleryImages.length;

  return (
    <>
      {/* Framed Architectural Bento Hero */}
      <div className="relative mb-10 bg-surface-container-lowest border border-outline-variant rounded-md p-2">
        {totalCount === 1 ? (
          <button
            type="button"
            onClick={() => openAtPhoto(heroImage.id)}
            className="group relative block w-full overflow-hidden rounded-sm aspect-[16/10] max-h-[540px] text-left focus:outline-none focus:ring-2 focus:ring-primary"
          >
            <Image
              src={heroImage.url}
              alt={heroImage.alt_text || suiteName}
              fill
              className="object-cover transition-transform duration-500 group-hover:scale-105"
              priority
              sizes="(max-width: 1280px) 100vw, 1280px"
            />
            <span className="absolute bottom-4 right-4 inline-flex items-center gap-2 rounded-full bg-surface-container-lowest/95 border border-outline-variant px-4 py-2 font-body text-label-md text-on-surface">
              <Expand className="h-3.5 w-3.5 text-secondary" />
              View Full Photo
            </span>
          </button>
        ) : totalCount === 2 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 rounded-sm overflow-hidden">
            {galleryImages.slice(0, 2).map((img, i) => (
              <button
                key={img.id}
                type="button"
                onClick={() => openAtPhoto(img.id)}
                className="group relative h-[300px] sm:h-[400px] lg:h-[460px] w-full overflow-hidden text-left focus:outline-none"
              >
                <Image
                  src={img.url}
                  alt={img.alt_text || suiteName}
                  fill
                  className="object-cover transition-transform duration-500 group-hover:scale-105"
                  priority={i === 0}
                  sizes="(max-width: 768px) 100vw, 50vw"
                />
                <span className="absolute top-3 left-3 rounded-sm bg-primary/85 backdrop-blur-sm px-2.5 py-1 font-label text-[10px] uppercase tracking-wider text-on-primary">
                  {ROOM_IMAGE_CATEGORY_LABELS[img.category]}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2 rounded-sm overflow-hidden">
            <button
              type="button"
              onClick={() => openAtPhoto(heroImage.id)}
              className="group relative md:col-span-7 h-[300px] sm:h-[400px] lg:h-[500px] w-full overflow-hidden text-left focus:outline-none"
            >
              <Image
                src={heroImage.url}
                alt={heroImage.alt_text || suiteName}
                fill
                className="object-cover transition-transform duration-500 group-hover:scale-105"
                priority
                sizes="(max-width: 768px) 100vw, 60vw"
              />
              <span className="absolute top-3 left-3 rounded-sm bg-primary/85 backdrop-blur-sm px-2.5 py-1 font-label text-[10px] uppercase tracking-wider text-on-primary">
                {ROOM_IMAGE_CATEGORY_LABELS[heroImage.category]}
              </span>
            </button>

            <div
              className={`md:col-span-5 grid gap-2 ${
                sideImages.length === 2
                  ? "grid-cols-2 md:grid-cols-1 h-[180px] sm:h-[220px] md:h-[400px] lg:h-[500px]"
                  : "grid-cols-2 h-[240px] sm:h-[300px] md:h-[400px] lg:h-[500px]"
              }`}
            >
              {sideImages.map((img, idx) => {
                const spanFullTop = sideImages.length === 3 && idx === 0;
                const isLastTileWithOverflow =
                  idx === sideImages.length - 1 && totalCount > 5;
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => openAtPhoto(img.id)}
                    className={`group relative overflow-hidden w-full h-full text-left focus:outline-none ${
                      spanFullTop ? "col-span-2" : ""
                    }`}
                  >
                    <Image
                      src={img.url}
                      alt={img.alt_text || `${suiteName} photo ${idx + 2}`}
                      fill
                      className="object-cover transition-transform duration-500 group-hover:scale-105"
                      sizes="(max-width: 768px) 50vw, 25vw"
                    />
                    <div className="absolute inset-0 bg-primary/10 group-hover:bg-primary/20 transition-colors" />
                    <span className="absolute top-2.5 left-2.5 rounded-sm bg-primary/80 backdrop-blur-sm px-2 py-0.5 font-label text-[9px] uppercase tracking-wider text-on-primary">
                      {ROOM_IMAGE_CATEGORY_LABELS[img.category]}
                    </span>
                    {isLastTileWithOverflow && (
                      <div className="absolute inset-0 bg-primary/55 flex items-center justify-center">
                        <span className="font-label text-label-md text-on-primary uppercase">
                          +{totalCount - 5} More
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Caption Bar & Show All Trigger */}
        <div className="px-2 pt-2.5 pb-1 flex flex-wrap items-center justify-between gap-3">
          <span className="font-label text-label-md text-on-surface-variant uppercase">
            {suiteName} · {totalCount} Curated Photograph{totalCount === 1 ? "" : "s"}
          </span>
          {totalCount > 1 && (
            <button
              type="button"
              onClick={() => openAtPhoto(heroImage.id)}
              className="inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-low hover:border-primary px-4 py-1.5 font-body text-label-md text-primary transition-colors"
            >
              <Camera className="h-3.5 w-3.5 text-secondary" />
              Show all {totalCount} photos
            </button>
          )}
        </div>
      </div>

      {/* Full-Screen Lightbox Modal */}
      {lightboxOpen && currentImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${suiteName} photo gallery`}
          className="fixed inset-0 z-50 flex flex-col bg-inverse-surface/98 backdrop-blur-md text-inverse-on-surface"
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-4 px-5 sm:px-8 py-4 border-b border-white/10">
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-label text-label-md uppercase text-inverse-primary tabular-nums">
                {safeIndex + 1} / {filteredImages.length}
              </span>
              <span className="hidden sm:inline text-white/30">·</span>
              <span className="truncate font-headline text-title-md text-inverse-on-surface">
                {suiteName}
              </span>
              <span className="hidden md:inline-flex rounded-sm bg-white/10 px-2.5 py-0.5 font-label text-label-sm uppercase text-inverse-primary">
                {ROOM_IMAGE_CATEGORY_LABELS[currentImage.category]}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close photo gallery"
              className="inline-flex items-center gap-2 rounded-full bg-white/10 hover:bg-white/20 px-4 py-2 font-body text-label-md text-inverse-on-surface transition-colors"
            >
              <X className="h-4 w-4" />
              <span className="hidden sm:inline">Close</span>
            </button>
          </div>

          {/* Category Filter Pills */}
          {presentCategories.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto px-5 sm:px-8 py-3 border-b border-white/10">
              <button
                type="button"
                onClick={() => handleCategoryChange("all")}
                className={`shrink-0 rounded-full px-4 py-1.5 font-body text-label-md transition-colors ${
                  activeCategory === "all"
                    ? "bg-secondary text-on-secondary"
                    : "bg-white/10 text-inverse-on-surface/80 hover:bg-white/20"
                }`}
              >
                All ({galleryImages.length})
              </button>
              {presentCategories.map(([cat, count]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleCategoryChange(cat)}
                  className={`shrink-0 rounded-full px-4 py-1.5 font-body text-label-md transition-colors ${
                    activeCategory === cat
                      ? "bg-secondary text-on-secondary"
                      : "bg-white/10 text-inverse-on-surface/80 hover:bg-white/20"
                  }`}
                >
                  {ROOM_IMAGE_CATEGORY_LABELS[cat]} ({count})
                </button>
              ))}
            </div>
          )}

          {/* Main Image Stage */}
          <div className="relative flex-1 flex items-center justify-center px-4 sm:px-16 py-6 min-h-0">
            {filteredImages.length > 1 && (
              <button
                type="button"
                onClick={goPrev}
                aria-label="Previous photo"
                className="absolute left-3 sm:left-6 z-10 rounded-full bg-white/10 hover:bg-white/25 p-3 text-inverse-on-surface transition-colors"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}

            <div className="relative w-full h-full max-w-5xl max-h-[68vh]">
              <Image
                src={currentImage.url}
                alt={currentImage.alt_text || suiteName}
                fill
                className="object-contain"
                sizes="95vw"
                priority
              />
            </div>

            {filteredImages.length > 1 && (
              <button
                type="button"
                onClick={goNext}
                aria-label="Next photo"
                className="absolute right-3 sm:right-6 z-10 rounded-full bg-white/10 hover:bg-white/25 p-3 text-inverse-on-surface transition-colors"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>

          {/* Caption & Filmstrip */}
          <div className="px-5 sm:px-8 pb-5 pt-2 border-t border-white/10 space-y-3">
            {(currentImage.caption || currentImage.alt_text) && (
              <p className="text-center font-body text-body-sm text-inverse-on-surface/85 max-w-3xl mx-auto">
                {currentImage.caption || currentImage.alt_text}
              </p>
            )}

            {filteredImages.length > 1 && (
              <div className="flex items-center justify-center gap-2 overflow-x-auto py-1">
                {filteredImages.map((img, idx) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={`View photo ${idx + 1}`}
                    className={`relative h-14 w-20 shrink-0 rounded-sm overflow-hidden border-2 transition-all ${
                      idx === safeIndex
                        ? "border-secondary opacity-100"
                        : "border-transparent opacity-55 hover:opacity-90"
                    }`}
                  >
                    <Image
                      src={img.url}
                      alt={img.alt_text || `${suiteName} thumbnail ${idx + 1}`}
                      fill
                      className="object-cover"
                      sizes="80px"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
