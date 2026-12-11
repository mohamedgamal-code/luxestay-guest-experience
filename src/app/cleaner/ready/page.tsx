"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, ShieldAlert, Sparkles } from "lucide-react";

function CleanerReadyContent() {
  const searchParams = useSearchParams();
  const roomId = searchParams.get("roomId") || "";
  const token = searchParams.get("token") || "";

  const [cleanerName, setCleanerName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{
    roomName: string;
    roomNumber: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const missingParams = !roomId || !token;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missingParams) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/housekeeping/cleaner-ready", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomId,
          token,
          cleanerName: cleanerName.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Could not update suite status.");
        return;
      }
      setDone({
        roomName: json.roomName || "Suite",
        roomNumber: json.roomNumber || "",
      });
    } catch {
      setError("Network error updating suite status. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-surface text-on-surface flex items-center justify-center px-4 pt-28 pb-16">
      <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-md p-8 space-y-6">
        <div className="text-center space-y-2 pb-5 border-b border-outline-variant">
          <span className="font-label text-label-sm uppercase text-secondary block">
            Pender &amp; Silk · Housekeeping
          </span>
          <h1 className="font-headline text-headline-md text-primary">
            Suite Turnover Confirmation
          </h1>
        </div>

        {missingParams ? (
          <div className="rounded-sm bg-error-container border border-error/30 p-4 flex items-start gap-3 text-on-error-container font-body text-body-sm">
            <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
            <p>
              This housekeeping link is incomplete or expired. Please open the
              latest turnover email or contact the front desk.
            </p>
          </div>
        ) : done ? (
          <div className="rounded-sm bg-emerald-50 border border-emerald-200 p-5 text-center space-y-3">
            <CheckCircle2 className="h-10 w-10 text-emerald-700 mx-auto" />
            <h2 className="font-headline text-title-lg text-emerald-950">
              Marked Ready for Inspection
            </h2>
            <p className="font-body text-body-sm text-emerald-900">
              <strong>
                {done.roomNumber ? `${done.roomNumber} — ` : ""}
                {done.roomName}
              </strong>{" "}
              has been updated on the front-desk housekeeping board. Thank you!
            </p>
          </div>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-4">
            <p className="font-body text-body-sm text-on-surface-variant">
              Tap below once cleaning is complete to move this suite to{" "}
              <strong className="text-on-surface">Ready for Inspection</strong>{" "}
              on the front-desk board.
            </p>

            <div className="space-y-1.5">
              <label className="font-label text-[10px] uppercase text-on-surface-variant block">
                Your Name (Optional)
              </label>
              <input
                type="text"
                maxLength={80}
                value={cleanerName}
                onChange={(e) => setCleanerName(e.target.value)}
                placeholder="e.g. Mei Lin"
                className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
              />
            </div>

            {error && (
              <p className="rounded-sm bg-error-container border border-error/30 px-3.5 py-2.5 font-body text-body-sm text-on-error-container">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-full bg-primary hover:bg-primary-container text-on-primary font-body text-label-lg inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>Mark Suite Ready for Inspection</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function CleanerReadyPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen w-full flex items-center justify-center bg-surface">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <CleanerReadyContent />
    </Suspense>
  );
}
