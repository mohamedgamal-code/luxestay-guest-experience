"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import type { BookingMessageRecord } from "@/lib/services/messagingUtils";

export default function BookingMessagesPanel({
  bookingId,
  guestToken,
  hotelName,
}: {
  bookingId: string;
  guestToken?: string;
  hotelName: string;
}) {
  const [messages, setMessages] = useState<BookingMessageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const fetchThread = useCallback(async (): Promise<BookingMessageRecord[] | null> => {
    const qs = new URLSearchParams({ bookingId });
    if (guestToken) qs.set("token", guestToken);
    const res = await fetch(`/api/bookings/messages?${qs.toString()}`, {
      cache: "no-store",
    });
    const json = await res.json();
    if (res.ok && json.success) {
      return (json.messages ?? []) as BookingMessageRecord[];
    }
    return null;
  }, [bookingId, guestToken]);

  useEffect(() => {
    let active = true;
    fetchThread()
      .then((list) => {
        if (!active) return;
        if (list) setMessages(list);
      })
      .catch(() => {
        // Non-blocking
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchThread]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const list = await fetchThread();
      if (list) setMessages(list);
    } catch {
      // Non-blocking
    } finally {
      setRefreshing(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;

    setSending(true);
    try {
      const res = await fetch("/api/bookings/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId,
          guestToken,
          body: trimmed,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Could not send message.");
        return;
      }
      setMessages((prev) => [...prev, json.message as BookingMessageRecord]);
      setDraft("");
      toast.success("Message sent to concierge.");
    } catch {
      toast.error("Unable to send message right now.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="rounded-md border border-outline-variant bg-surface-container-lowest p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-0.5">
          <p className="font-label text-label-sm uppercase text-secondary flex items-center gap-1.5">
            <MessageCircle className="h-3.5 w-3.5" />
            Concierge Messages
          </p>
          <p className="font-body text-body-sm text-on-surface-variant">
            Message the {hotelName} front desk directly about early check-in,
            valet, or stay requests.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant hover:border-primary px-3 py-1.5 font-label text-[10px] uppercase text-on-surface-variant hover:text-primary transition-colors"
        >
          <RefreshCw
            className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`}
          />
          Refresh
        </button>
      </div>

      {/* Thread History */}
      <div className="max-h-72 overflow-y-auto rounded-sm border border-outline-variant bg-surface p-4 space-y-3">
        {loading ? (
          <div className="flex items-center justify-center py-8 gap-2 text-on-surface-variant text-xs">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading conversation...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="text-center py-6 space-y-1.5">
            <Sparkles className="h-5 w-5 text-secondary mx-auto opacity-80" />
            <p className="font-body text-body-sm text-on-surface-variant">
              No messages yet. Say hello to our concierge team below!
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isGuest = msg.sender_role === "guest";
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  isGuest ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-md px-3.5 py-2.5 text-sm leading-relaxed ${
                    isGuest
                      ? "bg-primary text-on-primary"
                      : "bg-surface-container-low border border-outline-variant text-on-surface"
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.body}</p>
                </div>
                <span className="mt-1 font-label text-[10px] uppercase text-on-surface-variant">
                  {isGuest ? "You" : msg.sender_name || "Concierge"} ·{" "}
                  {new Date(msg.created_at).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            );
          })
        )}
      </div>

      {/* Composer */}
      <form onSubmit={handleSend} className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask about early check-in, valet parking, dining, or suite prep..."
          maxLength={2000}
          className="flex-1 rounded-full border border-outline-variant bg-surface px-4 py-2.5 font-body text-body-sm text-on-surface outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="inline-flex items-center gap-1.5 rounded-full bg-primary hover:bg-primary-container disabled:opacity-50 text-on-primary px-5 py-2.5 font-body text-label-md transition-colors shrink-0"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
          <span>Send</span>
        </button>
      </form>
    </section>
  );
}
