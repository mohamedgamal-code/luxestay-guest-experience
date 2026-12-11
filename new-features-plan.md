# Pender & Silk — New Features Roadmap Plan

> Future expansion plan for the Pender & Silk Boutique Hotel booking engine and Operations PMS.
> All planned features follow the existing architecture: Next.js App Router, zero required environment variables (100% GUI/Vault-configurable via `/admin/settings`), dual Supabase + Local Dev Mode compatibility (`src/lib/localSupabaseAdapter.ts`), integer-cent CAD Square accounting, and Pender & Silk Google Stitch Material 3 design tokens.

---

## Priority Overview

| Phase | Feature | Category | Status | Primary User Value |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 5** | Digital Pre-Arrival Check-In | Guest Experience | Done | Faster lobby arrival; surfaces preferences & valet plates on `/admin/housekeeping` |
| **Phase 5B** | Automated Cleaner Turnover Alerts | Operations Automation | Done | Auto-notifies cleaners on checkout, back-to-back turnarounds, and daily morning digest |
| **Phase 6** | Sold-Out Date Waitlist Alerts | Conversion Recovery | Done | Captures high-intent guests on booked-out dates and auto-notifies on cancellation |
| **Phase 7** | Digital Gift Cards / Stay Vouchers (`/gift-cards`) | Direct Revenue | Done | High-margin prepaid Square gift certificates with partial-balance redemption |
| **Phase 8** | Guest CRM & VIP Directory (`/admin/guests`) | Repeat Hospitality | Done | Unified repeat-guest profiles, lifetime spend, VIP tags, and stay preferences |
| **Phase 9** | Multi-Suite / Adjoining Suite Group Cart | Revenue Expansion | Done | Single-transaction checkout for 2–4 suites or `room_connections` adjoining suites |
| **Phase 10** | Multi-Language Storefront (`EN` / `FR` / `繁體中文`) | International Reach | Planned | Canadian bilingual French + Traditional Chinese heritage storefront experience |
| **Phase 11** | In-App Guest ↔ Concierge Messaging & Scheduled Templates | Guest Communication | Done | Threaded per-booking inbox with quick replies and automated T-24h / mid-stay / checkout messages |
| **Phase 12** | Digital Check-In Guidebook & Smart-Lock / Door Codes | Self Check-In | Planned | Time-gated arrival hub (24h before check-in) with door PIN, Wi-Fi tap-to-copy, and house manual |
| **Phase 13** | Flexible Dates Search (`±1/±3/±7d`) & Monthly Rate Calendar | Search & Discovery | Planned | Captures flexible travelers with lowest-rate date suggestions and full-month availability pricing |
| **Phase 14** | Multi-Currency Display (`CAD`/`USD`/`EUR`/`GBP`) & Saved Wishlists | Conversion | Planned | Live guest currency estimates (settling in CAD) + shareable saved suite shortlists |
| **Phase 15** | Granular Review Sub-Ratings, Guest Photos & Host Replies | Social Proof | Planned | Category scores (Cleanliness, Location, Check-in, Value), photo uploads, and public hotel responses |
| **Phase 16** | Security Deposit Pre-Authorization & Post-Stay Incidentals | Risk & Revenue | Planned | Refundable Square card hold released on clean inspection + clean incidental/minibar charge flow |
| **Phase 17** | Co-Traveler Split Payment & Shared Group Itinerary | Group Hospitality | Planned | Invite companions on Phase 9 group stays to view itinerary and pay their share on their own card |
| **Phase 18** | Interactive Neighborhood Map, SMS Alerts & ID / E-Signature | Trust & Mobile UX | Planned | Walk-time Chinatown/Gastown map, Twilio SMS check-in alerts, and optional pre-arrival ID/e-sign |

---

## Phase 5: Digital Pre-Arrival Check-In

### Goals
Allow confirmed guests to complete pre-arrival preferences before arriving at 142 East Pender Street so the front desk and housekeeping team prepare the suite ahead of time.

### Schema (`supabase/migrations/YYYYMMDD_pre_arrival_checkin.sql`)
- Add columns to `public.bookings`:
  - `pre_checkin_completed_at timestamptz`
  - `valet_vehicle_plate text NOT NULL DEFAULT ''`
  - `pillow_preference text NOT NULL DEFAULT ''` (`'feather' | 'hypoallergenic' | 'firm' | 'soft'`)
  - `welcome_beverage text NOT NULL DEFAULT ''` (`'wuyi_oolong' | 'okanagan_white' | 'sparkling_water' | 'none'`)
  - `house_rules_accepted_at timestamptz`
  - `pre_checkin_notes text NOT NULL DEFAULT ''`

### API & UI Touchpoints
- **API:** `POST /api/bookings/pre-checkin` — authorized via HMAC `guestToken` or signed-in booking owner; validates with Zod; updates booking pre-arrival columns and revalidates `/admin/housekeeping` and `/admin/bookings`.
- **Guest UI:** Add `PreArrivalCheckInPanel` inside `src/app/manage-booking/page.tsx` for confirmed upcoming stays (includes ETA update, valet plate, pillow & welcome beverage picker, and digital house-rules checkbox).
- **PMS UI:** Surface a **"Pre-Checked In"** badge, pillow/tea prep chips, and valet plate inside `src/components/admin/AdminHousekeepingClient.tsx` and `src/components/admin/AdminBookingsClient.tsx`.
- **Tests:** Zod validation and authorization checks in `src/lib/services/__tests__/`.
- **Security & Scheduling Safeguards:** Treat valet plate and stay preferences as guest PII (admin-only RLS; never exposed in public endpoints). Schedule automated T-48h pre-arrival email triggers via `vercel.json` cron (`CRON_SECRET`-authenticated) rather than relying solely on manual front-desk sends.

---

## Phase 5B: Automated Cleaner Turnover Alerts

### Goals
Automatically alert housekeeping staff the moment a suite needs cleaning—on guest check-out, urgent same-day back-to-back turnovers, manual dirty flags, and a scheduled morning turnover digest—so rooms are turned around on time without front-desk chasing.

### Schema (`supabase/migrations/YYYYMMDD_cleaner_notifications.sql`)
- Add columns to `public.hotel_settings`:
  - `housekeeping_notify_emails text NOT NULL DEFAULT ''` (comma-separated cleaner/supervisor email list configurable in `/admin/settings`)
  - `housekeeping_notify_on_checkout boolean NOT NULL DEFAULT true`
  - `housekeeping_daily_digest_enabled boolean NOT NULL DEFAULT true`
- Add columns to `public.rooms`:
  - `assigned_cleaner_email text NOT NULL DEFAULT ''` (optional per-suite override; falls back to `hotel_settings.housekeeping_notify_emails`)
  - `last_cleaning_alert_at timestamptz` (cooldown/dedupe guard against repeated toggle spam)

### Triggers, API & UI Touchpoints
- **Real-Time Checkout Trigger:** Inside `transitionBookingStatus` (`src/lib/services/adminCalendarAction.ts`) when a stay transitions to `checked_out` (and marks `housekeeping_status = 'dirty'`), check whether another confirmed stay arrives today (`back-to-back` urgency) and automatically dispatch a turnover email via `dispatchTransactionalEmail`.
- **Scheduled Morning Digest (Cron):** Add `GET /api/housekeeping/daily-digest` (protected by `CRON_SECRET` via `vercel.json` at 08:00 hotel time) emailing a single prioritized list of today's departures, already-dirty suites, same-day turnarounds, and suite prep notes (guest count, crib/pillow/tea prep).
- **Email Templates:** Add `buildCleanerTurnoverEmail` and `buildDailyHousekeepingDigestEmail` in `src/lib/services/emailUtils.ts` (escaped HTML, clear suite name/floor, urgency badge, next check-in time).
- **One-Tap Cleaner Ready Action (Optional):** Include a short-lived HMAC-signed link (24h TTL) so the cleaner can tap **"Mark Suite Ready for Inspection"** directly from their phone without needing an Admin PMS login (transitions `dirty → inspecting`).
- **Admin UI:** Configure cleaner recipient emails and toggles in `/admin/settings`; show last-alerted timestamp and a manual **"Notify Cleaner"** button per suite in `src/components/admin/AdminHousekeepingClient.tsx`.
- **Security & Privacy Safeguards:** Minimize guest PII in cleaner emails (include suite name, arrival time, guest count, and bedding/prep notes—never guest email, phone, or payment details). Enforce a short cooldown on `last_cleaning_alert_at` to prevent duplicate alert storms; note Resend live delivery must be configured in `/admin/settings` for outbound emails.

---

## Phase 6: Sold-Out Date Waitlist Alerts

### Goals
Recover bookings when a guest selects unavailable dates on `/rooms/[id]` or `/checkout/[id]` by automatically emailing waitlisted guests if an overlapping reservation is cancelled.

### Schema (`supabase/migrations/YYYYMMDD_waitlist_alerts.sql`)
- Create `public.availability_waitlist`:
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`
  - `guest_name text NOT NULL`
  - `guest_email text NOT NULL`
  - `check_in date NOT NULL`
  - `check_out date NOT NULL`
  - `status text NOT NULL DEFAULT 'active'` (`'active' | 'notified' | 'expired' | 'unsubscribed'`)
  - `notified_at timestamptz`
  - `created_at timestamptz NOT NULL DEFAULT now()`
- Unique partial index on `(room_id, lower(guest_email), check_in, check_out) WHERE status = 'active'` to enforce real DB-level deduplication, plus composite index on `(room_id, status, check_in, check_out)` and Admin RLS.

### API, Triggers & UI Touchpoints
- **API:** `POST /api/waitlist` (rate-limited, deduplicates cleanly against the unique index).
- **Auto-Trigger:** Inside `cancelBooking` (`src/lib/services/bookingAction.ts`) and `transitionBookingStatus` (`no_show`), query active waitlist entries overlapping the freed dates in FIFO (`created_at ASC`) order, verify full-range availability via `checkSuiteAvailability`, and **notify one guest at a time** (with a short exclusive hold or staggered follow-up window) rather than blasting all waitlisters simultaneously to avoid checkout stampedes. Note: Resend delivery mode must be enabled in `/admin/settings` for live email alerts (not `outbox_only`).
- **Guest UI:** When `dateError` reports unavailability on `/rooms/[id]` or `/checkout/[id]`, render a compact **"Notify Me If Available"** inline form.
- **Admin UI:** Add a **Waitlist** tab inside `/admin/inquiries` (or `/admin/calendar`) showing active demand signals by suite and dates.

---

## Phase 7: Digital Gift Cards / Stay Vouchers (`/gift-cards`)

### Goals
Enable direct sales of prepaid Pender & Silk stay vouchers via Square with email delivery and partial-balance redemption at checkout.

### Schema (`supabase/migrations/YYYYMMDD_gift_vouchers.sql`)
- Create `public.gift_vouchers`:
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `code text UNIQUE NOT NULL` (e.g. `GIFT-PS-XXXXXX`)
  - `initial_amount_cents integer NOT NULL CHECK (initial_amount_cents >= 2500)`
  - `remaining_amount_cents integer NOT NULL CHECK (remaining_amount_cents >= 0)`
  - `currency text NOT NULL DEFAULT 'CAD'`
  - `purchaser_name text NOT NULL`
  - `purchaser_email text NOT NULL`
  - `recipient_name text NOT NULL`
  - `recipient_email text NOT NULL`
  - `personal_message text NOT NULL DEFAULT ''`
  - `square_payment_id text`
  - `status text NOT NULL DEFAULT 'active'` (`'pending' | 'active' | 'redeemed' | 'void'`)
  - `created_at timestamptz NOT NULL DEFAULT now()`
- Create `public.gift_voucher_redemptions` ledger (`voucher_id`, `booking_id`, `amount_cents`, `reversal_of_id`, `created_at`) for atomic balance tracking and refund reversal.

### API, Ledger Integrity & UI Touchpoints
- **Storefront:** `/gift-cards` page with preset denominations (`CA$150`, `CA$250`, `CA$500`, custom) + recipient message + Square Web Payments SDK / Hosted Checkout.
- **Atomic Redemption & Reversal (Required Safeguards):**
  - Rate-limit voucher lookup/validation endpoints identically to `/api/bookings/lookup`.
  - Deduct balance exclusively via an atomic Postgres RPC (`UPDATE gift_vouchers SET remaining_amount_cents = remaining_amount_cents - p_amount WHERE id = p_id AND status = 'active' AND remaining_amount_cents >= p_amount RETURNING remaining_amount_cents`) to eliminate TOCTOU double-spend races.
  - Route `$0` full-voucher-covered checkouts through the **exact same booking-hold + `booking_payments` ledger pipeline** (with `method = 'gift_voucher'`) so availability constraints, rollups, and folios never drift.
  - On cancellation or reschedule credit reversal, restore voucher-paid portions back to `gift_vouchers.remaining_amount_cents` (logged in `gift_voucher_redemptions`) rather than refunding cash to Square.
- **Email:** Add `buildGiftVoucherEmail` in `src/lib/services/emailUtils.ts`.
- **Admin UI:** Add a **Gift Vouchers** tab in `/admin/pricing` to view issued balances, void vouchers, or issue complimentary VIP vouchers.

---

## Phase 8: Guest CRM & VIP Directory (`/admin/guests`)

### Goals
Give the front desk a single view of returning guests, lifetime revenue, stay history, and hospitality preferences.

### Schema (`supabase/migrations/YYYYMMDD_guest_crm.sql`)
- Create `public.guest_profiles`:
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `email text UNIQUE NOT NULL` (lowercased)
  - `full_name text NOT NULL DEFAULT ''`
  - `phone text NOT NULL DEFAULT ''`
  - `vip_tier text NOT NULL DEFAULT 'standard'` (`'standard' | 'returning' | 'vip'`)
  - `preferences_notes text NOT NULL DEFAULT ''` (allergies, favourite floor, celebration dates — treated as sensitive PII with strict admin-only RLS and no unauthenticated export)
  - `created_at timestamptz NOT NULL DEFAULT now()`
  - `updated_at timestamptz NOT NULL DEFAULT now()`

### Pure Aggregation & UI Touchpoints
- **Utility:** `src/lib/services/guestCrmUtils.ts` (unit-tested) aggregating `bookings` + `guest_profiles` by normalized email to calculate total completed stays, upcoming stays, **lifetime net spend** (`SUM(amount_paid_cents - amount_refunded_cents)` in CAD, never gross), cancellation count, and most-booked suite.
- **Admin Page:** `/admin/guests` (added to `AdminSidebar.tsx`) with search, VIP filter pills, inline preference/VIP-tier editing, and quick drill-down into past folios and reservations.

---

## Phase 9: Multi-Suite / Adjoining Suite Group Cart

### Goals
Allow families and small groups to reserve multiple suites—especially suites linked via `room_connections` ("Connecting interior door")—in a single checkout and Square payment.

### Schema (`supabase/migrations/YYYYMMDD_group_bookings.sql`)
- Create `public.booking_groups`:
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `group_code text UNIQUE NOT NULL` (e.g. `GRP-PS-XXXXXX`)
  - `primary_guest_name text NOT NULL`
  - `primary_guest_email text NOT NULL`
  - `total_cents integer NOT NULL`
  - `created_at timestamptz NOT NULL DEFAULT now()`
- Add `booking_group_id uuid REFERENCES public.booking_groups(id) ON DELETE SET NULL` to `public.bookings`.

### UI, Transactional Holds & Payment Allocation Flow
- Add a lightweight client **Stay Cart** drawer (`StayCartContext`) allowing guests on `/rooms` and `/rooms/[id]` (including a 1-click **"Book Both Adjoining Suites"** button on connected suites) to bundle 2–4 suites for shared dates.
- **Atomic Hold & Payment Allocation (Required Design Before Implementation):**
  - Acquire all suite holds inside a single Postgres transaction RPC (`create_group_booking_holds`) so an exclusion-constraint (`23P01`) failure on any suite rolls back the entire group atomically rather than relying on best-effort cleanup.
  - Define an explicit `booking_payments` allocation model (proportional per-suite ledger rows linked by a shared `square_payment_id` + `booking_group_id`) so partial single-suite cancellations, Square refunds, and `recomputeBookingRollup` remain accurate penny-for-penny.
  - Specify upfront whether promo codes apply group-wide (prorated across suites) and ensure stay add-ons remain attached per suite.

---

## Phase 10: Multi-Language Storefront (`EN` / `FR` / `繁體中文`)

### Goals
Deliver native English, Canadian French (`fr-CA`), and Traditional Chinese (`zh-Hant`) across the guest storefront—matching Pender & Silk's Vancouver Chinatown identity.

### Architecture
- **SEO-First Locale Routing:** Use locale-prefixed App Router routes (`/fr/...`, `/zh-Hant/...`, with English canonical at `/...`) plus `alternates.languages` (`hreflang="en-CA"`, `hreflang="fr-CA"`, `hreflang="zh-Hant"`, `x-default`) so search engines index translated pages natively; pair with an optional `ps_locale` cookie only for remembering a returning visitor's switcher choice.
- Typed dictionary modules under `src/lib/i18n/` (`en.ts`, `fr.ts`, `zh-Hant.ts`) with a lightweight `getDictionary(locale)` helper usable in both Server and Client Components, and locale-aware `Intl.NumberFormat` / `Intl.DateTimeFormat` formatting.
- Explicitly scope v1 to public storefront pages (Home, Suites, Suite Detail, Guide, Policies, Contact); keep Admin PMS, Square error responses, and transactional emails in English until localized email templates are added.
- Optional localized suite content columns (`translations jsonb DEFAULT '{}'`) on `rooms` editable from `/admin/rooms/[id]/edit`.

---

## Phase 11: In-App Guest ↔ Concierge Messaging & Scheduled Templates

### Goals
Replace one-way emails with a reservation-scoped messaging thread between guests and the concierge desk, paired with saved quick-replies and automated scheduled lifecycle messages (T-24h arrival, mid-stay check-in, morning-of-checkout reminder).

### Schema (`supabase/migrations/YYYYMMDD_guest_messaging.sql`)
- `public.booking_messages` (`id`, `booking_id`, `sender_role` `'guest' | 'staff' | 'system'`, `sender_name`, `body`, `read_at`, `created_at`) with admin + HMAC-verified guest access.
- `public.message_templates` (`id`, `slug`, `title`, `trigger_type` `'manual' | 'before_checkin_24h' | 'mid_stay' | 'morning_checkout'`, `body_template`, `is_active`).

### API & UI Touchpoints
- **API:** `GET/POST /api/bookings/messages` (rate-limited, authorized via HMAC `guestToken`, session owner, or admin) + `GET /api/bookings/scheduled-messages-cron` (`CRON_SECRET`-authenticated).
- **Guest UI:** Threaded concierge chat panel inside `/manage-booking` with email notification fallback when staff replies.
- **Admin UI:** Unified **Inbox** tab in `/admin/inquiries` (with unread badge, booking context sidebar, and 1-click quick-reply templates).

---

## Phase 12: Digital Check-In Guidebook & Time-Gated Smart-Lock / Door Codes

### Goals
Provide an Airbnb-style mobile arrival hub inside `/manage-booking` that reveals sensitive access details only within 24 hours of check-in for confirmed, paid stays.

### Schema (`supabase/migrations/YYYYMMDD_digital_guidebook.sql`)
- Add columns to `public.rooms`: `wifi_network`, `wifi_password`, `checkin_instructions`, `house_manual_markdown`, `checkout_checklist` (`jsonb`).
- Add columns to `public.bookings`: `door_access_code`, `door_code_valid_from`, `door_code_valid_until`.

### API & UI Touchpoints
- **Security Safeguard:** Never expose `door_access_code` or `wifi_password` on public room endpoints; only return them from `/api/bookings/lookup` when `status IN ('confirmed', 'checked_in')` and within T-24h of `check_in` through `check_out`.
- **Guest UI:** Mobile-first **Arrival Guide** card inside `/manage-booking` with tap-to-copy Wi-Fi & door PIN, parking/building entry steps, and checkout checklist.
- **Admin UI:** Editable Wi-Fi/guidebook fields in `/admin/rooms/[id]/edit` and per-booking door PIN generator (with optional Seam/August/Yale webhook hook) in `/admin/bookings`.

---

## Phase 13: Flexible Dates Search (`±1 / ±3 / ±7 days`) & Monthly Rate Calendar

### Goals
Capture travelers whose dates are flexible by surfacing available alternative windows and a month-view lowest nightly rate calendar.

### API & UI Touchpoints
- **API:** Extend `/api/rooms/search` and `/api/rooms/[id]/availability` with optional `flexDays` (`0 | 1 | 3 | 7`) and a lightweight monthly nightly-rate grid computed via `calculateDynamicStayPricing`.
- **Guest UI:** Add flexibility pills (`Exact dates`, `±1 day`, `±3 days`, `±7 days`) in `AvailabilitySearchBar` and render per-day rates inside `AvailabilityDatePicker`.

---

## Phase 14: Multi-Currency Display Switcher & Saved Wishlists

### Goals
Improve conversion for US and international guests with estimated prices in `CAD` / `USD` / `EUR` / `GBP` (settling in `CAD` via Square) and let guests save/share favorite suites.

### Architecture
- **Currency Switcher:** Lightweight `CurrencyContext` + cached exchange-rate endpoint (`/api/currency/rates` with safe static fallback rates) displaying estimated converted totals alongside a clear *"Charged in CAD"* disclosure at checkout.
- **Wishlists:** Heart toggle on `RoomCard` and `/rooms/[id]` backed by `localStorage` (plus optional `saved_suites` sync for signed-in guests) and a shareable `/rooms?wishlist=id1,id2` shortlist URL.

---

## Phase 15: Granular Review Sub-Ratings, Guest Photos & Public Host Replies

### Goals
Bring suite reviews up to Airbnb trust standards with category scores, optional guest stay photos, and official concierge responses.

### Schema (`supabase/migrations/YYYYMMDD_review_enhancements.sql`)
- Add columns to `public.suite_reviews`: `rating_cleanliness`, `rating_location`, `rating_checkin`, `rating_value` (`smallint 1..5`), `photo_urls` (`jsonb DEFAULT '[]'`), `host_reply` (`text`), `host_replied_at` (`timestamptz`).

### UI Touchpoints
- **Guest UI:** Category rating bars and hotel reply callout inside `SuiteReviewsSection` on `/rooms/[id]`, plus optional photo upload in the verified-stay review submission form.
- **Admin UI:** Inline **Reply to Review** editor inside `/admin/inquiries` (Reviews tab).

---

## Phase 16: Security Deposit Pre-Authorization & Post-Stay Incidentals Ledger

### Goals
Allow the hotel to place a refundable card hold via Square (`autocomplete: false`) at check-in, auto-release it upon clean housekeeping inspection, and cleanly bill post-stay incidentals (minibar, late checkout, damages).

### Schema (`supabase/migrations/YYYYMMDD_security_deposits.sql`)
- Create `public.booking_incidentals` (`id`, `booking_id`, `description`, `amount_cents`, `status` `'authorized' | 'captured' | 'released' | 'charged'`, `square_payment_id`, `created_by`, `created_at`).
- Add `security_deposit_cents integer NOT NULL DEFAULT 0` to `public.hotel_settings`.

### API & UI Touchpoints
- **API:** Admin-gated endpoints to create a Square uncaptured authorization (`autocomplete: false`), release/cancel hold (`payments.cancel`), or capture partial/full incidental amount (`payments.complete`) with itemized folio line items.
- **Admin UI:** **Security Hold & Incidentals** panel inside `/admin/bookings` and `/folio/[id]`.

---

## Phase 17: Co-Traveler Split Payment & Shared Group Itinerary

### Goals
Extend **Phase 9 (Multi-Suite Group Cart)** so the primary booker can invite co-travelers to view the shared itinerary and pay their suite's share on their own card.

### Schema (`supabase/migrations/YYYYMMDD_split_payments.sql`)
- Create `public.group_payment_shares` (`id`, `booking_group_id`, `booking_id`, `guest_name`, `guest_email`, `amount_cents`, `status` `'pending' | 'paid' | 'expired'`, `square_payment_id`, `paid_at`).

### Flow
- Primary guest selects **"Split Payment with Co-Travelers"** on `/checkout/group`, pays their own share immediately, and the system emails HMAC-signed payment links to each co-traveler (backed by the existing Square balance-link & `booking_payments` ledger pipeline).

---

## Phase 18: Interactive Neighborhood Map, SMS Notifications & ID / E-Signature Verification

### Goals
Round out mobile travel UX and trust with an interactive Chinatown/Gastown map, SMS arrival alerts, and optional pre-arrival identity & e-signature capture.

### Scope
- **Interactive Map:** Mapbox/Leaflet map on `/guide` and `/rooms` pinning 142 East Pender Street, SkyTrain stations, dining, and walking times.
- **SMS Notifications:** Optional Twilio credentials in `/admin/settings` (Vault-encrypted) for T-24h door-code SMS and suite-ready alerts.
- **ID & E-Signature:** Optional pre-arrival drawn signature canvas (`signature_data_url` or storage path) and admin-only encrypted ID verification upload inside `PreArrivalCheckInPanel` (strict admin-only storage RLS + scheduled auto-purge after checkout).

---

## Verification Standards for Every Phase
Before committing any phase to `main`:
1. Pure domain logic lives in `*Utils.ts` with relative `.ts` imports and dedicated Node 22 native tests (`npm test`).
2. Every new table/column has an idempotent migration in `supabase/migrations/` and matching fallback seed/backfill in `src/lib/localSupabaseAdapter.ts` (consider refactoring `localSupabaseAdapter.ts` into smaller domain seed modules as phases grow).
3. Zero ESLint errors, zero TypeScript errors (`npx tsc --noEmit`), and clean production compilation (`npm run build`), enforced automatically by `.github/workflows/ci.yml`.
