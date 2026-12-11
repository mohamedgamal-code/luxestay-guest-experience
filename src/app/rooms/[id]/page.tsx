/** @format */
"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Accessibility,
  AlertTriangle,
  ArrowLeft,
  Bath,
  BedDouble,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  CigaretteOff,
  Coffee,
  Compass,
  Flame,
  Laptop,
  Layers,
  Link2,
  Loader2,
  Maximize,
  PawPrint,
  ShieldCheck,
  Sparkles,
  Sun,
  Tv,
  Users,
  Utensils,
  Wifi,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { getRoomById } from "@/lib/services/roomService";
import WaitlistInlineForm from "@/components/rooms/WaitlistInlineForm";
import { useStayCart } from "@/components/cart/StayCartContext";
import {
  formatBathrooms,
  formatBedSummary,
  sqftToSqm,
} from "@/lib/services/roomUtils";
import {
  formatShortDisplayDate,
  type SimpleBlockedRange,
} from "@/lib/services/searchUtils";
import {
  AMENITY_GROUPS,
  AMENITY_MAP,
  type AmenityDefinition,
  type AmenityGroup,
  type SuiteRecord,
} from "@/lib/types/rooms";
import dynamic from "next/dynamic";

const SuiteGalleryLightbox = dynamic(
  () => import("@/components/rooms/SuiteGalleryLightbox"),
  {
    loading: () => (
      <div className="w-full aspect-[16/9] rounded-md bg-surface-container border border-outline-variant animate-pulse" />
    ),
  }
);

const AvailabilityDatePicker = dynamic(
  () => import("@/components/rooms/AvailabilityDatePicker"),
  {
    ssr: false,
    loading: () => (
      <div className="h-64 rounded-md bg-surface-container-low border border-outline-variant flex items-center justify-center font-label text-label-sm uppercase text-on-surface-variant">
        Loading Calendar...
      </div>
    ),
  }
);

const SuiteReviewsSection = dynamic(
  () => import("@/components/rooms/SuiteReviewsSection")
);

const AMENITY_ICONS: Record<AmenityDefinition["icon"], LucideIcon> = {
  wifi: Wifi,
  tv: Tv,
  wind: Wind,
  coffee: Coffee,
  bath: Bath,
  sparkles: Sparkles,
  utensils: Utensils,
  sun: Sun,
  shield: ShieldCheck,
  accessibility: Accessibility,
  paw: PawPrint,
  bed: BedDouble,
  flame: Flame,
  laptop: Laptop,
};

export default function RoomDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const { addSuite, addSuiteBundle, removeSuite, isInCart } = useStayCart();
  const [room, setRoom] = useState<SuiteRecord | null>(null);
  const [loading, setLoading] = useState(true);

  const [checkIn, setCheckIn] = useState(() => {
    if (typeof window === "undefined") return "";
    const incoming = new URLSearchParams(window.location.search);
    return incoming.get("checkIn") || incoming.get("checkin") || "";
  });
  const [checkOut, setCheckOut] = useState(() => {
    if (typeof window === "undefined") return "";
    const incoming = new URLSearchParams(window.location.search);
    return incoming.get("checkOut") || incoming.get("checkout") || "";
  });
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [blockedRanges, setBlockedRanges] = useState<SimpleBlockedRange[]>([]);
  const [availabilityChecking, setAvailabilityChecking] = useState(false);
  const [dateAvailable, setDateAvailable] = useState<boolean | null>(null);
  const [dateError, setDateError] = useState<string | null>(null);
  const [stayTotalDollars, setStayTotalDollars] = useState<number | null>(null);
  const [stayNights, setStayNights] = useState(0);

  useEffect(() => {
    async function fetchRoom() {
      if (!params.id) return;
      try {
        const data = await getRoomById(params.id as string);
        setRoom(data);
      } catch (err) {
        console.error("Error fetching room:", err);
      } finally {
        setLoading(false);
      }
    }
    fetchRoom();
  }, [params.id]);

  useEffect(() => {
    if (!room?.id) return;
    let active = true;
    async function loadSuiteAvailability() {
      setAvailabilityChecking(true);
      try {
        const qs = new URLSearchParams();
        if (checkIn) qs.set("checkIn", checkIn);
        if (checkOut) qs.set("checkOut", checkOut);
        const res = await fetch(
          `/api/rooms/${room!.id}/availability?${qs.toString()}`,
          { cache: "no-store" }
        );
        if (!res.ok || !active) return;
        const json = await res.json();
        if (!active) return;
        setBlockedRanges(json.blockedRanges ?? []);
        if (checkIn && checkOut) {
          setDateAvailable(Boolean(json.available) && !json.dateError);
          setDateError(json.dateError ?? null);
          setStayNights(Number(json.pricing?.nights ?? 0));
          setStayTotalDollars(
            typeof json.pricing?.totalCents === "number"
              ? Number((json.pricing.totalCents / 100).toFixed(2))
              : null
          );
        } else {
          setDateAvailable(null);
          setDateError(null);
          setStayNights(0);
          setStayTotalDollars(null);
        }
      } catch {
        // Non-blocking fallback
      } finally {
        if (active) setAvailabilityChecking(false);
      }
    }
    void loadSuiteAvailability();
    return () => {
      active = false;
    };
  }, [room, checkIn, checkOut]);

  const groupedAmenities = useMemo(() => {
    if (!room) return [];
    const byGroup = new Map<AmenityGroup, AmenityDefinition[]>();
    const customAmenities: string[] = [];

    for (const key of room.amenities ?? []) {
      const def = AMENITY_MAP.get(key);
      if (def) {
        const list = byGroup.get(def.group) ?? [];
        list.push(def);
        byGroup.set(def.group, list);
      } else if (key.trim()) {
        customAmenities.push(key.replace(/_/g, " "));
      }
    }

    const groups: Array<{
      group: string;
      items: Array<{ key: string; label: string; icon: LucideIcon }>;
    }> = [];

    for (const groupName of AMENITY_GROUPS) {
      const defs = byGroup.get(groupName);
      if (defs && defs.length > 0) {
        groups.push({
          group: groupName,
          items: defs.map((d) => ({
            key: d.key,
            label: d.label,
            icon: AMENITY_ICONS[d.icon] ?? Sparkles,
          })),
        });
      }
    }

    if (customAmenities.length > 0) {
      groups.push({
        group: "Additional Amenities",
        items: customAmenities.map((label) => ({
          key: label,
          label,
          icon: Sparkles,
        })),
      });
    }

    return groups;
  }, [room]);

  const handleBookingRedirect = () => {
    if (!room || room.status !== "active") return;
    const incoming = new URLSearchParams(window.location.search);
    const out = new URLSearchParams();
    const finalCheckIn =
      checkIn || incoming.get("checkIn") || incoming.get("checkin");
    const finalCheckOut =
      checkOut || incoming.get("checkOut") || incoming.get("checkout");
    const source = incoming.get("source");
    if (finalCheckIn) out.set("checkIn", finalCheckIn);
    if (finalCheckOut) out.set("checkOut", finalCheckOut);
    if (source) out.set("source", source);
    const qs = out.toString();
    router.push(qs ? `/checkout/${room.id}?${qs}` : `/checkout/${room.id}`);
  };

  if (loading) return <LoadingSkeleton />;
  if (!room) return <NotFoundState />;

  const isBookable = room.status === "active";
  const bedSummary = formatBedSummary(room.bed_configuration);
  const bathSummary = formatBathrooms(room.bathrooms);
  const sizeSqm = sqftToSqm(room.size_sqft);
  const guestSummary =
    room.max_children > 0
      ? `${room.max_adults} Adults · ${room.max_children} Kids`
      : `Up to ${room.max_adults} ${room.max_adults === 1 ? "Guest" : "Guests"}`;

  return (
    <div className="min-h-screen bg-surface pt-28 pb-20 text-on-surface">
      <div className="max-w-7xl mx-auto px-4 md:px-8">
        {/* Top Navigation & Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <button
            type="button"
            onClick={() => router.back()}
            className="inline-flex items-center gap-2 font-label text-label-md uppercase text-on-surface-variant hover:text-primary transition-colors group"
          >
            <ArrowLeft className="h-4 w-4 group-hover:-translate-x-0.5 transition-transform" />
            Back to Suites
          </button>

          {room.status === "active" ? (
            <span className="inline-flex items-center gap-2 font-label text-label-sm uppercase text-primary bg-primary-container/10 border border-outline-variant px-3.5 py-1.5 rounded-full">
              <span className="h-2 w-2 rounded-full bg-emerald-600" />
              Available for Reservation
            </span>
          ) : room.status === "out_of_service" ? (
            <span className="inline-flex items-center gap-2 font-label text-label-sm uppercase text-on-secondary-container bg-secondary-container border border-secondary/30 px-3.5 py-1.5 rounded-full">
              <AlertTriangle size={13} />
              Temporarily Out of Service
            </span>
          ) : (
            <span className="inline-flex items-center gap-2 font-label text-label-sm uppercase text-on-surface-variant bg-surface-container border border-outline-variant px-3.5 py-1.5 rounded-full">
              Draft Preview
            </span>
          )}
        </div>

        {/* Multi-Photo Bento Hero + Full-Screen Lightbox */}
        <SuiteGalleryLightbox
          suiteName={room.name}
          images={room.images}
          fallbackCoverUrl={room.image_url}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* Left Column: Narrative, Badges, Highlights, Amenities, Adjoining */}
          <section className="lg:col-span-7 space-y-6">
            {/* Overview & Policies Card */}
            <div className="space-y-6 bg-surface-container-lowest p-6 sm:p-8 rounded-md border border-outline-variant">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-label text-label-md text-secondary uppercase">
                  {room.category || "Heritage Suite"}
                </span>
                {room.room_number && (
                  <span className="font-label text-label-sm uppercase text-on-surface-variant bg-surface-container-low border border-outline-variant px-2.5 py-1 rounded-sm tabular-nums">
                    Suite #{room.room_number}
                  </span>
                )}
              </div>

              <div className="space-y-3">
                <h2 className="font-headline text-headline-lg text-on-surface">
                  The Residence
                </h2>
                {room.short_description && (
                  <p className="font-body text-title-md text-primary leading-relaxed">
                    {room.short_description}
                  </p>
                )}
                <p className="font-body text-body-md text-on-surface-variant leading-relaxed">
                  {room.description ||
                    "Restored Douglas fir beams, quiet acoustic framing, and hand-finished stone surfaces create a calm sanctuary along East Pender Street."}
                </p>
              </div>

              {/* Property & Policy Badges */}
              <div className="flex flex-wrap gap-2 pt-5 border-t border-outline-variant">
                {room.view_type && (
                  <PolicyBadge icon={Compass} label={room.view_type} />
                )}
                {room.floor_label && (
                  <PolicyBadge icon={Building2} label={room.floor_label} />
                )}
                {room.pet_friendly && (
                  <PolicyBadge icon={PawPrint} label="Pet-Friendly" tone="secondary" />
                )}
                {room.accessible && (
                  <PolicyBadge
                    icon={Accessibility}
                    label="Wheelchair Accessible"
                    tone="primary"
                  />
                )}
                {!room.smoking_allowed && (
                  <PolicyBadge icon={CigaretteOff} label="100% Smoke-Free" />
                )}
                {room.min_nights > 1 && (
                  <PolicyBadge
                    icon={CalendarClock}
                    label={`Min ${room.min_nights}-Night Stay`}
                    tone="secondary"
                  />
                )}
              </div>
            </div>

            {/* Signature Highlights */}
            {room.highlights && room.highlights.length > 0 && (
              <div className="bg-surface-container-lowest p-6 sm:p-8 rounded-md border border-outline-variant space-y-5">
                <span className="font-label text-label-md text-secondary uppercase block">
                  Signature Highlights
                </span>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {room.highlights.map((item, idx) => (
                    <li
                      key={`${item}-${idx}`}
                      className="flex items-start gap-3 p-3.5 rounded-sm bg-surface-container-low border border-outline-variant/70"
                    >
                      <CheckCircle2 className="h-4 w-4 text-secondary shrink-0 mt-0.5" />
                      <span className="font-body text-body-sm font-medium text-on-surface leading-snug">
                        {item}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Grouped Suite Amenities */}
            {groupedAmenities.length > 0 && (
              <div className="bg-surface-container-lowest p-6 sm:p-8 rounded-md border border-outline-variant space-y-6">
                <div className="space-y-1">
                  <span className="font-label text-label-md text-secondary uppercase block">
                    In-Suite Appointments
                  </span>
                  <h3 className="font-headline text-headline-md text-on-surface">
                    Suite Amenities
                  </h3>
                </div>

                <div className="space-y-6">
                  {groupedAmenities.map((section) => (
                    <div
                      key={section.group}
                      className="space-y-3 pt-5 first:pt-0 border-t first:border-t-0 border-outline-variant"
                    >
                      <h4 className="font-label text-label-sm uppercase text-on-surface-variant">
                        {section.group}
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {section.items.map((amenity) => {
                          const Icon = amenity.icon;
                          return (
                            <div
                              key={amenity.key}
                              className="flex items-center gap-3 p-3 rounded-sm bg-surface-container-low border border-outline-variant/60"
                            >
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-surface-container-lowest border border-outline-variant/60 text-primary">
                                <Icon className="h-4 w-4" strokeWidth={1.7} />
                              </div>
                              <span className="font-body text-body-sm font-medium text-on-surface">
                                {amenity.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Adjoining Suites */}
            {room.connected_rooms && room.connected_rooms.length > 0 && (
              <div className="bg-surface-container-lowest p-6 sm:p-8 rounded-md border border-outline-variant space-y-4">
                <div className="flex items-center gap-2 text-secondary">
                  <Link2 size={15} />
                  <span className="font-label text-label-md uppercase">
                    Adjoining Suites Available
                  </span>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Traveling with family or a larger group? This suite connects
                  directly with the following neighbouring suite
                  {room.connected_rooms.length > 1 ? "s" : ""}.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {room.connected_rooms.map((conn) => (
                    <div
                      key={conn.id}
                      className="flex flex-col justify-between gap-3 p-4 rounded-sm bg-surface-container-low border border-outline-variant"
                    >
                      <Link
                        href={`/rooms/${conn.slug || conn.id}`}
                        className="flex items-center justify-between group"
                      >
                        <div>
                          <p className="font-body text-title-md text-on-surface group-hover:text-primary">
                            {conn.name}
                          </p>
                          <p className="font-label text-label-sm text-on-surface-variant uppercase">
                            {conn.connection_note}
                            {typeof conn.price_per_night === "number" &&
                            conn.price_per_night > 0
                              ? ` · CA$${conn.price_per_night}/night`
                              : ""}
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 text-secondary group-hover:translate-x-0.5 transition-transform" />
                      </Link>
                      {isBookable && (
                        <button
                          type="button"
                          onClick={() => {
                            addSuiteBundle(
                              [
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
                                  id: conn.id,
                                  slug: conn.slug,
                                  name: conn.name,
                                  category: "Adjoining Suite",
                                  image_url: room.image_url,
                                  price_per_night: conn.price_per_night ?? 0,
                                },
                              ],
                              {
                                checkIn: checkIn || undefined,
                                checkOut: checkOut || undefined,
                              }
                            );
                            router.push("/checkout/group");
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-primary hover:bg-primary-container text-on-primary py-2 px-4 font-label text-label-sm uppercase transition-colors"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          <span>Book Both Adjoining Suites</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Right Column: Sticky Reservation Card */}
          <section className="lg:col-span-5 lg:sticky lg:top-28">
            <div className="bg-surface-container-lowest rounded-md p-6 sm:p-8 border border-outline-variant space-y-6">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-label text-label-sm uppercase text-secondary bg-secondary-container/60 px-2.5 py-1 rounded-sm">
                    {room.category || "Heritage Suite"}
                  </span>
                  {room.view_type && (
                    <span className="font-label text-label-sm uppercase text-on-surface-variant bg-surface-container-low border border-outline-variant px-2.5 py-1 rounded-sm">
                      {room.view_type}
                    </span>
                  )}
                </div>

                <h1 className="font-headline text-display-md-mobile sm:text-display-md text-on-surface">
                  {room.name}
                </h1>
              </div>

              {/* Dynamic 2x2 Suite Specs Grid */}
              <div className="grid grid-cols-2 gap-4 py-5 border-y border-outline-variant">
                <SpecItem icon={Users} title="Occupancy" value={guestSummary} />
                <SpecItem icon={BedDouble} title="Bedding" value={bedSummary} />
                <SpecItem
                  icon={Maximize}
                  title="Suite Area"
                  value={`${room.size_sqft.toLocaleString()} sq ft (${sizeSqm} m²)`}
                />
                <SpecItem icon={Bath} title="Bathroom" value={bathSummary} />
              </div>

              {/* Pricing, Stay Dates Picker & CTA */}
              <div className="space-y-5">
                <div>
                  <p className="font-label text-label-sm text-on-surface-variant uppercase mb-1">
                    Nightly Rate
                  </p>
                  <div className="flex items-baseline gap-2">
                    <span className="font-headline text-display-md text-primary tabular-nums">
                      CA${room.price_per_night}
                    </span>
                    <span className="font-label text-label-md text-on-surface-variant uppercase">
                      CAD / night
                    </span>
                  </div>
                </div>

                {/* Inline Stay Dates Selector + Visual Blocked-Date Calendar */}
                {isBookable && (
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => setCalendarOpen((v) => !v)}
                      className="w-full rounded-sm border border-outline-variant bg-surface-container-low hover:border-primary px-4 py-3 text-left transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Calendar className="h-4 w-4 text-secondary shrink-0" />
                        <div className="min-w-0">
                          <p className="font-label text-[10px] uppercase text-on-surface-variant">
                            Check-In · Check-Out
                          </p>
                          <p className="font-body text-title-md text-on-surface truncate">
                            {checkIn && checkOut
                              ? `${formatShortDisplayDate(checkIn)} – ${formatShortDisplayDate(checkOut)}`
                              : checkIn
                                ? `${formatShortDisplayDate(checkIn)} – Pick check-out`
                                : "Check available dates"}
                          </p>
                        </div>
                      </div>
                      <span className="font-label text-[10px] uppercase text-secondary shrink-0">
                        {calendarOpen ? "Hide" : "Calendar"}
                      </span>
                    </button>

                    {calendarOpen && (
                      <div className="rounded-md border border-outline-variant bg-surface-bright p-4">
                        <AvailabilityDatePicker
                          checkIn={checkIn}
                          checkOut={checkOut}
                          onChange={({ checkIn: nextIn, checkOut: nextOut }) => {
                            setCheckIn(nextIn);
                            setCheckOut(nextOut);
                            if (nextIn && nextOut) {
                              setCalendarOpen(false);
                            }
                          }}
                          blockedRanges={blockedRanges}
                          nightlyRate={room.price_per_night}
                          minNights={room.min_nights}
                          maxNights={room.max_nights}
                          monthsToShow={1}
                        />
                      </div>
                    )}

                    {/* Live Stay Quote / Availability Status */}
                    {checkIn && checkOut && (
                      <div
                        className={`rounded-sm border px-3.5 py-2.5 text-xs ${
                          availabilityChecking
                            ? "bg-surface-container-low border-outline-variant text-on-surface-variant"
                            : dateAvailable
                              ? "bg-surface-container-low border-outline-variant text-primary"
                              : "bg-error-container border-error/30 text-on-error-container"
                        }`}
                      >
                        {availabilityChecking ? (
                          <span className="inline-flex items-center gap-2 font-label text-label-sm uppercase">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Checking live dates...
                          </span>
                        ) : dateAvailable && stayTotalDollars !== null ? (
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-label text-label-sm uppercase">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                              Available · {stayNights}{" "}
                              {stayNights === 1 ? "night" : "nights"}
                            </span>
                            <span className="font-headline text-title-md text-primary tabular-nums">
                              CA${stayTotalDollars.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              <span className="font-label text-[10px] uppercase text-on-surface-variant ml-1">
                                incl. tax
                              </span>
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            <span className="inline-flex items-center gap-1.5 font-body text-body-sm">
                              <AlertTriangle className="h-3.5 w-3.5 text-error shrink-0" />
                              {dateError || "Selected dates are unavailable."}
                            </span>
                            <WaitlistInlineForm
                              roomId={room.id}
                              roomName={room.name}
                              checkIn={checkIn}
                              checkOut={checkOut}
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {room.min_nights > 1 && (
                  <p className="font-body text-body-sm text-on-secondary-container bg-secondary-container/60 border border-secondary/25 rounded-sm px-3.5 py-2.5">
                    Minimum stay of {room.min_nights} nights applies to this
                    suite (up to {room.max_nights} nights online).
                  </p>
                )}

                {isBookable ? (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={Boolean(checkIn && checkOut && dateAvailable === false)}
                      onClick={handleBookingRedirect}
                      className="w-full rounded-full bg-primary hover:bg-primary-container disabled:bg-surface-container-high disabled:text-on-surface-variant disabled:cursor-not-allowed text-on-primary py-3.5 px-6 font-body text-label-lg transition-colors duration-150 flex items-center justify-center gap-2 group"
                    >
                      <span>
                        {checkIn && checkOut && dateAvailable === false
                          ? "Choose Different Dates"
                          : "Reserve This Suite"}
                      </span>
                      <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (isInCart(room.id)) {
                          removeSuite(room.id);
                        } else {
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
                              checkIn: checkIn || undefined,
                              checkOut: checkOut || undefined,
                            }
                          );
                        }
                      }}
                      className={`w-full rounded-full border py-2.5 px-5 font-label text-label-sm uppercase transition-colors flex items-center justify-center gap-2 ${
                        isInCart(room.id)
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-outline-variant bg-surface-container-low hover:border-primary text-on-surface"
                      }`}
                    >
                      {isInCart(room.id) ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>In Multi-Suite Stay Cart</span>
                        </>
                      ) : (
                        <>
                          <Layers className="h-3.5 w-3.5 text-secondary" />
                          <span>Add to Multi-Suite Stay Cart</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled
                      className="w-full rounded-full bg-surface-container-high text-on-surface-variant py-3.5 px-6 font-body text-label-lg cursor-not-allowed"
                    >
                      Temporarily Unavailable
                    </button>
                    <p className="font-body text-body-sm text-on-surface-variant text-center">
                      This suite is currently{" "}
                      {room.status === "out_of_service"
                        ? "undergoing scheduled maintenance"
                        : "in draft preview"}
                      .
                    </p>
                  </div>
                )}

                <div className="space-y-2.5 pt-2 border-t border-outline-variant">
                  <Benefit icon={ShieldCheck} text="Direct Rate Guarantee" />
                  <Benefit
                    icon={CheckCircle2}
                    text="Complimentary cancellation before 24h"
                  />
                  {room.pet_friendly && (
                    <Benefit
                      icon={PawPrint}
                      text="Pet-friendly suite welcome"
                    />
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Verified Guest Reviews */}
        <div className="mt-12">
          <SuiteReviewsSection roomId={room.id} suiteName={room.name} />
        </div>
      </div>
    </div>
  );
}

function SpecItem({
  icon: Icon,
  title,
  value,
}: {
  icon: LucideIcon;
  title: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-surface-container-low border border-outline-variant/60 text-secondary">
        <Icon className="h-4 w-4" strokeWidth={1.8} />
      </div>
      <div className="min-w-0">
        <p className="font-label text-[10px] uppercase text-on-surface-variant">
          {title}
        </p>
        <p className="font-body text-body-sm font-medium text-on-surface leading-snug">
          {value}
        </p>
      </div>
    </div>
  );
}

function PolicyBadge({
  icon: Icon,
  label,
  tone = "neutral",
}: {
  icon: LucideIcon;
  label: string;
  tone?: "neutral" | "secondary" | "primary";
}) {
  const styles =
    tone === "secondary"
      ? "bg-secondary-container/60 text-on-secondary-container border-secondary/25"
      : tone === "primary"
        ? "bg-on-primary-container text-primary border-primary/20"
        : "bg-surface-container-low text-on-surface-variant border-outline-variant";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm border px-3 py-1 font-label text-label-sm uppercase ${styles}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </span>
  );
}

function Benefit({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex items-center gap-2.5 text-on-surface-variant">
      <Icon size={14} className="text-secondary shrink-0" />
      <span className="font-label text-label-sm uppercase">{text}</span>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-surface gap-4">
      <Loader2 className="h-9 w-9 animate-spin text-primary" />
      <p className="font-label text-label-md uppercase text-on-surface-variant">
        Loading Suite Details
      </p>
    </div>
  );
}

function NotFoundState() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-surface px-6 text-center gap-6">
      <h2 className="font-headline text-display-md text-on-surface">
        Suite not found
      </h2>
      <Link
        href="/rooms"
        className="rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-2.5 font-body text-label-lg transition-colors"
      >
        Return to Suites
      </Link>
    </div>
  );
}