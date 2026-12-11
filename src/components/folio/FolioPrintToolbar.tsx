"use client";

import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";

interface FolioPrintToolbarProps {
  backHref: string;
  backLabel: string;
  folioNumber: string;
}

export default function FolioPrintToolbar({
  backHref,
  backLabel,
  folioNumber,
}: FolioPrintToolbarProps) {
  return (
    <div className="print-hidden max-w-4xl mx-auto mb-6 flex flex-wrap items-center justify-between gap-3">
      <Link
        href={backHref}
        className="inline-flex items-center gap-2 font-label text-label-sm uppercase text-on-surface-variant hover:text-primary transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        {backLabel}
      </Link>

      <div className="flex items-center gap-3">
        <span className="font-label text-label-sm uppercase text-on-surface-variant hidden sm:inline">
          {folioNumber}
        </span>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2.5 font-body text-label-lg transition-colors"
        >
          <Printer className="h-4 w-4" />
          Print / Save PDF
        </button>
      </div>
    </div>
  );
}
