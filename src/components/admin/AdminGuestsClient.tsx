"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ChevronDown,
  ChevronUp,
  Crown,
  FileText,
  Loader2,
  Mail,
  Phone,
  Save,
  Search,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import { upsertGuestCrmProfile } from "@/lib/services/adminGuestAction";
import { formatCurrency } from "@/lib/utils";
import type { GuestCrmProfile, VipTier } from "@/lib/types/crm";

const TIER_BADGE: Record<VipTier, { label: string; className: string }> = {
  vip: {
    label: "VIP",
    className: "bg-secondary text-on-secondary",
  },
  returning: {
    label: "Returning",
    className: "bg-primary text-on-primary",
  },
  standard: {
    label: "Standard",
    className: "bg-surface-container text-on-surface-variant",
  },
};

export default function AdminGuestsClient({
  initialGuests,
  currency,
}: {
  initialGuests: GuestCrmProfile[];
  currency: string;
}) {
  const [guests, setGuests] = useState<GuestCrmProfile[]>(initialGuests);
  const [search, setSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<"all" | VipTier>("all");
  const [expandedEmail, setExpandedEmail] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [savingEmail, setSavingEmail] = useState<string | null>(null);

  // Add new VIP/guest form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newTier, setNewTier] = useState<VipTier>("vip");
  const [newNotes, setNewNotes] = useState("");

  // Per-guest inline edit drafts
  const [drafts, setDrafts] = useState<
    Record<
      string,
      {
        fullName: string;
        phone: string;
        vipTier: VipTier;
        preferencesNotes: string;
      }
    >
  >(() =>
    Object.fromEntries(
      initialGuests.map((g) => [
        g.email,
        {
          fullName: g.fullName,
          phone: g.phone,
          vipTier: g.vipTier,
          preferencesNotes: g.preferencesNotes,
        },
      ])
    )
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return guests.filter((g) => {
      if (tierFilter !== "all" && g.vipTier !== tierFilter) return false;
      if (!q) return true;
      return (
        g.fullName.toLowerCase().includes(q) ||
        g.email.toLowerCase().includes(q) ||
        g.phone.toLowerCase().includes(q) ||
        g.preferencesNotes.toLowerCase().includes(q) ||
        (g.favoriteSuite || "").toLowerCase().includes(q)
      );
    });
  }, [guests, search, tierFilter]);

  const kpis = useMemo(() => {
    const vipCount = guests.filter((g) => g.vipTier === "vip").length;
    const returningCount = guests.filter(
      (g) => g.vipTier === "returning"
    ).length;
    const totalNetSpendCents = guests.reduce(
      (sum, g) => sum + g.lifetimeNetSpendCents,
      0
    );
    return {
      totalGuests: guests.length,
      vipCount,
      returningCount,
      totalNetSpendCents,
    };
  }, [guests]);

  const handleSaveGuest = (email: string) => {
    const draft = drafts[email];
    if (!draft) return;
    setSavingEmail(email);
    startTransition(async () => {
      const res = await upsertGuestCrmProfile({
        email,
        full_name: draft.fullName,
        phone: draft.phone,
        vip_tier: draft.vipTier,
        preferences_notes: draft.preferencesNotes,
      });
      setSavingEmail(null);
      if (!res.success) {
        toast.error(res.error || "Could not save guest profile.");
        return;
      }
      setGuests((prev) =>
        prev.map((g) =>
          g.email === email
            ? {
                ...g,
                profileId: res.id ?? g.profileId,
                fullName: draft.fullName || g.fullName,
                phone: draft.phone,
                vipTier: draft.vipTier,
                isExplicitTier: true,
                preferencesNotes: draft.preferencesNotes,
              }
            : g
        )
      );
      toast.success(`Saved CRM profile for ${draft.fullName || email}.`);
    });
  };

  const handleAddGuest = (e: React.FormEvent) => {
    e.preventDefault();
    const email = newEmail.trim().toLowerCase();
    if (!email) return;

    startTransition(async () => {
      const res = await upsertGuestCrmProfile({
        email,
        full_name: newName,
        phone: newPhone,
        vip_tier: newTier,
        preferences_notes: newNotes,
      });
      if (!res.success) {
        toast.error(res.error || "Could not create guest profile.");
        return;
      }

      const existing = guests.find((g) => g.email === email);
      if (existing) {
        setGuests((prev) =>
          prev.map((g) =>
            g.email === email
              ? {
                  ...g,
                  fullName: newName || g.fullName,
                  phone: newPhone || g.phone,
                  vipTier: newTier,
                  isExplicitTier: true,
                  preferencesNotes: newNotes,
                }
              : g
          )
        );
      } else {
        const created: GuestCrmProfile = {
          email,
          profileId: res.id ?? null,
          fullName: newName || email,
          phone: newPhone,
          vipTier: newTier,
          isExplicitTier: true,
          preferencesNotes: newNotes,
          completedStays: 0,
          upcomingStays: 0,
          cancelledStays: 0,
          totalNights: 0,
          lifetimeNetSpendCents: 0,
          favoriteSuite: null,
          lastStayDate: null,
          nextStayDate: null,
          recentBookings: [],
        };
        setGuests((prev) => [created, ...prev]);
        setDrafts((prev) => ({
          ...prev,
          [email]: {
            fullName: created.fullName,
            phone: created.phone,
            vipTier: created.vipTier,
            preferencesNotes: created.preferencesNotes,
          },
        }));
      }

      setNewEmail("");
      setNewName("");
      setNewPhone("");
      setNewNotes("");
      setShowAddForm(false);
      toast.success(`Added ${newName || email} to Guest CRM.`);
    });
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-outline-variant pb-6">
        <div>
          <p className="font-label text-label-sm uppercase text-secondary mb-1">
            Repeat Hospitality &amp; Concierge Intelligence
          </p>
          <h1 className="font-headline text-display-md-mobile md:text-headline-lg text-on-surface">
            Guest CRM &amp; VIP Directory
          </h1>
          <p className="font-body text-body-md text-on-surface-variant mt-1">
            Unified repeat-guest history, lifetime net spend ({currency}), VIP
            tiers, and confidential hospitality preferences.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((prev) => !prev)}
          className="inline-flex items-center gap-2 rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2.5 font-body text-label-lg transition-colors"
        >
          <UserPlus className="h-4 w-4" />
          <span>{showAddForm ? "Close Form" : "Add VIP / Guest Profile"}</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-4">
          <p className="font-label text-[10px] uppercase text-on-surface-variant">
            Total Guests
          </p>
          <p className="font-headline text-headline-lg text-primary tabular-nums mt-1">
            {kpis.totalGuests}
          </p>
        </div>
        <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-4">
          <p className="font-label text-[10px] uppercase text-on-surface-variant flex items-center gap-1">
            <Crown className="h-3 w-3 text-secondary" />
            VIP Guests
          </p>
          <p className="font-headline text-headline-lg text-secondary tabular-nums mt-1">
            {kpis.vipCount}
          </p>
        </div>
        <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-4">
          <p className="font-label text-[10px] uppercase text-on-surface-variant">
            Returning Guests
          </p>
          <p className="font-headline text-headline-lg text-primary tabular-nums mt-1">
            {kpis.returningCount}
          </p>
        </div>
        <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-4">
          <p className="font-label text-[10px] uppercase text-on-surface-variant">
            Lifetime Net Spend
          </p>
          <p className="font-headline text-headline-lg text-emerald-700 tabular-nums mt-1">
            {formatCurrency(kpis.totalNetSpendCents, currency)}
          </p>
        </div>
      </div>

      {/* Add Guest Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddGuest}
          className="rounded-md bg-surface-container-lowest border border-outline-variant p-6 space-y-4"
        >
          <h2 className="font-headline text-title-lg text-on-surface">
            Add or Update VIP Guest Profile
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <input
              type="email"
              required
              placeholder="guest@example.ca"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-body text-body-sm text-on-surface"
            />
            <input
              type="text"
              placeholder="Full Name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-body text-body-sm text-on-surface"
            />
            <input
              type="text"
              placeholder="Phone"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              className="rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-body text-body-sm text-on-surface"
            />
            <select
              value={newTier}
              onChange={(e) => setNewTier(e.target.value as VipTier)}
              className="rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-body text-body-sm text-on-surface"
            >
              <option value="vip">VIP Tier</option>
              <option value="returning">Returning Tier</option>
              <option value="standard">Standard Tier</option>
            </select>
          </div>
          <textarea
            rows={2}
            placeholder="Confidential hospitality notes (allergies, favorite floor, anniversary dates)..."
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3.5 py-2 font-body text-body-sm text-on-surface"
          />
          <button
            type="submit"
            disabled={isPending}
            className="rounded-full bg-secondary hover:bg-accent text-on-secondary px-5 py-2 font-body text-label-lg inline-flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            Save Guest Profile
          </button>
        </form>
      )}

      {/* Search & VIP Tier Filter Pills */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-outline absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by guest name, email, suite, or notes..."
            className="w-full pl-10 pr-4 py-2.5 rounded-full border border-outline-variant bg-surface-container-lowest font-body text-body-sm text-on-surface focus:outline-none focus:border-primary"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: "all", label: `All (${guests.length})` },
              { key: "vip", label: `VIP (${kpis.vipCount})` },
              {
                key: "returning",
                label: `Returning (${kpis.returningCount})`,
              },
              {
                key: "standard",
                label: `Standard (${guests.length - kpis.vipCount - kpis.returningCount})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setTierFilter(tab.key)}
              className={`px-4 py-1.5 rounded-full font-label text-label-sm uppercase transition-colors ${
                tierFilter === tab.key
                  ? "bg-primary text-on-primary"
                  : "bg-surface-container-lowest border border-outline-variant text-on-surface-variant hover:text-primary"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Guest Directory List */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="rounded-md bg-surface-container-lowest border border-outline-variant p-12 text-center font-body text-body-md text-on-surface-variant flex flex-col items-center gap-2">
            <Users className="h-8 w-8 text-outline" />
            <p>No guests match your current filter.</p>
          </div>
        ) : (
          filtered.map((guest) => {
            const tierMeta = TIER_BADGE[guest.vipTier];
            const isExpanded = expandedEmail === guest.email;
            const draft = drafts[guest.email] ?? {
              fullName: guest.fullName,
              phone: guest.phone,
              vipTier: guest.vipTier,
              preferencesNotes: guest.preferencesNotes,
            };
            const isSaving = savingEmail === guest.email;

            return (
              <article
                key={guest.email}
                className="rounded-md bg-surface-container-lowest border border-outline-variant p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 font-label text-[10px] uppercase px-2.5 py-0.5 rounded-full ${tierMeta.className}`}
                      >
                        {guest.vipTier === "vip" && (
                          <Crown className="h-3 w-3" />
                        )}
                        {tierMeta.label}
                      </span>
                      <h2 className="font-headline text-title-lg text-on-surface">
                        {guest.fullName}
                      </h2>
                      {guest.favoriteSuite && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-surface-container-low border border-outline-variant px-2.5 py-0.5 font-label text-[10px] uppercase text-primary">
                          <Sparkles className="h-3 w-3 text-secondary" />
                          Prefers {guest.favoriteSuite}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 font-body text-xs text-on-surface-variant">
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5 text-secondary" />
                        {guest.email}
                      </span>
                      {guest.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 text-secondary" />
                          {guest.phone}
                        </span>
                      )}
                      <span>
                        {guest.completedStays} completed · {guest.upcomingStays}{" "}
                        upcoming · {guest.totalNights} nights
                        {guest.cancelledStays > 0
                          ? ` · ${guest.cancelledStays} cancelled`
                          : ""}
                      </span>
                    </div>

                    {guest.preferencesNotes && !isExpanded && (
                      <p className="font-body text-xs text-secondary bg-secondary-container/30 px-2.5 py-1 rounded-sm inline-block">
                        Preferences: {guest.preferencesNotes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="text-left lg:text-right">
                      <p className="font-label text-[10px] uppercase text-on-surface-variant">
                        Lifetime Net Spend
                      </p>
                      <p className="font-headline text-title-lg text-emerald-700 tabular-nums">
                        {formatCurrency(guest.lifetimeNetSpendCents, currency)}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedEmail(isExpanded ? null : guest.email)
                      }
                      className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-low hover:border-primary px-4 py-2 font-label text-[10px] uppercase text-primary transition-colors"
                    >
                      {isExpanded ? (
                        <>
                          Close <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          Profile &amp; Stays{" "}
                          <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="pt-4 border-t border-outline-variant grid grid-cols-1 lg:grid-cols-12 gap-6">
                    {/* Inline CRM Editor */}
                    <div className="lg:col-span-6 space-y-3">
                      <p className="font-label text-[10px] uppercase text-secondary">
                        Confidential Guest Preferences (Admin Only)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          placeholder="Full Name"
                          value={draft.fullName}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [guest.email]: {
                                ...draft,
                                fullName: e.target.value,
                              },
                            }))
                          }
                          className="rounded-sm border border-outline-variant bg-surface-bright px-3 py-1.5 font-body text-body-sm text-on-surface"
                        />
                        <input
                          type="text"
                          placeholder="Phone"
                          value={draft.phone}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [guest.email]: {
                                ...draft,
                                phone: e.target.value,
                              },
                            }))
                          }
                          className="rounded-sm border border-outline-variant bg-surface-bright px-3 py-1.5 font-body text-body-sm text-on-surface"
                        />
                      </div>

                      <select
                        value={draft.vipTier}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [guest.email]: {
                              ...draft,
                              vipTier: e.target.value as VipTier,
                            },
                          }))
                        }
                        className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-1.5 font-body text-body-sm text-on-surface"
                      >
                        <option value="standard">Standard Guest</option>
                        <option value="returning">Returning Guest</option>
                        <option value="vip">VIP Guest</option>
                      </select>

                      <textarea
                        rows={3}
                        placeholder="Allergies, preferred floor, welcome beverage, celebration dates..."
                        value={draft.preferencesNotes}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [guest.email]: {
                              ...draft,
                              preferencesNotes: e.target.value,
                            },
                          }))
                        }
                        className="w-full rounded-sm border border-outline-variant bg-surface-bright px-3 py-2 font-body text-body-sm text-on-surface"
                      />

                      <button
                        type="button"
                        disabled={isSaving || isPending}
                        onClick={() => handleSaveGuest(guest.email)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-primary hover:bg-primary-container text-on-primary px-5 py-2 font-body text-label-lg transition-colors disabled:opacity-50"
                      >
                        {isSaving ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                        Save Profile
                      </button>
                    </div>

                    {/* Stay History & Folios */}
                    <div className="lg:col-span-6 space-y-2.5">
                      <p className="font-label text-[10px] uppercase text-secondary">
                        Reservation &amp; Folio History (
                        {guest.recentBookings.length})
                      </p>
                      {guest.recentBookings.length === 0 ? (
                        <p className="font-body text-xs text-on-surface-variant">
                          No reservations recorded for this guest yet.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {guest.recentBookings.map((b) => (
                            <div
                              key={b.bookingId}
                              className="rounded-sm bg-surface-container-low border border-outline-variant px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div>
                                <p className="font-body font-semibold text-on-surface">
                                  {b.roomName}{" "}
                                  <span className="font-label text-[10px] uppercase text-on-surface-variant">
                                    ({b.confirmationCode})
                                  </span>
                                </p>
                                <p className="font-body text-on-surface-variant tabular-nums">
                                  {b.checkIn} → {b.checkOut} ({b.nights}n) ·{" "}
                                  <span className="capitalize">
                                    {b.status.replace(/_/g, " ")}
                                  </span>
                                </p>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="font-semibold text-emerald-700 tabular-nums">
                                  {formatCurrency(b.netPaidCents, b.currency)}
                                </span>
                                <Link
                                  href={`/folio/${b.bookingId}`}
                                  className="inline-flex items-center gap-1 font-label text-[10px] uppercase text-primary hover:text-secondary"
                                >
                                  <FileText className="h-3 w-3" />
                                  Folio
                                </Link>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
