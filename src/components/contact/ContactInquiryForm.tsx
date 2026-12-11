"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Send } from "lucide-react";

const INQUIRY_TYPES = [
  { value: "concierge", label: "Concierge & Stay Question" },
  { value: "group_block", label: "Group Room Block (4+ Suites)" },
  { value: "private_event", label: "Private Event / Mezzanine Salon" },
  { value: "general", label: "General Inquiry" },
  { value: "press", label: "Press & Partnerships" },
] as const;

export default function ContactInquiryForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [inquiryType, setInquiryType] = useState<string>("concierge");
  const [preferredDates, setPreferredDates] = useState("");
  const [guestCount, setGuestCount] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          inquiry_type: inquiryType,
          preferred_dates: preferredDates.trim(),
          guest_count: guestCount ? Number(guestCount) : null,
          message: message.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Could not submit your inquiry.");
        return;
      }
      setSubmitted(true);
      toast.success("Inquiry received! Our concierge team will respond shortly.");
    } catch {
      toast.error("Network error sending inquiry. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="bg-surface-container-lowest rounded-md border border-outline-variant p-8 text-center space-y-4">
        <div className="h-14 w-14 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 mx-auto flex items-center justify-center">
          <CheckCircle2 size={28} />
        </div>
        <h2 className="font-headline text-headline-md text-on-surface">
          Message Received
        </h2>
        <p className="font-body text-body-md text-on-surface-variant max-w-md mx-auto">
          Thank you, {name}. Our front desk and events team has logged your note
          and will reply to <strong>{email}</strong> promptly.
        </p>
        <button
          type="button"
          onClick={() => {
            setSubmitted(false);
            setMessage("");
            setPreferredDates("");
            setGuestCount("");
          }}
          className="inline-flex items-center justify-center rounded-full border border-outline-variant bg-surface-container-low hover:border-primary px-6 py-2.5 font-body text-label-lg text-on-surface transition-colors"
        >
          Send Another Inquiry
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-surface-container-lowest rounded-md border border-outline-variant p-6 md:p-8 space-y-5"
    >
      <div>
        <p className="font-label text-[10px] uppercase text-secondary">
          Direct Concierge &amp; Group Desk
        </p>
        <h2 className="font-headline text-headline-md text-on-surface mt-1">
          Send an Inquiry
        </h2>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label
            htmlFor="inq-name"
            className="font-label text-[10px] uppercase text-on-surface-variant block"
          >
            Your Name *
          </label>
          <input
            id="inq-name"
            type="text"
            required
            placeholder="e.g. Jordan Chen"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="inq-email"
            className="font-label text-[10px] uppercase text-on-surface-variant block"
          >
            Email Address *
          </label>
          <input
            id="inq-email"
            type="email"
            required
            placeholder="you@example.ca"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="inq-phone"
            className="font-label text-[10px] uppercase text-on-surface-variant block"
          >
            Phone (Optional)
          </label>
          <input
            id="inq-phone"
            type="tel"
            placeholder="+1 604 555 0199"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="inq-type"
            className="font-label text-[10px] uppercase text-on-surface-variant block"
          >
            Topic
          </label>
          <select
            id="inq-type"
            value={inquiryType}
            onChange={(e) => setInquiryType(e.target.value)}
            className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
          >
            {INQUIRY_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="inq-dates"
            className="font-label text-[10px] uppercase text-on-surface-variant block"
          >
            Preferred Dates (Optional)
          </label>
          <input
            id="inq-dates"
            type="text"
            placeholder="e.g. Oct 12–15, 2026"
            value={preferredDates}
            onChange={(e) => setPreferredDates(e.target.value)}
            className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="inq-guests"
            className="font-label text-[10px] uppercase text-on-surface-variant block"
          >
            Estimated Guests / Suites
          </label>
          <input
            id="inq-guests"
            type="number"
            min={1}
            max={200}
            placeholder="e.g. 12"
            value={guestCount}
            onChange={(e) => setGuestCount(e.target.value)}
            className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="inq-message"
          className="font-label text-[10px] uppercase text-on-surface-variant block"
        >
          Message *
        </label>
        <textarea
          id="inq-message"
          rows={5}
          required
          minLength={10}
          maxLength={2000}
          placeholder="Tell us about your stay dates, adjoining suite needs, private dinner, or concierge request..."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2.5 font-body text-body-md text-on-surface focus:outline-none focus:border-primary"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-7 py-3 font-body text-label-lg transition-colors disabled:opacity-50"
      >
        {submitting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Send className="h-4 w-4" />
        )}
        {submitting ? "Sending..." : "Submit Inquiry"}
      </button>
    </form>
  );
}
