"use client";

import { useState } from "react";
import { Bell, CheckCircle2, Loader2 } from "lucide-react";

export default function WaitlistInlineForm({
  roomId,
  roomName,
  checkIn,
  checkOut,
  defaultName = "",
  defaultEmail = "",
}: {
  roomId: string;
  roomName: string;
  checkIn: string;
  checkOut: string;
  defaultName?: string;
  defaultEmail?: string;
}) {
  const [open, setOpen] = useState(false);
  const [guestName, setGuestName] = useState(defaultName);
  const [guestEmail, setGuestEmail] = useState(defaultEmail);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState<string | null>(null);

  if (!checkIn || !checkOut) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId,
          guestName,
          guestEmail,
          checkIn: checkIn.slice(0, 10),
          checkOut: checkOut.slice(0, 10),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Could not join waitlist right now.");
        return;
      }
      setJoined(
        json.alreadySubscribed
          ? `You're already on the priority waitlist for ${roomName} (${checkIn.slice(0, 10)} → ${checkOut.slice(0, 10)}).`
          : `You're on the priority waitlist! We'll email ${guestEmail.trim()} the moment ${roomName} opens up for ${checkIn.slice(0, 10)} → ${checkOut.slice(0, 10)}.`
      );
    } catch {
      setError("Network error joining waitlist. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (joined) {
    return (
      <div className="rounded-sm bg-emerald-50 border border-emerald-200 px-3.5 py-3 flex items-start gap-2.5 text-emerald-900 font-body text-xs">
        <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
        <span>{joined}</span>
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-secondary/40 bg-secondary-container/40 hover:bg-secondary hover:text-on-secondary text-secondary px-4 py-2 font-body text-xs font-semibold transition-colors"
      >
        <Bell className="h-3.5 w-3.5" />
        <span>Notify Me If These Dates Open Up</span>
      </button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-sm bg-surface-container-low border border-outline-variant p-3.5 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-label text-[10px] uppercase text-secondary flex items-center gap-1.5">
          <Bell className="h-3 w-3" />
          Priority Waitlist · {checkIn.slice(0, 10)} → {checkOut.slice(0, 10)}
        </span>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="font-label text-[10px] uppercase text-on-surface-variant hover:text-primary"
        >
          Cancel
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input
          type="text"
          required
          minLength={2}
          maxLength={100}
          placeholder="Your name"
          value={guestName}
          onChange={(e) => setGuestName(e.target.value)}
          className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-xs text-on-surface focus:outline-none focus:border-primary"
        />
        <input
          type="email"
          required
          maxLength={160}
          placeholder="Email for instant alert"
          value={guestEmail}
          onChange={(e) => setGuestEmail(e.target.value)}
          className="w-full rounded-sm border border-outline-variant bg-surface-container-lowest px-3 py-2 font-body text-xs text-on-surface focus:outline-none focus:border-primary"
        />
      </div>

      {error && (
        <p className="font-body text-xs text-error">{error}</p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-full bg-secondary hover:bg-accent text-on-secondary py-2 px-4 font-body text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
      >
        {submitting ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Bell className="h-3.5 w-3.5" />
        )}
        <span>Join Priority Waitlist</span>
      </button>
    </form>
  );
}
