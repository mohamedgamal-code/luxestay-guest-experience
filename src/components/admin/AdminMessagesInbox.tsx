"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  Calendar,
  Loader2,
  MessageCircle,
  Send,
  Sparkles,
  User,
} from "lucide-react";
import {
  markBookingThreadRead,
  sendAdminBookingMessage,
} from "@/lib/services/adminMessageAction";
import {
  renderMessageTemplate,
  type BookingMessageRecord,
  type BookingThreadSummary,
  type MessageTemplateRecord,
} from "@/lib/services/messagingUtils";

export default function AdminMessagesInbox({
  initialThreads,
  templates,
  hotelName,
  checkinHour,
  checkoutHour,
}: {
  initialThreads: BookingThreadSummary[];
  templates: MessageTemplateRecord[];
  hotelName: string;
  checkinHour: number;
  checkoutHour: number;
}) {
  const [threads, setThreads] =
    useState<BookingThreadSummary[]>(initialThreads);
  const [selectedBookingId, setSelectedBookingId] = useState<string>(
    initialThreads[0]?.booking.id ?? ""
  );
  const [replyBody, setReplyBody] = useState("");
  const [isPending, startTransition] = useTransition();

  const activeThread = useMemo(
    () => threads.find((t) => t.booking.id === selectedBookingId) ?? threads[0],
    [threads, selectedBookingId]
  );

  const handleSelectThread = (thread: BookingThreadSummary) => {
    setSelectedBookingId(thread.booking.id);
    if (thread.unreadGuestCount > 0) {
      setThreads((prev) =>
        prev.map((t) =>
          t.booking.id === thread.booking.id
            ? {
                ...t,
                unreadGuestCount: 0,
                messages: t.messages.map((m) =>
                  m.sender_role === "guest" && !m.read_at
                    ? { ...m, read_at: new Date().toISOString() }
                    : m
                ),
              }
            : t
        )
      );
      void markBookingThreadRead(thread.booking.id);
    }
  };

  const handleApplyTemplate = (tpl: MessageTemplateRecord) => {
    if (!activeThread) return;
    const text = renderMessageTemplate(tpl.body_template, {
      guestName: activeThread.booking.guest_name,
      roomName: activeThread.booking.room_name,
      checkIn: activeThread.booking.check_in,
      checkOut: activeThread.booking.check_out,
      confirmationCode: activeThread.booking.confirmation_code,
      hotelName,
      checkinHour,
      checkoutHour,
    });
    setReplyBody(text);
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !replyBody.trim()) return;
    const bookingId = activeThread.booking.id;
    const body = replyBody.trim();

    startTransition(async () => {
      const res = await sendAdminBookingMessage({ bookingId, body });
      if (!res.success || !res.message) {
        toast.error(res.error || "Could not send reply.");
        return;
      }
      const sentMsg: BookingMessageRecord = res.message;
      setThreads((prev) =>
        prev.map((t) =>
          t.booking.id === bookingId
            ? {
                ...t,
                unreadGuestCount: 0,
                lastMessageAt: sentMsg.created_at,
                lastMessagePreview: sentMsg.body.slice(0, 140),
                messages: [...t.messages, sentMsg],
              }
            : t
        )
      );
      setReplyBody("");
      toast.success("Reply sent & guest notified by email.");
    });
  };

  if (threads.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center space-y-2">
        <MessageCircle className="h-10 w-10 text-slate-300 mx-auto" />
        <h3 className="text-base font-bold text-slate-800">
          No Reservation Messages Yet
        </h3>
        <p className="text-sm text-slate-500 max-w-md mx-auto">
          When guests message the concierge from their reservation portal—or when
          scheduled T-24h / mid-stay / checkout messages are dispatched—threads
          will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Thread List */}
      <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
        {threads.map((thread) => {
          const isSelected = activeThread?.booking.id === thread.booking.id;
          return (
            <button
              key={thread.booking.id}
              type="button"
              onClick={() => handleSelectThread(thread)}
              className={`w-full text-left p-4 transition-colors ${
                isSelected ? "bg-amber-50/70" : "hover:bg-slate-50"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-sm text-slate-900 truncate">
                    {thread.booking.guest_name || thread.booking.guest_email}
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    {thread.booking.room_name} · {thread.booking.confirmation_code}
                  </p>
                </div>
                {thread.unreadGuestCount > 0 && (
                  <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-600 px-1.5 text-[10px] font-bold text-white">
                    {thread.unreadGuestCount}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-slate-600 line-clamp-2">
                {thread.lastMessagePreview}
              </p>
            </button>
          );
        })}
      </div>

      {/* Active Conversation */}
      {activeThread && (
        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col">
          {/* Header */}
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-amber-600" />
                <span className="font-bold text-slate-900">
                  {activeThread.booking.guest_name}
                </span>
                <span className="text-xs font-mono text-slate-500">
                  ({activeThread.booking.confirmation_code})
                </span>
              </div>
              <p className="text-xs text-slate-500 flex items-center gap-2">
                <span>{activeThread.booking.room_name}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  {activeThread.booking.check_in} → {activeThread.booking.check_out}
                </span>
              </p>
            </div>
            <span className="rounded-full bg-slate-200 px-2.5 py-1 text-[10px] font-bold uppercase text-slate-700">
              {activeThread.booking.status}
            </span>
          </div>

          {/* Messages */}
          <div className="p-5 space-y-3 max-h-[380px] overflow-y-auto bg-white">
            {activeThread.messages.map((msg) => {
              const isStaff = msg.sender_role !== "guest";
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    isStaff ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`max-w-[82%] rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                      isStaff
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-900"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.body}</p>
                  </div>
                  <span className="mt-1 text-[10px] text-slate-400">
                    {msg.sender_name || (isStaff ? "Concierge" : "Guest")}
                    {msg.template_slug ? " · Auto" : ""} ·{" "}
                    {new Date(msg.created_at).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Quick-Reply Templates + Composer */}
          <div className="border-t border-slate-200 bg-slate-50 p-4 space-y-3">
            {templates.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                  <Sparkles className="h-3 w-3 text-amber-600" />
                  Quick Replies:
                </span>
                {templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleApplyTemplate(tpl)}
                    className="rounded-full border border-slate-300 bg-white hover:border-amber-500 hover:text-amber-700 px-3 py-1 text-[11px] font-semibold text-slate-700 transition-colors"
                  >
                    {tpl.title}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={handleSendReply} className="flex gap-2">
              <textarea
                rows={2}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write a concierge reply (also emailed to the guest)..."
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-amber-500"
              />
              <button
                type="submit"
                disabled={isPending || !replyBody.trim()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white px-5 py-2 text-xs font-bold uppercase tracking-wider shrink-0"
              >
                {isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Send
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
