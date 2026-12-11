"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Mail,
  CheckCircle2,
  Archive,
  Trash2,
  Inbox,
  Calendar,
  Users,
  Star,
  Eye,
  EyeOff,
  MessageCircle,
  MessageSquareQuote,
  Bell,
  Send,
} from "lucide-react";
import {
  deleteInquiry,
  updateInquiryStatus,
} from "@/lib/services/adminInquiryAction";
import {
  deleteSuiteReview,
  replyToSuiteReview,
  toggleSuiteReviewPublished,
} from "@/lib/services/adminReviewAction";
import {
  deleteWaitlistEntry,
  notifyWaitlistEntryNow,
  updateWaitlistEntryStatus,
} from "@/lib/services/adminWaitlistAction";
import AdminMessagesInbox from "@/components/admin/AdminMessagesInbox";
import type { SuiteReviewRecord } from "@/lib/types/reviews";
import type {
  WaitlistEntryRecord,
  WaitlistStatus,
} from "@/lib/types/operations";
import type {
  BookingThreadSummary,
  MessageTemplateRecord,
} from "@/lib/services/messagingUtils";

export interface GuestInquiryRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  inquiry_type: string;
  preferred_dates: string;
  guest_count: number | null;
  message: string;
  status: "new" | "replied" | "archived";
  admin_notes: string;
  created_at: string;
}

export default function AdminInquiriesClient({
  initialInquiries,
  initialReviews,
  initialWaitlist = [],
  initialMessageThreads = [],
  messageTemplates = [],
  hotelName = "Pender & Silk",
  checkinHour = 14,
  checkoutHour = 12,
}: {
  initialInquiries: GuestInquiryRow[];
  initialReviews: SuiteReviewRecord[];
  initialWaitlist?: WaitlistEntryRecord[];
  initialMessageThreads?: BookingThreadSummary[];
  messageTemplates?: MessageTemplateRecord[];
  hotelName?: string;
  checkinHour?: number;
  checkoutHour?: number;
}) {
  const [section, setSection] = useState<
    "messages" | "inquiries" | "reviews" | "waitlist"
  >(initialMessageThreads.some((t) => t.unreadGuestCount > 0) ? "messages" : "inquiries");
  const [inquiries, setInquiries] =
    useState<GuestInquiryRow[]>(initialInquiries);
  const [reviews, setReviews] = useState<SuiteReviewRecord[]>(initialReviews);
  const [waitlist, setWaitlist] =
    useState<WaitlistEntryRecord[]>(initialWaitlist);
  const [filter, setFilter] = useState<"all" | "new" | "replied" | "archived">(
    "all"
  );
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(initialReviews.map((r) => [r.id, r.owner_reply || ""]))
  );
  const [isPending, startTransition] = useTransition();

  const visibleInquiries = inquiries.filter(
    (inq) => filter === "all" || inq.status === filter
  );
  const newCount = inquiries.filter((i) => i.status === "new").length;
  const activeWaitlistCount = waitlist.filter(
    (w) => w.status === "active"
  ).length;
  const unreadMessagesCount = initialMessageThreads.reduce(
    (sum, t) => sum + t.unreadGuestCount,
    0
  );

  const handleStatus = (
    id: string,
    status: "new" | "replied" | "archived"
  ) => {
    startTransition(async () => {
      const res = await updateInquiryStatus({ id, status });
      if (!res.success) {
        toast.error(res.error || "Could not update inquiry.");
        return;
      }
      setInquiries((prev) =>
        prev.map((i) => (i.id === id ? { ...i, status } : i))
      );
      toast.success(`Inquiry marked ${status}.`);
    });
  };

  const handleDeleteInquiry = (id: string) => {
    startTransition(async () => {
      const res = await deleteInquiry(id);
      if (!res.success) {
        toast.error(res.error || "Could not delete inquiry.");
        return;
      }
      setInquiries((prev) => prev.filter((i) => i.id !== id));
      toast.success("Inquiry deleted.");
    });
  };

  const handleSaveReply = (id: string) => {
    const reply = replyDrafts[id] ?? "";
    startTransition(async () => {
      const res = await replyToSuiteReview({ id, reply });
      if (!res.success) {
        toast.error(res.error || "Could not save reply.");
        return;
      }
      setReviews((prev) =>
        prev.map((r) => (r.id === id ? { ...r, owner_reply: reply } : r))
      );
      toast.success("Hotelier response saved.");
    });
  };

  const handleTogglePublished = (review: SuiteReviewRecord) => {
    const next = !review.is_published;
    startTransition(async () => {
      const res = await toggleSuiteReviewPublished(review.id, next);
      if (!res.success) {
        toast.error(res.error || "Could not update review visibility.");
        return;
      }
      setReviews((prev) =>
        prev.map((r) => (r.id === review.id ? { ...r, is_published: next } : r))
      );
      toast.success(next ? "Review published on suite page." : "Review hidden.");
    });
  };

  const handleDeleteReview = (id: string) => {
    startTransition(async () => {
      const res = await deleteSuiteReview(id);
      if (!res.success) {
        toast.error(res.error || "Could not delete review.");
        return;
      }
      setReviews((prev) => prev.filter((r) => r.id !== id));
      toast.success("Review removed.");
    });
  };

  const handleNotifyWaitlist = (entry: WaitlistEntryRecord) => {
    startTransition(async () => {
      const res = await notifyWaitlistEntryNow(entry.id);
      if (!res.success) {
        toast.error(res.error || "Could not send waitlist alert.");
        return;
      }
      const nowIso = new Date().toISOString();
      setWaitlist((prev) =>
        prev.map((w) =>
          w.id === entry.id
            ? { ...w, status: "notified", notified_at: nowIso }
            : w
        )
      );
      toast.success(
        res.status === "sent"
          ? `Availability alert emailed to ${entry.guest_email}.`
          : `Availability alert logged to Outbox for ${entry.guest_email}.`
      );
    });
  };

  const handleWaitlistStatus = (id: string, status: WaitlistStatus) => {
    startTransition(async () => {
      const res = await updateWaitlistEntryStatus(id, status);
      if (!res.success) {
        toast.error(res.error || "Could not update waitlist entry.");
        return;
      }
      setWaitlist((prev) =>
        prev.map((w) => (w.id === id ? { ...w, status } : w))
      );
      toast.success(`Waitlist entry marked ${status}.`);
    });
  };

  const handleDeleteWaitlist = (id: string) => {
    startTransition(async () => {
      const res = await deleteWaitlistEntry(id);
      if (!res.success) {
        toast.error(res.error || "Could not delete waitlist entry.");
        return;
      }
      setWaitlist((prev) => prev.filter((w) => w.id !== id));
      toast.success("Waitlist entry removed.");
    });
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-outline-variant pb-6">
        <div>
          <p className="font-label text-label-sm uppercase text-secondary mb-1">
            Guest Relations &amp; Demand Signals
          </p>
          <h1 className="font-headline text-display-md-mobile md:text-headline-lg text-on-surface">
            Inquiries, Reviews &amp; Waitlist
          </h1>
          <p className="font-body text-body-md text-on-surface-variant mt-1">
            Respond to concierge inquiries, moderate verified guest reviews, and
            track sold-out date waitlist demand.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSection("messages")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full font-body text-label-lg transition-colors ${
              section === "messages"
                ? "bg-primary text-on-primary"
                : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
            }`}
          >
            <MessageCircle className="h-4 w-4" />
            Guest Messages ({initialMessageThreads.length})
            {unreadMessagesCount > 0 && (
              <span className="ml-0.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-secondary text-on-secondary px-1.5 text-[10px] font-bold">
                {unreadMessagesCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSection("inquiries")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full font-body text-label-lg transition-colors ${
              section === "inquiries"
                ? "bg-primary text-on-primary"
                : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
            }`}
          >
            <Inbox className="h-4 w-4" />
            Inquiries ({inquiries.length})
          </button>
          <button
            type="button"
            onClick={() => setSection("reviews")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full font-body text-label-lg transition-colors ${
              section === "reviews"
                ? "bg-primary text-on-primary"
                : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
            }`}
          >
            <Star className="h-4 w-4" />
            Verified Reviews ({reviews.length})
          </button>
          <button
            type="button"
            onClick={() => setSection("waitlist")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full font-body text-label-lg transition-colors ${
              section === "waitlist"
                ? "bg-primary text-on-primary"
                : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
            }`}
          >
            <Bell className="h-4 w-4" />
            Waitlist ({activeWaitlistCount} Active)
          </button>
        </div>
      </div>

      {section === "messages" && (
        <AdminMessagesInbox
          initialThreads={initialMessageThreads}
          templates={messageTemplates}
          hotelName={hotelName}
          checkinHour={checkinHour}
          checkoutHour={checkoutHour}
        />
      )}

      {section === "inquiries" && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {(["all", "new", "replied", "archived"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-4 py-1.5 rounded-full font-label text-[11px] uppercase transition-colors ${
                  filter === tab
                    ? "bg-primary text-on-primary"
                    : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
                }`}
              >
                {tab}
                {tab === "new" && newCount > 0 ? ` (${newCount})` : ""}
              </button>
            ))}
          </div>

          {visibleInquiries.length === 0 ? (
            <div className="bg-surface-container-lowest rounded-md border border-outline-variant p-12 text-center space-y-3">
              <Inbox className="h-10 w-10 text-outline mx-auto" />
              <p className="font-headline text-title-lg text-on-surface">
                No inquiries in this view
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Submissions from the public /contact form appear here
                automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {visibleInquiries.map((inq) => (
                <article
                  key={inq.id}
                  className="bg-surface-container-lowest rounded-md border border-outline-variant p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-headline text-title-lg text-on-surface">
                          {inq.name}
                        </h2>
                        <span className="font-label text-[10px] uppercase px-2.5 py-0.5 rounded-sm bg-surface-container-low border border-outline-variant text-primary">
                          {inq.inquiry_type.replace(/_/g, " ")}
                        </span>
                        <span
                          className={`font-label text-[10px] uppercase px-2.5 py-0.5 rounded-full border ${
                            inq.status === "new"
                              ? "bg-secondary-container text-on-secondary-container border-secondary/30"
                              : inq.status === "replied"
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                : "bg-surface-container text-on-surface-variant border-outline-variant"
                          }`}
                        >
                          {inq.status}
                        </span>
                      </div>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {inq.email}
                        {inq.phone ? ` · ${inq.phone}` : ""} · Received{" "}
                        {inq.created_at.slice(0, 16).replace("T", " ")}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`mailto:${encodeURIComponent(inq.email)}?subject=${encodeURIComponent(`Re: Your Pender & Silk Inquiry`)}`}
                        onClick={() => {
                          if (inq.status === "new")
                            handleStatus(inq.id, "replied");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-primary hover:bg-primary-container text-on-primary px-4 py-1.5 font-label text-[10px] uppercase transition-colors"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        Reply via Email
                      </a>
                      {inq.status !== "replied" && (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleStatus(inq.id, "replied")}
                          className="inline-flex items-center gap-1 rounded-sm border border-outline-variant bg-surface-container-low hover:border-primary px-3 py-1.5 font-label text-[10px] uppercase text-primary"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                          Mark Replied
                        </button>
                      )}
                      {inq.status !== "archived" && (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleStatus(inq.id, "archived")}
                          className="inline-flex items-center gap-1 rounded-sm border border-outline-variant bg-surface-container-low hover:border-primary px-3 py-1.5 font-label text-[10px] uppercase text-on-surface-variant"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          Archive
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleDeleteInquiry(inq.id)}
                        aria-label="Delete inquiry"
                        className="p-1.5 rounded-sm border border-outline-variant text-on-surface-variant hover:text-error hover:border-error"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {(inq.preferred_dates || inq.guest_count) && (
                    <div className="flex flex-wrap gap-4 font-label text-[11px] text-on-surface-variant">
                      {inq.preferred_dates && (
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-secondary" />
                          Dates: {inq.preferred_dates}
                        </span>
                      )}
                      {inq.guest_count && (
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 text-secondary" />
                          Party / Suites: {inq.guest_count}
                        </span>
                      )}
                    </div>
                  )}

                  <p className="font-body text-body-md text-on-surface bg-surface-container-low rounded-sm border border-outline-variant p-4 whitespace-pre-line">
                    {inq.message}
                  </p>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {section === "reviews" && (
        <div className="space-y-4">
          {reviews.length === 0 ? (
            <div className="bg-surface-container-lowest rounded-md border border-outline-variant p-12 text-center space-y-2">
              <Star className="h-10 w-10 text-outline mx-auto" />
              <p className="font-headline text-title-lg text-on-surface">
                No guest reviews yet
              </p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Verified guests can submit reviews directly from their
                /manage-booking stay portal.
              </p>
            </div>
          ) : (
            reviews.map((rev) => (
              <article
                key={rev.id}
                className={`bg-surface-container-lowest rounded-md border p-6 space-y-4 ${
                  rev.is_published
                    ? "border-outline-variant"
                    : "border-outline-variant/50 opacity-70"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-0.5 text-secondary">
                        {Array.from({ length: 5 }).map((_, idx) => (
                          <Star
                            key={idx}
                            className={`h-3.5 w-3.5 ${
                              idx < rev.rating
                                ? "fill-current text-secondary"
                                : "text-outline-variant"
                            }`}
                          />
                        ))}
                      </div>
                      <span className="font-body text-title-md text-on-surface">
                        {rev.title || "Guest Review"}
                      </span>
                      <span className="font-label text-[10px] uppercase px-2 py-0.5 rounded-sm bg-surface-container-low border border-outline-variant text-primary">
                        {rev.room_name}
                      </span>
                    </div>
                    <p className="font-label text-[11px] uppercase text-on-surface-variant">
                      {rev.guest_name}
                      {rev.guest_location ? ` · ${rev.guest_location}` : ""}
                      {rev.stay_date ? ` · Stayed ${rev.stay_date}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleTogglePublished(rev)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-label text-[10px] uppercase border transition-colors ${
                        rev.is_published
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                          : "border-outline-variant bg-surface-container-low text-on-surface-variant"
                      }`}
                    >
                      {rev.is_published ? (
                        <Eye className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" />
                      )}
                      {rev.is_published ? "Published" : "Hidden"}
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleDeleteReview(rev.id)}
                      aria-label="Delete review"
                      className="p-1.5 rounded-sm border border-outline-variant text-on-surface-variant hover:text-error hover:border-error"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <p className="font-body text-body-md text-on-surface">
                  &ldquo;{rev.comment}&rdquo;
                </p>

                <div className="pt-3 border-t border-outline-variant/60 flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    placeholder="Write an official hotelier response..."
                    value={replyDrafts[rev.id] ?? ""}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({
                        ...prev,
                        [rev.id]: e.target.value,
                      }))
                    }
                    className="flex-1 rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSaveReply(rev.id)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2 font-label text-[10px] uppercase transition-colors"
                  >
                    <MessageSquareQuote className="h-3.5 w-3.5" />
                    Save Reply
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {section === "waitlist" && (
        <div className="space-y-4">
          {waitlist.length === 0 ? (
            <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-12 text-center font-body text-body-md text-on-surface-variant">
              No waitlist requests yet. When guests encounter sold-out dates on
              a suite or checkout page, they can join the priority waitlist and
              are auto-notified in FIFO order if those dates open up.
            </div>
          ) : (
            waitlist.map((entry) => (
              <article
                key={entry.id}
                className="rounded-md bg-surface-container-lowest border border-outline-variant p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-label text-[10px] uppercase px-2.5 py-0.5 rounded-full ${
                        entry.status === "active"
                          ? "bg-secondary text-on-secondary"
                          : entry.status === "notified"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-surface-container text-on-surface-variant"
                      }`}
                    >
                      {entry.status}
                    </span>
                    <span className="font-headline text-title-md text-on-surface">
                      {entry.room_name || "Boutique Suite"}
                    </span>
                    <span className="font-label text-[11px] uppercase text-primary tabular-nums bg-surface-container-low border border-outline-variant px-2.5 py-0.5 rounded-sm">
                      {entry.check_in} → {entry.check_out}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    <strong className="text-on-surface">
                      {entry.guest_name}
                    </strong>{" "}
                    · {entry.guest_email} · Joined{" "}
                    {new Date(entry.created_at).toLocaleDateString("en-CA")}
                    {entry.notified_at
                      ? ` · Notified ${new Date(entry.notified_at).toLocaleDateString("en-CA")}`
                      : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {entry.status === "active" && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleNotifyWaitlist(entry)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-primary hover:bg-primary-container text-on-primary px-4 py-1.5 font-label text-[10px] uppercase transition-colors disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Notify Now
                    </button>
                  )}
                  {entry.status === "active" && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleWaitlistStatus(entry.id, "expired")}
                      className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low hover:border-primary px-3.5 py-1.5 font-label text-[10px] uppercase text-on-surface transition-colors"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      Expire
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleDeleteWaitlist(entry.id)}
                    className="inline-flex items-center gap-1 rounded-full border border-error/30 bg-error-container/40 hover:bg-error-container px-3 py-1.5 font-label text-[10px] uppercase text-on-error-container transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      )}
    </div>
  );
}
