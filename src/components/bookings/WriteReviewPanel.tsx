"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Star, CheckCircle2, Loader2 } from "lucide-react";

export default function WriteReviewPanel({
  bookingId,
  guestToken,
  defaultGuestName,
  suiteName,
}: {
  bookingId: string;
  guestToken: string;
  defaultGuestName: string;
  suiteName: string;
}) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [guestLocation, setGuestLocation] = useState("");
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          guestToken,
          guestName: defaultGuestName,
          guestLocation: guestLocation.trim(),
          rating,
          title: title.trim(),
          comment: comment.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Could not submit your review.");
        return;
      }
      setSubmitted(true);
      toast.success("Thank you! Your verified guest review is now live.");
    } catch {
      toast.error("Network error submitting review.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="rounded-sm bg-emerald-50 border border-emerald-200 p-4 flex items-center gap-2.5 text-sm text-emerald-900">
        <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
        <span>
          Thank you for sharing your verified review of {suiteName}!
        </span>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-low hover:border-primary px-5 py-2.5 font-body text-label-lg text-primary transition-colors"
      >
        <Star className="h-4 w-4 text-secondary" />
        Leave a Verified Review
      </button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-md bg-surface-container-low border border-outline-variant p-5 space-y-4"
    >
      <div className="flex items-center justify-between">
        <div>
          <p className="font-label text-[10px] uppercase text-secondary">
            Verified Stay Feedback
          </p>
          <h3 className="font-headline text-title-lg text-on-surface">
            Review {suiteName}
          </h3>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="font-label text-[10px] uppercase text-on-surface-variant hover:text-primary"
        >
          Close
        </button>
      </div>

      <div className="flex items-center gap-2">
        <span className="font-label text-[10px] uppercase text-on-surface-variant mr-1">
          Rating
        </span>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => setRating(star)}
            aria-label={`Rate ${star} out of 5`}
            className="p-0.5"
          >
            <Star
              className={`h-6 w-6 transition-colors ${
                star <= rating
                  ? "fill-secondary text-secondary"
                  : "text-outline-variant hover:text-secondary/60"
              }`}
            />
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="font-label text-[10px] uppercase text-on-surface-variant block">
            Headline *
          </label>
          <input
            type="text"
            required
            minLength={3}
            maxLength={120}
            placeholder="e.g. Peaceful sanctuary in Chinatown"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
          />
        </div>
        <div className="space-y-1">
          <label className="font-label text-[10px] uppercase text-on-surface-variant block">
            Your City (Optional)
          </label>
          <input
            type="text"
            maxLength={80}
            placeholder="e.g. Victoria, BC"
            value={guestLocation}
            onChange={(e) => setGuestLocation(e.target.value)}
            className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
          />
        </div>
      </div>

      <div className="space-y-1">
        <label className="font-label text-[10px] uppercase text-on-surface-variant block">
          Your Review *
        </label>
        <textarea
          rows={3}
          required
          minLength={15}
          maxLength={1500}
          placeholder="What stood out about the suite, service, or neighbourhood?"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="rounded-full bg-primary hover:bg-primary-container text-on-primary px-6 py-2.5 font-body text-label-lg inline-flex items-center gap-2 transition-colors disabled:opacity-50"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
        Publish Verified Review
      </button>
    </form>
  );
}
