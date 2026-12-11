"use client";

import { useEffect, useState } from "react";
import { Star, ShieldCheck, MessageSquareQuote } from "lucide-react";
import type { SuiteReviewRecord } from "@/lib/types/reviews";

export default function SuiteReviewsSection({
  roomId,
  suiteName,
}: {
  roomId: string;
  suiteName: string;
}) {
  const [reviews, setReviews] = useState<SuiteReviewRecord[]>([]);
  const [averageRating, setAverageRating] = useState(0);
  const [reviewCount, setReviewCount] = useState(0);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/reviews?roomId=${encodeURIComponent(roomId)}`)
      .then((r) => r.json())
      .then((json) => {
        if (!active) return;
        setReviews((json.reviews ?? []) as SuiteReviewRecord[]);
        setAverageRating(Number(json.averageRating ?? 0));
        setReviewCount(Number(json.reviewCount ?? 0));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [roomId]);

  if (!loaded || reviewCount === 0) return null;

  return (
    <section
      aria-label="Verified guest reviews"
      className="bg-surface-container-lowest rounded-md border border-outline-variant p-6 md:p-8 space-y-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-outline-variant pb-5">
        <div>
          <p className="font-label text-[10px] uppercase text-secondary">
            Verified Guest Impressions
          </p>
          <h2 className="font-headline text-headline-md text-on-surface mt-1">
            Stays in {suiteName}
          </h2>
        </div>

        <div className="flex items-center gap-3 rounded-sm bg-surface-container-low border border-outline-variant px-4 py-2.5">
          <div className="flex items-center gap-1 text-secondary">
            <Star className="h-4 w-4 fill-current" />
            <span className="font-headline text-title-lg text-primary tabular-nums">
              {averageRating.toFixed(1)}
            </span>
          </div>
          <span className="font-label text-[11px] uppercase text-on-surface-variant">
            {reviewCount} Verified {reviewCount === 1 ? "Stay" : "Stays"}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {reviews.map((rev) => (
          <article
            key={rev.id}
            className="rounded-sm bg-surface-bright border border-outline-variant p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-0.5 text-secondary">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      className={`h-3.5 w-3.5 ${
                        i < rev.rating
                          ? "fill-current text-secondary"
                          : "text-outline-variant"
                      }`}
                    />
                  ))}
                </div>
                {rev.is_verified && (
                  <span className="inline-flex items-center gap-1 font-label text-[10px] uppercase text-emerald-700">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Verified Stay
                  </span>
                )}
              </div>

              {rev.title && (
                <h3 className="font-body text-title-md text-on-surface">
                  {rev.title}
                </h3>
              )}
              <p className="font-body text-body-sm text-on-surface-variant leading-relaxed">
                &ldquo;{rev.comment}&rdquo;
              </p>

              {rev.owner_reply && (
                <div className="mt-3 rounded-sm bg-surface-container-low border-l-2 border-secondary p-3 space-y-1">
                  <p className="font-label text-[10px] uppercase text-secondary flex items-center gap-1">
                    <MessageSquareQuote className="h-3 w-3" />
                    Response from Pender &amp; Silk
                  </p>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {rev.owner_reply}
                  </p>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-outline-variant/60 flex items-center justify-between gap-2 font-label text-[10px] uppercase text-on-surface-variant">
              <span className="text-primary font-semibold">
                {rev.guest_name}
                {rev.guest_location ? ` · ${rev.guest_location}` : ""}
              </span>
              {rev.stay_date && <span>Stayed {rev.stay_date}</span>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
