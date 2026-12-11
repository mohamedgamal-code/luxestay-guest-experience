"use client";

import Image from "next/image";
import Link from "next/link";
import {
  Users,
  BedDouble,
  Maximize,
  ArrowUpRight,
  Camera,
  Compass,
  CheckCircle2,
  AlertCircle,
  Layers,
  Check,
} from "lucide-react";
import type { SuiteRecord } from "@/lib/types/rooms";
import { formatBedSummary } from "@/lib/services/roomUtils";
import { useStayCart } from "@/components/cart/StayCartContext";

export type RoomCardInput = Pick<
  SuiteRecord,
  "id" | "name" | "price_per_night" | "category" | "image_url"
> &
  Partial<
    Omit<
      SuiteRecord,
      "id" | "name" | "price_per_night" | "category" | "image_url"
    >
  > & {
    available?: boolean;
    unavailableReason?: string | null;
    stayNights?: number;
    stayTotalDollars?: number | null;
  };

export default function RoomCard({
  room,
  queryString,
}: {
  room: RoomCardInput;
  queryString?: string;
}) {
  const { isInCart, addSuite, removeSuite } = useStayCart();
  const inCart = isInCart(room.id);

  const guestCapacity =
    room.capacity ??
    (room.max_adults ? room.max_adults + (room.max_children ?? 0) : 2);
  const bedLabel =
    room.bed_configuration && room.bed_configuration.length > 0
      ? formatBedSummary(room.bed_configuration)
      : "1 King Bed";
  const sizeSqft = room.size_sqft && room.size_sqft > 0 ? room.size_sqft : 480;
  const photoCount = room.images?.length ?? 0;
  const baseHref = `/rooms/${room.slug || room.id}`;
  const detailHref = queryString ? `${baseHref}?${queryString}` : baseHref;

  const hasStayQuote =
    typeof room.stayNights === "number" &&
    room.stayNights > 0 &&
    typeof room.stayTotalDollars === "number";
  const isUnavailableForSearch = room.available === false;
  const canBundle =
    !isUnavailableForSearch &&
    (room.status === undefined || room.status === "active");

  const handleToggleCart = () => {
    if (inCart) {
      removeSuite(room.id);
      return;
    }
    const qs = new URLSearchParams(queryString || "");
    addSuite(
      {
        id: room.id,
        slug: room.slug,
        name: room.name,
        category: room.category,
        image_url: room.image_url,
        price_per_night: room.price_per_night,
        max_adults: room.max_adults,
        max_children: room.max_children,
      },
      {
        checkIn: qs.get("checkIn") || qs.get("checkin") || undefined,
        checkOut: qs.get("checkOut") || qs.get("checkout") || undefined,
      }
    );
  };

  return (
    <article
      className={`group bg-surface-container-lowest border rounded-md overflow-hidden transition-colors duration-150 flex flex-col h-full ${
        isUnavailableForSearch
          ? "border-outline-variant/70 opacity-80"
          : "border-outline-variant hover:border-primary"
      }`}
    >
      {/* Framed Image Section */}
      <Link
        href={detailHref}
        className="relative aspect-[4/3] w-full overflow-hidden block bg-surface-container p-1.5"
      >
        <div className="relative h-full w-full overflow-hidden rounded-sm">
          <Image
            src={room.image_url || "/placeholder-room.jpg"}
            alt={room.name}
            fill
            className="object-cover transition-transform duration-500 group-hover:scale-105"
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
            priority={false}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-primary/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

          {/* Top Metadata Badges */}
          <div className="absolute top-3 left-3 right-3 flex items-start justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {room.status === "out_of_service" && (
                <span className="rounded-sm bg-secondary text-on-secondary px-2.5 py-1 font-label text-[10px] uppercase tracking-wider">
                  Out of Service
                </span>
              )}
              {room.view_type && (
                <span className="inline-flex items-center gap-1 rounded-sm bg-primary/85 backdrop-blur-sm px-2.5 py-1 font-label text-[10px] uppercase tracking-wider text-on-primary">
                  <Compass className="h-3 w-3 text-inverse-primary" />
                  {room.view_type}
                </span>
              )}
            </div>

            {photoCount > 1 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-surface-container-lowest/95 border border-outline-variant px-2 py-0.5 font-label text-[10px] uppercase text-on-surface">
                <Camera className="h-3 w-3 text-secondary" />
                {photoCount}
              </span>
            )}
          </div>

          {/* Nightly Rate Tag */}
          <div className="absolute bottom-3 left-3">
            <div className="bg-surface-container-lowest/95 backdrop-blur-sm border border-outline-variant px-3 py-1.5 rounded-sm">
              <span className="font-headline text-lg text-primary tabular-nums">
                CA${room.price_per_night}
              </span>
              <span className="font-label text-[10px] text-on-surface-variant uppercase ml-1">
                / night
              </span>
            </div>
          </div>
        </div>
      </Link>

      {/* Editorial Content Section */}
      <div className="p-6 flex flex-col flex-grow gap-4">
        <div className="space-y-1.5">
          <p className="font-label text-label-md text-secondary uppercase">
            {room.category || "Heritage Suite"}
          </p>
          <h3 className="font-headline text-headline-md text-on-surface group-hover:text-primary transition-colors leading-snug">
            <Link href={detailHref}>{room.name}</Link>
          </h3>
          {room.short_description && (
            <p className="font-body text-body-sm text-on-surface-variant line-clamp-2 pt-1">
              {room.short_description}
            </p>
          )}
        </div>

        {/* Live Search Availability & Stay Total */}
        {hasStayQuote && (
          <div
            className={`rounded-sm px-3 py-2 border flex items-center justify-between gap-2 ${
              isUnavailableForSearch
                ? "bg-error-container/50 border-error/25 text-on-error-container"
                : "bg-surface-container-low border-outline-variant text-primary"
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {isUnavailableForSearch ? (
                <AlertCircle className="h-3.5 w-3.5 text-error shrink-0" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
              )}
              <span className="font-label text-[10px] uppercase truncate">
                {isUnavailableForSearch
                  ? room.unavailableReason || "Unavailable for selected dates"
                  : `Available · ${room.stayNights} ${room.stayNights === 1 ? "night" : "nights"}`}
              </span>
            </div>
            {!isUnavailableForSearch && (
              <span className="font-label text-label-sm uppercase text-primary tabular-nums shrink-0">
                CA${room.stayTotalDollars?.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} incl. tax
              </span>
            )}
          </div>
        )}

        {/* Real Suite Specs */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 border-y border-outline-variant/80">
          <div className="flex items-center gap-1.5 text-on-surface-variant">
            <Users className="h-3.5 w-3.5 text-secondary shrink-0" strokeWidth={1.8} />
            <span className="font-label text-label-sm uppercase tabular-nums">
              {guestCapacity} {guestCapacity === 1 ? "Guest" : "Guests"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-on-surface-variant min-w-0">
            <BedDouble
              className="h-3.5 w-3.5 text-secondary shrink-0"
              strokeWidth={1.8}
            />
            <span className="font-label text-label-sm uppercase truncate">
              {bedLabel}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-on-surface-variant">
            <Maximize
              className="h-3.5 w-3.5 text-secondary shrink-0"
              strokeWidth={1.8}
            />
            <span className="font-label text-label-sm uppercase tabular-nums">
              {sizeSqft.toLocaleString()} sq ft
            </span>
          </div>
        </div>

        {/* CTA Buttons */}
        <div className="mt-auto flex items-center gap-2">
          <Link
            href={detailHref}
            className={`inline-flex items-center justify-center gap-2 flex-1 rounded-full py-2.5 px-4 font-body text-label-lg transition-colors duration-150 ${
              isUnavailableForSearch
                ? "border border-outline-variant bg-surface-container-low text-on-surface-variant hover:border-primary hover:text-primary"
                : "bg-primary hover:bg-primary-container text-on-primary"
            }`}
          >
            <span>{isUnavailableForSearch ? "View Other Dates" : "View Suite"}</span>
            <ArrowUpRight className="h-4 w-4" />
          </Link>

          {canBundle && (
            <button
              type="button"
              onClick={handleToggleCart}
              title={inCart ? "Remove from Stay Cart" : "Add to Multi-Suite Stay Cart"}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full py-2.5 px-3.5 border font-label text-label-sm uppercase transition-colors shrink-0 ${
                inCart
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-outline-variant bg-surface-container-low text-on-surface hover:border-primary hover:text-primary"
              }`}
            >
              {inCart ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>In Cart</span>
                </>
              ) : (
                <>
                  <Layers className="h-3.5 w-3.5 text-secondary" />
                  <span>+ Cart</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}