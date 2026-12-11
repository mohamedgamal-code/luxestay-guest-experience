import type { SuiteRecord } from "@/lib/types/rooms";
import RoomCard from "@/components/rooms/RoomCard";
import { ArrowRight } from "lucide-react";
import Link from "next/link";

interface FeaturedRoomsProps {
  rooms: SuiteRecord[];
}

export default function FeaturedRooms({ rooms }: FeaturedRoomsProps) {
  if (rooms.length === 0) return null;

  return (
    <section className="py-16 md:py-20 bg-surface-container-low border-y border-outline-variant">
      <div className="max-w-7xl mx-auto px-4 md:px-8 flex flex-col gap-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="flex flex-col gap-2 max-w-xl">
            <span className="font-label text-label-md text-secondary uppercase">
              Curated Residences
            </span>
            <h2 className="font-headline text-display-md-mobile md:text-display-md text-on-surface text-balance">
              Featured Suites
            </h2>
            <p className="font-body text-body-md text-on-surface-variant text-pretty">
              Timber-framed rooms with generous natural light, bespoke stone
              baths, and quiet views over East Pender and the North Shore peaks.
            </p>
          </div>

          <Link
            href="/rooms"
            className="inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-2.5 font-body text-label-lg transition-colors duration-150 self-start md:self-auto"
          >
            <span>View All Suites</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Rooms Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
          {rooms.map((room) => (
            <RoomCard key={room.id} room={room} />
          ))}
        </div>
      </div>
    </section>
  );
}