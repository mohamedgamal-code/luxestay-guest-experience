"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Mail,
  RefreshCw,
  Send,
  FileText,
  UserCheck,
  Loader2,
  Wrench,
  Bell,
} from "lucide-react";
import {
  bulkMarkDeparturesDirty,
  notifyCleanerForRoom,
  triggerBookingEmail,
  triggerDailyHousekeepingDigest,
  updateRoomHousekeeping,
} from "@/lib/services/adminHousekeepingAction";
import { formatPreCheckinChips } from "@/lib/services/preCheckinUtils";
import type {
  EmailLogRecord,
  HousekeepingBoardItem,
  HousekeepingBoardSummary,
  HousekeepingStatus,
} from "@/lib/types/operations";

interface AdminHousekeepingClientProps {
  todayStr: string;
  timezone: string;
  initialItems: HousekeepingBoardItem[];
  initialSummary: HousekeepingBoardSummary;
  initialEmailLogs: EmailLogRecord[];
  emailProvider: "outbox_only" | "resend";
  housekeepingNotifyEmails?: string;
}

type FilterKey =
  | "all"
  | "priority"
  | "dirty"
  | "inspecting"
  | "clean"
  | "out_of_service";

const STATUS_META: Record<
  HousekeepingStatus,
  { label: string; pillClass: string }
> = {
  clean: {
    label: "Clean & Ready",
    pillClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  dirty: {
    label: "Dirty / Turnover",
    pillClass: "bg-error-container text-on-error-container border-error/30",
  },
  in_progress: {
    label: "Cleaning In Progress",
    pillClass:
      "bg-secondary-container text-on-secondary-container border-secondary/30",
  },
  inspecting: {
    label: "Ready for Inspection",
    pillClass:
      "bg-on-primary-container text-primary border-primary/20",
  },
  out_of_service: {
    label: "Out of Service",
    pillClass:
      "bg-surface-container-high text-on-surface-variant border-outline-variant",
  },
};

const MOVEMENT_BADGES: Record<
  HousekeepingBoardItem["movement"],
  { label: string; className: string }
> = {
  back_to_back_turnover: {
    label: "Back-to-Back Turnover",
    className: "bg-secondary text-on-secondary",
  },
  arriving_today: {
    label: "Arriving Today",
    className: "bg-primary text-on-primary",
  },
  departing_today: {
    label: "Departing Today",
    className: "bg-secondary-container text-on-secondary-container",
  },
  in_house: {
    label: "In-House Stayover",
    className: "bg-surface-container text-on-surface",
  },
  vacant: {
    label: "Vacant",
    className: "bg-surface-container-low text-on-surface-variant",
  },
};

export default function AdminHousekeepingClient({
  todayStr,
  timezone,
  initialItems,
  initialSummary,
  initialEmailLogs,
  emailProvider,
  housekeepingNotifyEmails = "",
}: AdminHousekeepingClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<HousekeepingBoardItem[]>(initialItems);
  const [filter, setFilter] = useState<FilterKey>("all");
  const [isPending, startTransition] = useTransition();
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [notifyingRoomId, setNotifyingRoomId] = useState<string | null>(null);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [sendingBookingId, setSendingBookingId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<
    Record<
      string,
      { assignedTo: string; assignedCleanerEmail: string; notes: string }
    >
  >(() =>
    Object.fromEntries(
      initialItems.map((item) => [
        item.roomId,
        {
          assignedTo: item.assignedTo,
          assignedCleanerEmail: item.assignedCleanerEmail,
          notes: item.housekeepingNotes,
        },
      ])
    )
  );

  const summary = useMemo<HousekeepingBoardSummary>(
    () => ({
      ...initialSummary,
      cleanCount: items.filter((i) => i.housekeepingStatus === "clean").length,
      dirtyCount: items.filter((i) => i.housekeepingStatus === "dirty").length,
      inProgressCount: items.filter(
        (i) => i.housekeepingStatus === "in_progress"
      ).length,
      inspectingCount: items.filter(
        (i) => i.housekeepingStatus === "inspecting"
      ).length,
      outOfServiceCount: items.filter(
        (i) => i.housekeepingStatus === "out_of_service"
      ).length,
      arrivalsAtRisk: items.filter(
        (i) =>
          Boolean(i.arrivingGuest) &&
          i.arrivingGuest?.status !== "checked_in" &&
          i.housekeepingStatus !== "clean"
      ).length,
    }),
    [items, initialSummary]
  );

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (filter === "priority") {
        return (
          item.movement === "back_to_back_turnover" ||
          item.movement === "arriving_today" ||
          item.movement === "departing_today"
        );
      }
      if (filter === "dirty") {
        return (
          item.housekeepingStatus === "dirty" ||
          item.housekeepingStatus === "in_progress"
        );
      }
      if (filter === "inspecting") {
        return item.housekeepingStatus === "inspecting";
      }
      if (filter === "clean") {
        return item.housekeepingStatus === "clean";
      }
      if (filter === "out_of_service") {
        return item.housekeepingStatus === "out_of_service";
      }
      return true;
    });
  }, [items, filter]);

  const departingCleanIds = useMemo(
    () =>
      items
        .filter(
          (i) =>
            (i.movement === "departing_today" ||
              i.movement === "back_to_back_turnover") &&
            i.housekeepingStatus === "clean"
        )
        .map((i) => i.roomId),
    [items]
  );

  const handleSaveRoom = (
    roomId: string,
    nextStatus: HousekeepingStatus,
    overrideDraft?: {
      assignedTo: string;
      assignedCleanerEmail: string;
      notes: string;
    }
  ) => {
    const draft = overrideDraft ??
      drafts[roomId] ?? { assignedTo: "", assignedCleanerEmail: "", notes: "" };
    setBusyRoomId(roomId);
    startTransition(async () => {
      const res = await updateRoomHousekeeping({
        roomId,
        status: nextStatus,
        assignedTo: draft.assignedTo,
        assignedCleanerEmail: draft.assignedCleanerEmail,
        notes: draft.notes,
      });
      setBusyRoomId(null);
      if (!res.success) {
        toast.error(res.error || "Could not update room status.");
        return;
      }
      setItems((prev) =>
        prev.map((item) =>
          item.roomId === roomId
            ? {
                ...item,
                housekeepingStatus: nextStatus,
                assignedTo: draft.assignedTo,
                assignedCleanerEmail: draft.assignedCleanerEmail,
                housekeepingNotes: draft.notes,
                updatedAt: res.updatedAt ?? item.updatedAt,
                lastCleaningAlertAt: res.cleanerNotified
                  ? (res.updatedAt ?? new Date().toISOString())
                  : item.lastCleaningAlertAt,
                arrivalAtRisk: Boolean(
                  item.arrivingGuest &&
                    item.arrivingGuest.status !== "checked_in" &&
                    nextStatus !== "clean"
                ),
              }
            : item
        )
      );
      toast.success(
        res.cleanerNotified
          ? `Suite marked ${STATUS_META[nextStatus].label} & cleaner notified.`
          : `Suite marked ${STATUS_META[nextStatus].label}.`
      );
      router.refresh();
    });
  };

  const handleNotifyCleaner = (roomId: string, roomName: string) => {
    setNotifyingRoomId(roomId);
    startTransition(async () => {
      const res = await notifyCleanerForRoom(roomId);
      setNotifyingRoomId(null);
      if (!res.success) {
        toast.error(res.error || "Could not notify cleaner.");
        return;
      }
      const nowIso = new Date().toISOString();
      setItems((prev) =>
        prev.map((item) =>
          item.roomId === roomId
            ? { ...item, lastCleaningAlertAt: nowIso }
            : item
        )
      );
      toast.success(
        res.status === "sent"
          ? `Turnover alert emailed for ${roomName} (${res.recipientCount} recipient${res.recipientCount === 1 ? "" : "s"}).`
          : `Turnover alert logged to Outbox for ${roomName}.`
      );
      router.refresh();
    });
  };

  const handleSendDailyDigest = () => {
    setSendingDigest(true);
    startTransition(async () => {
      const res = await triggerDailyHousekeepingDigest();
      setSendingDigest(false);
      if (!res.success) {
        toast.error(res.error || "Could not send daily housekeeping digest.");
        return;
      }
      toast.success(
        res.status === "sent"
          ? `Daily digest sent (${res.suiteCount} suite(s) to ${res.recipientCount} recipient(s)).`
          : `Daily digest logged to Outbox (${res.suiteCount} suite(s)).`
      );
      router.refresh();
    });
  };

  const handleBulkMarkDeparturesDirty = () => {
    if (departingCleanIds.length === 0) return;
    startTransition(async () => {
      const res = await bulkMarkDeparturesDirty(departingCleanIds);
      if (!res.success) {
        toast.error(res.error || "Could not update departing suites.");
        return;
      }
      const idSet = new Set(departingCleanIds);
      setItems((prev) =>
        prev.map((item) =>
          idSet.has(item.roomId)
            ? {
                ...item,
                housekeepingStatus: "dirty",
                arrivalAtRisk: Boolean(
                  item.arrivingGuest &&
                    item.arrivingGuest.status !== "checked_in"
                ),
              }
            : item
        )
      );
      toast.success(
        res.alertedCount && res.alertedCount > 0
          ? `Flagged ${departingCleanIds.length} departing suite(s) Dirty & notified cleaners for ${res.alertedCount}.`
          : `Flagged ${departingCleanIds.length} departing suite(s) as Dirty for turnover.`
      );
      router.refresh();
    });
  };

  const handleSendPreArrival = (bookingId: string, guestName: string) => {
    setSendingBookingId(bookingId);
    startTransition(async () => {
      const res = await triggerBookingEmail({
        bookingId,
        template: "pre_arrival",
      });
      setSendingBookingId(null);
      if (!res.success) {
        toast.error(res.error || "Failed to send pre-arrival email.");
        return;
      }
      toast.success(
        res.status === "sent"
          ? `Pre-arrival email sent to ${guestName}.`
          : `Pre-arrival email logged in Outbox for ${guestName}.`
      );
      router.refresh();
    });
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-outline-variant pb-6">
        <div>
          <p className="font-label text-label-sm uppercase text-secondary mb-1">
            Daily Operations · {todayStr} ({timezone})
          </p>
          <h1 className="font-headline text-display-md-mobile md:text-headline-lg text-on-surface">
            Housekeeping Readiness &amp; Guest Comms
          </h1>
          <p className="font-body text-body-md text-on-surface-variant mt-1">
            Track live suite turnover readiness for today&apos;s arrivals,
            auto-alert cleaners on checkout, and inspect transactional email
            delivery.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {departingCleanIds.length > 0 && (
            <button
              type="button"
              disabled={isPending}
              onClick={handleBulkMarkDeparturesDirty}
              className="inline-flex items-center gap-2 rounded-full bg-secondary hover:bg-accent text-on-secondary px-4 py-2 font-body text-label-lg transition-colors disabled:opacity-50"
            >
              <RefreshCw className="h-4 w-4" />
              Mark {departingCleanIds.length} Departure(s) Dirty
            </button>
          )}
          <button
            type="button"
            disabled={isPending || sendingDigest}
            onClick={handleSendDailyDigest}
            className="inline-flex items-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-4 py-2 font-body text-label-lg transition-colors disabled:opacity-50"
          >
            {sendingDigest ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Bell className="h-4 w-4" />
            )}
            Send Daily Digest
          </button>
          <Link
            href="/admin/settings"
            className="inline-flex items-center gap-2 rounded-full border border-outline-variant bg-surface-container-lowest hover:border-primary px-4 py-2 font-body text-label-lg text-on-surface transition-colors"
          >
            <Mail className="h-4 w-4 text-secondary" />
            Cleaner &amp; Email Settings (
            {emailProvider === "resend" ? "Resend" : "Outbox"})
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-4">
          <p className="font-label text-[10px] uppercase text-on-surface-variant">
            Arrivals Today
          </p>
          <p className="font-headline text-headline-lg text-primary tabular-nums mt-1">
            {summary.arrivalsToday}
          </p>
          <p className="font-label text-[10px] uppercase text-secondary mt-1">
            {summary.turnoversToday} Back-to-Back
          </p>
        </div>

        <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-4">
          <p className="font-label text-[10px] uppercase text-on-surface-variant">
            Departures Today
          </p>
          <p className="font-headline text-headline-lg text-primary tabular-nums mt-1">
            {summary.departuresToday}
          </p>
          <p className="font-label text-[10px] uppercase text-on-surface-variant mt-1">
            Auto-dirty on checkout
          </p>
        </div>

        <div
          className={`rounded-md border p-4 ${
            summary.arrivalsAtRisk > 0
              ? "bg-error-container/50 border-error/40"
              : "bg-surface-container-lowest border-outline-variant"
          }`}
        >
          <p className="font-label text-[10px] uppercase text-on-surface-variant">
            Arrivals Not Ready
          </p>
          <p
            className={`font-headline text-headline-lg tabular-nums mt-1 ${
              summary.arrivalsAtRisk > 0 ? "text-error" : "text-emerald-700"
            }`}
          >
            {summary.arrivalsAtRisk}
          </p>
          <p className="font-label text-[10px] uppercase text-on-surface-variant mt-1">
            {summary.arrivalsAtRisk > 0 ? "Needs priority turn" : "All clear"}
          </p>
        </div>

        <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-4">
          <p className="font-label text-[10px] uppercase text-on-surface-variant">
            Clean &amp; Ready
          </p>
          <p className="font-headline text-headline-lg text-emerald-700 tabular-nums mt-1">
            {summary.cleanCount} / {summary.totalSuites}
          </p>
          <p className="font-label text-[10px] uppercase text-on-surface-variant mt-1">
            {summary.inspectingCount} Inspecting
          </p>
        </div>

        <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-4 col-span-2 lg:col-span-1">
          <p className="font-label text-[10px] uppercase text-on-surface-variant">
            Dirty / Active Turn
          </p>
          <p className="font-headline text-headline-lg text-secondary tabular-nums mt-1">
            {summary.dirtyCount + summary.inProgressCount}
          </p>
          <p className="font-label text-[10px] uppercase text-on-surface-variant mt-1">
            {summary.outOfServiceCount} Out of Service
          </p>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { key: "all", label: `All Suites (${items.length})` },
            {
              key: "priority",
              label: `Today's Movement (${items.filter((i) => i.movement !== "vacant" && i.movement !== "in_house").length})`,
            },
            {
              key: "dirty",
              label: `Dirty / Cleaning (${summary.dirtyCount + summary.inProgressCount})`,
            },
            {
              key: "inspecting",
              label: `Inspecting (${summary.inspectingCount})`,
            },
            { key: "clean", label: `Clean (${summary.cleanCount})` },
            {
              key: "out_of_service",
              label: `Out of Service (${summary.outOfServiceCount})`,
            },
          ] as Array<{ key: FilterKey; label: string }>
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={`px-4 py-1.5 rounded-full font-label text-label-sm uppercase transition-colors ${
              filter === tab.key
                ? "bg-primary text-on-primary"
                : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Suite Readiness Board */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {filteredItems.map((item) => {
          const statusMeta = STATUS_META[item.housekeepingStatus];
          const moveMeta = MOVEMENT_BADGES[item.movement];
          const draft = drafts[item.roomId] ?? {
            assignedTo: item.assignedTo,
            assignedCleanerEmail: item.assignedCleanerEmail,
            notes: item.housekeepingNotes,
          };
          const isBusy = busyRoomId === item.roomId;
          const isNotifying = notifyingRoomId === item.roomId;

          return (
            <div
              key={item.roomId}
              className={`rounded-md bg-surface-container-lowest border p-5 space-y-4 ${
                item.arrivalAtRisk
                  ? "border-error/60 ring-1 ring-error/25"
                  : "border-outline-variant"
              }`}
            >
              {/* Card Header */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    {item.roomNumber && (
                      <span className="font-label text-label-sm uppercase bg-surface-container-low border border-outline-variant px-2 py-0.5 rounded-sm text-primary">
                        {item.roomNumber}
                      </span>
                    )}
                    <h2 className="font-headline text-title-lg text-on-surface">
                      {item.roomName}
                    </h2>
                  </div>
                  <p className="font-label text-[10px] uppercase text-on-surface-variant mt-1">
                    {item.category}
                    {item.floorLabel ? ` · ${item.floorLabel}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`font-label text-[10px] uppercase px-2.5 py-1 rounded-full ${moveMeta.className}`}
                  >
                    {moveMeta.label}
                  </span>
                  <span
                    className={`font-label text-[10px] uppercase px-2.5 py-1 rounded-full border ${statusMeta.pillClass}`}
                  >
                    {statusMeta.label}
                  </span>
                </div>
              </div>

              {/* Guest Movement Details */}
              {(item.arrivingGuest || item.departingGuest || item.inHouseGuest) && (
                <div className="rounded-sm bg-surface-container-low border border-outline-variant p-3.5 space-y-2 font-body text-body-sm">
                  {item.departingGuest && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-on-surface-variant">
                      <span>
                        <strong className="text-on-surface">Departing:</strong>{" "}
                        {item.departingGuest.guestName} (
                        {item.departingGuest.confirmationCode})
                      </span>
                      <Link
                        href={`/folio/${item.departingGuest.bookingId}`}
                        className="inline-flex items-center gap-1 font-label text-[10px] uppercase text-primary hover:text-secondary"
                      >
                        <FileText className="h-3 w-3" />
                        Folio
                      </Link>
                    </div>
                  )}

                  {item.arrivingGuest && (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-on-surface">
                          <strong>Arriving:</strong>{" "}
                          {item.arrivingGuest.guestName} (
                          {item.arrivingGuest.confirmationCode})
                          {item.arrivingGuest.eta
                            ? ` · ETA ${item.arrivingGuest.eta}`
                            : ""}
                        </span>
                        <button
                          type="button"
                          disabled={
                            sendingBookingId === item.arrivingGuest.bookingId
                          }
                          onClick={() =>
                            handleSendPreArrival(
                              item.arrivingGuest!.bookingId,
                              item.arrivingGuest!.guestName
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-lowest hover:border-primary px-2.5 py-1 font-label text-[10px] uppercase text-primary transition-colors disabled:opacity-50"
                        >
                          {sendingBookingId === item.arrivingGuest.bookingId ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Send className="h-3 w-3 text-secondary" />
                          )}
                          Send Pre-Arrival
                        </button>
                      </div>
                      {item.arrivingGuest.preCheckinCompletedAt && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 font-label text-[10px] uppercase">
                            <CheckCircle2 className="h-3 w-3" />
                            Pre-Checked In
                          </span>
                          {formatPreCheckinChips({
                            pillowPreference:
                              item.arrivingGuest.pillowPreference,
                            welcomeBeverage:
                              item.arrivingGuest.welcomeBeverage,
                            valetVehiclePlate:
                              item.arrivingGuest.valetVehiclePlate,
                          }).map((chip) => (
                            <span
                              key={chip}
                              className="rounded-full bg-surface-container-lowest border border-outline-variant px-2 py-0.5 font-label text-[10px] uppercase text-primary"
                            >
                              {chip}
                            </span>
                          ))}
                        </div>
                      )}
                      {item.arrivingGuest.preCheckinNotes && (
                        <p className="text-xs text-primary bg-surface-container-lowest border border-outline-variant px-2.5 py-1.5 rounded-sm">
                          Pre-Arrival Note: {item.arrivingGuest.preCheckinNotes}
                        </p>
                      )}
                      {item.arrivingGuest.specialRequests && (
                        <p className="text-xs text-secondary bg-secondary-container/40 px-2.5 py-1.5 rounded-sm">
                          Guest Note: {item.arrivingGuest.specialRequests}
                        </p>
                      )}
                      {item.arrivalAtRisk && (
                        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-error">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Arrival scheduled today — suite is not yet Clean &amp;
                          Ready.
                        </p>
                      )}
                    </div>
                  )}

                  {item.inHouseGuest && !item.arrivingGuest && !item.departingGuest && (
                    <div className="flex items-center justify-between gap-2 text-on-surface-variant">
                      <span>
                        <strong className="text-on-surface">In-House:</strong>{" "}
                        {item.inHouseGuest.guestName} · Departs{" "}
                        {item.inHouseGuest.checkOut}
                      </span>
                      <Link
                        href={`/folio/${item.inHouseGuest.bookingId}`}
                        className="inline-flex items-center gap-1 font-label text-[10px] uppercase text-primary hover:text-secondary"
                      >
                        <FileText className="h-3 w-3" />
                        Folio
                      </Link>
                    </div>
                  )}
                </div>
              )}

              {/* Quick 1-Click Status Transitions */}
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { status: "dirty", label: "Dirty", icon: AlertTriangle },
                    { status: "in_progress", label: "Cleaning", icon: Clock },
                    { status: "inspecting", label: "Inspect", icon: Sparkles },
                    { status: "clean", label: "Clean", icon: CheckCircle2 },
                    {
                      status: "out_of_service",
                      label: "OOO",
                      icon: Wrench,
                    },
                  ] as Array<{
                    status: HousekeepingStatus;
                    label: string;
                    icon: typeof CheckCircle2;
                  }>
                ).map((btn) => {
                  const Icon = btn.icon;
                  const active = item.housekeepingStatus === btn.status;
                  return (
                    <button
                      key={btn.status}
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSaveRoom(item.roomId, btn.status)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm font-label text-[10px] uppercase border transition-colors ${
                        active
                          ? "bg-primary text-on-primary border-primary"
                          : "bg-surface-bright text-on-surface-variant border-outline-variant hover:border-primary hover:text-primary"
                      }`}
                    >
                      <Icon className="h-3 w-3" />
                      {btn.label}
                    </button>
                  );
                })}
              </div>

              {/* Attendant Assignment, Cleaner Email & Housekeeping Notes */}
              <div className="space-y-2.5 pt-2 border-t border-outline-variant/60">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      placeholder="Assigned attendant..."
                      value={draft.assignedTo}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [item.roomId]: {
                            ...draft,
                            assignedTo: e.target.value,
                          },
                        }))
                      }
                      className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-1.5 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <input
                      type="text"
                      placeholder="Housekeeping notes (crib, extra towels, maintenance)..."
                      value={draft.notes}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [item.roomId]: {
                            ...draft,
                            notes: e.target.value,
                          },
                        }))
                      }
                      className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-1.5 font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleSaveRoom(item.roomId, item.housekeepingStatus, draft)
                      }
                      className="w-full inline-flex items-center justify-center gap-1 rounded-sm bg-surface-container-low hover:bg-primary hover:text-on-primary border border-outline-variant px-3 py-1.5 font-label text-[10px] uppercase text-primary transition-colors"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <UserCheck className="h-3.5 w-3.5" />
                      )}
                      Save
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <input
                    type="email"
                    placeholder={
                      housekeepingNotifyEmails
                        ? `Suite cleaner email (default: ${housekeepingNotifyEmails.split(",")[0].trim()})`
                        : "Suite cleaner email (or set default in Settings)..."
                    }
                    value={draft.assignedCleanerEmail}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [item.roomId]: {
                          ...draft,
                          assignedCleanerEmail: e.target.value,
                        },
                      }))
                    }
                    className="flex-1 min-w-[200px] rounded-sm border border-outline-variant bg-surface-bright px-3 py-1.5 font-body text-xs text-on-surface focus:outline-none focus:border-primary"
                  />
                  <div className="flex items-center gap-2">
                    {item.lastCleaningAlertAt && (
                      <span className="font-label text-[10px] uppercase text-on-surface-variant">
                        Alerted{" "}
                        {new Date(item.lastCleaningAlertAt).toLocaleTimeString(
                          "en-CA",
                          { hour: "numeric", minute: "2-digit" }
                        )}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={isNotifying || isPending}
                      onClick={() =>
                        handleNotifyCleaner(item.roomId, item.roomName)
                      }
                      className="inline-flex items-center gap-1.5 rounded-full border border-secondary/40 bg-secondary-container/40 hover:bg-secondary hover:text-on-secondary px-3 py-1 font-label text-[10px] uppercase text-secondary transition-colors disabled:opacity-50"
                    >
                      {isNotifying ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Bell className="h-3 w-3" />
                      )}
                      Notify Cleaner
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Recent Transactional Email Outbox & Audit Log */}
      <section className="bg-surface-container-lowest rounded-md border border-outline-variant p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-label text-[10px] uppercase text-secondary">
              Transactional Communications Log
            </p>
            <h2 className="font-headline text-headline-md text-on-surface">
              Recent Guest Emails
            </h2>
          </div>
          <span className="font-label text-[10px] uppercase px-3 py-1 rounded-full bg-surface-container-low border border-outline-variant text-on-surface-variant">
            Mode:{" "}
            {emailProvider === "resend"
              ? "Live Resend Delivery"
              : "Local Audit Outbox"}
          </span>
        </div>

        {initialEmailLogs.length === 0 ? (
          <p className="font-body text-body-sm text-on-surface-variant py-4">
            No transactional emails dispatched yet. Confirmations, cancellations,
            and pre-arrival concierge messages will appear here automatically.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-body text-body-sm">
              <thead>
                <tr className="border-b border-outline-variant font-label text-[10px] uppercase text-on-surface-variant">
                  <th className="py-2.5 pr-4">Sent At</th>
                  <th className="py-2.5 pr-4">Template</th>
                  <th className="py-2.5 pr-4">Recipient</th>
                  <th className="py-2.5 pr-4">Subject</th>
                  <th className="py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {initialEmailLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-4 font-label text-[11px] text-on-surface-variant tabular-nums whitespace-nowrap">
                      {log.created_at.slice(0, 16).replace("T", " ")}
                    </td>
                    <td className="py-2.5 pr-4 font-label text-[10px] uppercase text-primary whitespace-nowrap">
                      {log.template.replace(/_/g, " ")}
                    </td>
                    <td className="py-2.5 pr-4 text-on-surface">
                      {log.recipient_email}
                    </td>
                    <td className="py-2.5 pr-4 text-on-surface-variant max-w-xs truncate">
                      {log.subject}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <span
                        className={`font-label text-[10px] uppercase px-2.5 py-0.5 rounded-full border ${
                          log.status === "sent"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : log.status === "failed"
                              ? "bg-error-container text-on-error-container border-error/30"
                              : "bg-surface-container-low text-on-surface-variant border-outline-variant"
                        }`}
                      >
                        {log.status} ({log.provider})
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
