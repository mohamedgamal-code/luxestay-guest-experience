/** @format */
"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Accessibility,
  AlertCircle,
  ArrowLeft,
  Home,
  Loader2,
  PawPrint,
  SlidersHorizontal,
  X,
} from "lucide-react";
import RoomCard from "@/components/rooms/RoomCard";
import AvailabilitySearchBar, {
  type AvailabilitySearchValues,
} from "@/components/rooms/AvailabilitySearchBar";
import {
  filterAndSortSuites,
  type SearchableSuiteResult,
  type SuiteSortOption,
} from "@/lib/services/searchUtils";

interface SearchApiResponse {
  currency: string;
  checkIn: string | null;
  checkOut: string | null;
  nights: number;
  dateError: string | null;
  facets: {
    categories: string[];
    viewTypes: string[];
  };
  suites: SearchableSuiteResult[];
}

function RoomsCatalogContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const search = useMemo<AvailabilitySearchValues>(
    () => ({
      checkIn:
        searchParams.get("checkIn") || searchParams.get("checkin") || "",
      checkOut:
        searchParams.get("checkOut") || searchParams.get("checkout") || "",
      adults: Math.max(1, Number(searchParams.get("adults") || 2) || 2),
      children: Math.max(0, Number(searchParams.get("children") || 0) || 0),
    }),
    [searchParams]
  );

  const [category, setCategory] = useState("all");
  const [viewType, setViewType] = useState("all");
  const [petFriendly, setPetFriendly] = useState(false);
  const [accessible, setAccessible] = useState(false);
  const [availableOnly, setAvailableOnly] = useState(false);
  const [sort, setSort] = useState<SuiteSortOption>("recommended");

  const [suites, setSuites] = useState<SearchableSuiteResult[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [viewTypes, setViewTypes] = useState<string[]>([]);
  const [dateError, setDateError] = useState<string | null>(null);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const queryKey = `${search.checkIn}|${search.checkOut}`;
  const loading = fetchedKey !== queryKey && !error;

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams();
    if (search.checkIn) qs.set("checkIn", search.checkIn);
    if (search.checkOut) qs.set("checkOut", search.checkOut);
    const url = qs.toString()
      ? `/api/rooms/search?${qs.toString()}`
      : "/api/rooms/search";

    fetch(url, { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to search suites");
        return res.json() as Promise<SearchApiResponse>;
      })
      .then((json) => {
        if (!active) return;
        setSuites(json.suites ?? []);
        setCategories(json.facets?.categories ?? []);
        setViewTypes(json.facets?.viewTypes ?? []);
        setDateError(json.dateError ?? null);
        setError(null);
        setFetchedKey(queryKey);
      })
      .catch((err) => {
        if (!active) return;
        console.error("Room search error:", err);
        setError("Unable to load our suite collection at this moment.");
        setFetchedKey(queryKey);
      });

    return () => {
      active = false;
    };
  }, [search.checkIn, search.checkOut, queryKey]);

  const handleSearchUpdate = (next: AvailabilitySearchValues) => {
    const qs = new URLSearchParams();
    if (next.checkIn) qs.set("checkIn", next.checkIn);
    if (next.checkOut) qs.set("checkOut", next.checkOut);
    if (next.adults !== 2) qs.set("adults", String(next.adults));
    if (next.children > 0) qs.set("children", String(next.children));
    const query = qs.toString();
    router.replace(query ? `/rooms?${query}` : "/rooms", { scroll: false });
  };

  const hasDateFilter = Boolean(search.checkIn && search.checkOut);

  const visibleSuites = useMemo(
    () =>
      filterAndSortSuites(suites, {
        adults: search.adults,
        children: search.children,
        category,
        viewType,
        petFriendly,
        accessible,
        availableOnly: hasDateFilter ? availableOnly : false,
        sort,
      }),
    [
      suites,
      search.adults,
      search.children,
      category,
      viewType,
      petFriendly,
      accessible,
      hasDateFilter,
      availableOnly,
      sort,
    ]
  );

  const forwardQueryString = useMemo(() => {
    const qs = new URLSearchParams();
    if (search.checkIn) qs.set("checkIn", search.checkIn);
    if (search.checkOut) qs.set("checkOut", search.checkOut);
    if (search.adults !== 2) qs.set("adults", String(search.adults));
    if (search.children > 0) qs.set("children", String(search.children));
    return qs.toString();
  }, [search]);

  const hasActiveFilters =
    category !== "all" ||
    viewType !== "all" ||
    petFriendly ||
    accessible ||
    availableOnly ||
    sort !== "recommended";

  const clearFilters = () => {
    setCategory("all");
    setViewType("all");
    setPetFriendly(false);
    setAccessible(false);
    setAvailableOnly(false);
    setSort("recommended");
  };

  if (error) return <ErrorState message={error} />;

  return (
    <div className="min-h-screen bg-surface text-on-surface pt-28 sm:pt-32 pb-20">
      <div className="max-w-7xl mx-auto px-4 md:px-8 space-y-8">
        {/* Header */}
        <header className="pb-6 border-b border-outline-variant flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <span className="font-label text-label-md text-secondary uppercase block">
              East Pender · Suite Collection
            </span>
            <h1 className="font-headline text-display-lg-mobile md:text-display-lg text-on-surface text-balance">
              Suites &amp; Residences
            </h1>
            <p className="font-body text-body-lg text-on-surface-variant text-pretty">
              Check live dates across our restored 1912 suites, filter by view
              or accessibility, and preview all-in CAD stay totals before
              booking.
            </p>
          </div>

          <div className="flex flex-col md:items-end gap-1 shrink-0">
            <span className="font-headline text-headline-md text-primary tabular-nums">
              {loading
                ? "—"
                : `${visibleSuites.length} ${visibleSuites.length === 1 ? "Suite" : "Suites"}`}
            </span>
            <span className="font-label text-label-sm text-on-surface-variant uppercase">
              {hasDateFilter ? "Matching Your Dates" : "Matching Criteria"}
            </span>
          </div>
        </header>

        {/* Live Availability Search Bar */}
        <AvailabilitySearchBar
          values={search}
          onSearch={handleSearchUpdate}
        />

        {dateError && (
          <div className="rounded-md bg-error-container border border-error/30 px-4 py-3 flex items-center gap-2.5 text-on-error-container font-body text-body-sm">
            <AlertCircle className="h-4 w-4 text-error shrink-0" />
            <span>{dateError}</span>
          </div>
        )}

        {/* Filter & Sort Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-2">
          {/* Category Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCategory("all")}
              className={`rounded-full px-4 py-1.5 font-body text-label-md transition-colors ${
                category === "all"
                  ? "bg-primary text-on-primary"
                  : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary"
              }`}
            >
              All Suites
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-full px-4 py-1.5 font-body text-label-md transition-colors ${
                  category === cat
                    ? "bg-primary text-on-primary"
                    : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Right Filter Toggles & Sort */}
          <div className="flex flex-wrap items-center gap-2">
            {viewTypes.length > 0 && (
              <select
                aria-label="Filter by view"
                value={viewType}
                onChange={(e) => setViewType(e.target.value)}
                className="rounded-full border border-outline-variant bg-surface-container-lowest px-3.5 py-1.5 font-body text-label-md text-on-surface focus:outline-none focus:border-primary"
              >
                <option value="all">Any View</option>
                {viewTypes.map((vt) => (
                  <option key={vt} value={vt}>
                    {vt}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setPetFriendly((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-body text-label-md border transition-colors ${
                petFriendly
                  ? "bg-secondary-container border-secondary/40 text-on-secondary-container"
                  : "bg-surface-container-lowest border-outline-variant text-on-surface-variant hover:border-primary"
              }`}
            >
              <PawPrint className="h-3.5 w-3.5" />
              Pet-Friendly
            </button>

            <button
              type="button"
              onClick={() => setAccessible((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-body text-label-md border transition-colors ${
                accessible
                  ? "bg-on-primary-container border-primary/30 text-primary"
                  : "bg-surface-container-lowest border-outline-variant text-on-surface-variant hover:border-primary"
              }`}
            >
              <Accessibility className="h-3.5 w-3.5" />
              Accessible
            </button>

            {hasDateFilter && (
              <button
                type="button"
                onClick={() => setAvailableOnly((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-body text-label-md border transition-colors ${
                  availableOnly
                    ? "bg-primary border-primary text-on-primary"
                    : "bg-surface-container-lowest border-outline-variant text-on-surface-variant hover:border-primary"
                }`}
              >
                Available Only
              </button>
            )}

            <div className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-3 py-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-secondary" />
              <select
                aria-label="Sort suites"
                value={sort}
                onChange={(e) => setSort(e.target.value as SuiteSortOption)}
                className="bg-transparent font-body text-label-md text-on-surface focus:outline-none"
              >
                <option value="recommended">Recommended</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="size_desc">Largest Suite</option>
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 font-label text-label-sm uppercase text-secondary hover:text-primary px-2"
              >
                <X className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Results Grid */}
        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-4">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className="font-label text-label-md uppercase text-on-surface-variant">
              Checking Live Availability
            </p>
          </div>
        ) : visibleSuites.length === 0 ? (
          <EmptyRoomsState
            hasFilters={hasActiveFilters || hasDateFilter || search.adults > 2 || search.children > 0}
            onReset={() => {
              clearFilters();
              handleSearchUpdate({
                checkIn: "",
                checkOut: "",
                adults: 2,
                children: 0,
              });
            }}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
            {visibleSuites.map((room) => (
              <RoomCard
                key={room.id}
                room={{
                  ...room,
                  category: room.category || "Heritage Suite",
                }}
                queryString={forwardQueryString}
              />
            ))}
          </div>
        )}

        <BottomNavigation show={!loading && visibleSuites.length > 0} />
      </div>
    </div>
  );
}

export default function AllRoomsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex flex-col items-center justify-center bg-surface gap-4">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="font-label text-label-md uppercase text-on-surface-variant">
            Loading Suites
          </p>
        </div>
      }
    >
      <RoomsCatalogContent />
    </Suspense>
  );
}

function ErrorState({ message }: { message: string }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-surface text-center px-6 gap-4">
      <AlertCircle className="h-10 w-10 text-error" />
      <h2 className="font-headline text-headline-md text-on-surface">
        {message}
      </h2>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-2.5 font-body text-label-lg transition-colors"
      >
        Try Again
      </button>
    </div>
  );
}

function EmptyRoomsState({
  hasFilters,
  onReset,
}: {
  hasFilters: boolean;
  onReset: () => void;
}) {
  return (
    <div className="text-center py-16 bg-surface-container-lowest rounded-md border border-outline-variant px-6 space-y-5">
      <h2 className="font-headline text-headline-md text-on-surface">
        {hasFilters
          ? "No suites match your selected dates or filters."
          : "Our suite collection is currently being curated."}
      </h2>
      <p className="font-body text-body-md text-on-surface-variant max-w-md mx-auto">
        {hasFilters
          ? "Try adjusting your stay dates, guest count, or filter toggles to view all available residences."
          : "Check back shortly or contact our concierge for assistance."}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        {hasFilters && (
          <button
            type="button"
            onClick={onReset}
            className="rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-2.5 font-body text-label-lg transition-colors"
          >
            Clear All Filters &amp; Dates
          </button>
        )}
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-low hover:border-primary text-on-surface px-6 py-2.5 font-body text-label-lg transition-colors"
        >
          <Home size={16} /> Return Home
        </Link>
      </div>
    </div>
  );
}

function BottomNavigation({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div className="pt-8 border-t border-outline-variant flex items-center justify-between">
      <Link
        href="/"
        className="inline-flex items-center gap-2 font-label text-label-md uppercase text-on-surface-variant hover:text-primary transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Pender &amp; Silk
      </Link>
      <Link
        href="/guide"
        className="font-label text-label-md uppercase text-secondary hover:text-primary transition-colors"
      >
        Explore Chinatown Guide →
      </Link>
    </div>
  );
}
