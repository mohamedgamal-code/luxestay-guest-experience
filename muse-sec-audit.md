# Boutique Hotel (LuxeStay / Pender & Silk) — Code Audit Report

**Repo:** https://github.com/kielforeman-collab/boutique-hotel
**Audit date:** 2026-12-07 (America/Vancouver)
**HEAD commit:** `d7f5847a3344c6c8c66b057d007bfd5d078f185f` — "docs: add new-features-plan.md for Phases 5-10 roadmap" (2026-12-07 07:58 UTC)
**Branch:** `main`
**Local working copy:** `~/workspace/boutique-hotel/` (read-only audit clone). **Filed as:** `muse-sec-audit.md` in this repo.
**Scope:** full read-only audit, priority on **bugs and security issues**. No repo changes of any kind were made.

## Inventory (brief)

| Metric | Value |
|---|---|
| Files in repo (excl. `.git`) | 186 |
| Total size (excl. `.git`) | 8.7 MB (19 MB incl. `.git`) |
| Source lines (`src/` + `supabase/`, TS/TSX/SQL) | 40,706 |
| Routes (from production build) | 16 admin pages, 14 public pages, 19 API routes |
| Migrations | 8 files, 1,264 lines, 19 tables |
| Tests | 10 suites, 29 tests, all pure-function utils |

**Stack (verified, with corrections to the brief):** Next.js **16.5.0** (not 15), React 19.3.1, TypeScript 6.0.3, Tailwind v4, Supabase (Auth/Postgres/Vault), Square SDK 46.1.0, integer-cent CAD. **NextAuth v5 is not present anywhere** — auth is Supabase Google OAuth only; the README badge claiming it is wrong. No CI (`.github/`), no `vercel.json`/cron.

---

# A. Security issues

## A1. HIGH — First Google sign-in becomes admin (privilege-escalation race on fresh projects)

- `supabase/migrations/20261206_square_payments.sql:28-51` — `handle_new_user()` trigger: `CASE WHEN has_admin THEN 'user' ELSE 'admin' END`. The very first user to sign up gets `admin`.
- There is **no invite-only flow anywhere** (no `inviteUserByEmail`/`admin.createUser`/`signUp` calls in `src/`), **no `supabase/config.toml`** to disable public sign-up, and login is open Google OAuth (`src/app/(auth)/login/page.tsx:51`).
- Consequence: on a fresh deploy, whoever Google-signs-in first — before the owner — gets full admin, including the `/admin/setup` 1-click migration installer and Square Vault secret writes.
- Fix: disable public sign-up in Supabase Auth settings (or enable "confirm email" + allowlist), create the first admin via the Supabase dashboard / service-role invite, and remove or gate the first-user-admin trigger (e.g. only promote when a setup flag is set by the deployer).

## A2. HIGH — Guest-token HMAC secret falls back to public/derivable material

- `src/lib/guestToken.ts:8-18` — `getGuestTokenSecret()`:
  `GUEST_TOKEN_SECRET || SUPABASE_SERVICE_ROLE_KEY || NEXT_PUBLIC_SUPABASE_ANON_KEY || "pender-and-silk-local-dev-guest-secret-v1"`.
- `GUEST_TOKEN_SECRET` appears **nowhere** in `.env.example`, `README.md`, or `new-features-plan.md`, so in practice the secret is derived from the service-role key (key reuse — rotating the service key silently invalidates all guest links, and the HMAC secret is not independently rotatable). Worse, if the service-role key is ever absent, the chain falls through to the **public anon key** (anyone can derive it and forge guest tokens) and finally to a **hardcoded default readable in the repo**.
- Guest tokens gate folio access, balance payment, cancellation, reschedule, and reviews (`src/app/folio/[id]/page.tsx:95`, `src/lib/services/bookingAction.ts`, `src/app/api/bookings/reschedule/route.ts`, `src/app/api/reviews/route.ts`). A forged token = full guest self-service access to any booking whose email is known.
- Fix: make `GUEST_TOKEN_SECRET` a required env var; **fail closed** in production when unset (throw at boot, never fall back to anon key or a hardcoded default). Generate with `openssl rand -hex 32`, document it in `.env.example`, and rotate independently of Supabase keys.

## A3. HIGH — Booking lookup loads the entire bookings table (and 500 users) per request

- `src/app/api/bookings/lookup/route.ts:66-96` — `admin.from("bookings").select("*, rooms(...)")` with **no filter, no `.limit()`**, then an in-memory `.find()`; plus `admin.auth.admin.listUsers({ perPage: 500 })` on every lookup.
- Consequences: (a) PostgREST's default 1,000-row cap means **lookups silently stop finding older bookings once the table passes 1,000 rows**; (b) every lookup pulls all guest PII (names, emails, phones, special requests) into server memory; (c) latency and memory grow linearly with the business.
- Fix: query by indexed columns — `eq("confirmation_code", …)` (unique index `idx_bookings_confirmation_code_unique` already exists) with a fallback email-scoped query, and look up the single user by ID instead of `listUsers`. A DB index on `LOWER(guest_email)` already exists (`idx_bookings_guest_email_lookup`).

## A4. MEDIUM — Charge-route idempotency early-return does not verify ownership

- `src/app/api/payments/square/charge/route.ts:178-204` — if a `booking_payments` row matches the client-supplied `idempotencyKey` and is `completed`, the route returns that booking's ID, confirmation code, and a fresh guest token **without checking that the requester (user/email) owns that booking**. The key is a client-generated UUID; reuse across different guest details is not scoped.
- Fix: scope the idempotency lookup to the requesting user/email before returning another booking's token and confirmation code.

## A5. LOW — In-memory per-instance rate limiter

- `src/lib/security.ts` (sliding-window `Map`): on Vercel each serverless instance has its own store, so limits don't aggregate; keys derived from `x-forwarded-for` first entry (`src/app/api/payments/square/charge/route.ts` `getClientIp`) are spoofable. Adequate as a backstop, not as real abuse protection. Consider Upstash Ratelimit or Supabase-based limiting for payment/lookup endpoints.

## A6. LOW — Internal error details leak to clients

- `src/app/api/payments/square/charge/route.ts` returns `bookingError?.message`; `src/app/api/reviews/route.ts` and `src/app/api/bookings/reschedule/route.ts` return raw `error?.message` / `updateErr.message`; `src/lib/square.ts` `formatSquareError` returns `err.message` verbatim for non-Square errors (500). These can expose DB/schema details. Return generic messages to clients and log the detail server-side.

## A7. LOW — CSP allows `'unsafe-inline'` scripts in production

- `next.config.ts:7-8` — `script-src 'self' 'unsafe-inline' …` and `style-src 'unsafe-inline'`. Understandable for Square's SDK, but it weakens XSS defence. Prefer nonces/hashes for first-party inline scripts; keep `unsafe-inline` only where Square requires it and document why.

## A8. LOW — `next.config.ts:49` hardcodes one Supabase project ref

- `remotePatterns` pins `njsqnvksvmrkrgywrpqr.supabase.co`. Any other Supabase project (staging, a re-provisioned project) silently fails to serve storage images, and the live project ref is baked into the repo. Parameterise via env or a wildcard `*.supabase.co` pattern.

## A9. LOW — `email_logs` stores full HTML email bodies indefinitely

- `src/lib/services/emailService.ts:120` inserts `html_body` (with guest PII) into `email_logs`, no retention/TTL. Add a retention policy (e.g. 90 days) or store only metadata + a hash.

## A10. LOW — Guest lookup also accepts an 8-char UUID prefix as a confirmation code

- `src/lib/services/guestBookingUtils.ts` `bookingMatchesGuestLookup` accepts an 8-char UUID prefix as a confirmation code — combined with a known email this is a 32-bit guessable factor; rate limiting (12/5 min per IP+email) mitigates it, but prefer code-only matching.

### Security checks that passed (verified, no finding)

- **No hardcoded secrets.** Grep for `sk_live`, `sq0atp-`, `sq0csp-`, private keys, `ghp_`, `AKIA…` found nothing.
- **Vault RPCs locked down.** `upsert_hotel_secret` / `read_hotel_secret` are `SECURITY DEFINER` with `REVOKE … FROM anon, authenticated` and `GRANT … TO service_role` only (`supabase/migrations/20261206_square_payments.sql:159-210`).
- **Channel API keys hashed + timing-safe.** SHA-256 hash storage and `timingSafeEqual` comparison (`src/lib/services/channelService.ts:47-60,111-131`); iCal URLs HMAC-signed.
- **RLS on all 19 tables.** Bookings/payments/refunds are service-role-only for writes, with owner-or-admin read policies; `square_webhook_events` has zero client policies.
- **Admin surface consistently guarded.** Proxy middleware enforces admin role on `/admin/*` (`src/proxy.ts`), and all 9 admin server-action modules independently check the admin role.
- **No `eval` / `new Function`; `dangerouslySetInnerHTML` only for JSON-LD via `JSON.stringify`** (`src/app/layout.tsx:90`, `src/app/rooms/[id]/layout.tsx:90`).
- **Good security headers.** CSP (Square-aware), HSTS (2y, preload), `X-Frame-Options: SAMEORIGIN`, `nosniff`, restrictive `Permissions-Policy` (`next.config.ts`).
- **Zod validation on every public API route and server action.**

---

# B. Bugs and correctness issues

## B1. MEDIUM — Webhook idempotency row is written *before* processing, so a mid-processing failure is lost forever

- `src/app/api/webhooks/square/route.ts:126-160` — the `square_webhook_events` upsert (`status: "processed"`, `ignoreDuplicates: true`) happens before the payment/refund handling. If the handler then throws (DB error, etc.), the catch returns 500 — but the event row already exists, so Square's retry hits the duplicate path and returns `{received: true, duplicate: true}` **without reprocessing**. A payment/refund update can be silently dropped.
- Fix: insert with `status: "received"`, set `"processed"` only after successful handling (or delete the row on failure so the retry reprocesses). Keep the upsert as the dedupe guard, but don't mark processed prematurely.

## B2. MEDIUM — Cancellation can strand a booking in `cancelling` with no recovery path

- `src/lib/services/bookingAction.ts:240` (lock to `cancelling`), `:332-341` (rollback to `confirmed` only `if refundedCents === 0`). If a Square refund partially succeeds and a later chunk fails, the booking stays in `cancelling` permanently: it is not an occupancy status (inventory freed), not cancellable again (only `confirmed` can cancel), and no admin UI lists or resolves `cancelling` bookings (`src/lib/services/calendarUtils.ts:13` has `cancelling: new Set([])` — unrendered).
- Fix: add a `cancelling` reconciliation — e.g. a timed job or admin action that re-attempts remaining refunds or rolls back to `confirmed`; surface `cancelling` bookings in `/admin/bookings` with an alert.

## B3. MEDIUM — Rescheduling to cheaper dates reports a credit but never refunds it

- `src/app/api/bookings/reschedule/route.ts:199,215,274` — `creditDueCents = max(0, paid - newTotal)` is computed and returned, but no refund is issued and nothing tells the guest how the credit is handled. A guest who shortens a stay overpays with no automatic remedy.
- Fix: either auto-refund `creditDueCents` via the existing `issueSquareRefundsForAmount` path, or apply it as a stored credit and state that clearly in the response/UI.

## B4. MEDIUM — Promo-code usage limit has a check-then-act race (over-redemption)

- `src/lib/services/revenueUtils.ts:219` checks `times_used >= max_uses` at pricing time, but `src/lib/services/revenueService.ts:144-158` increments with read-modify-write (`update({ times_used: promo.times_used + 1 })`). Two concurrent bookings can both pass the check at `max_uses - 1` and both redeem.
- Fix: atomic increment — `UPDATE promo_codes SET times_used = times_used + 1 WHERE id = … AND (max_uses IS NULL OR times_used < max_uses)` (or a SECURITY DEFINER RPC returning whether the increment succeeded), and re-check after increment.

## B5. MEDIUM — Charge retry after a crash can create a duplicate booking hold

- `src/app/api/payments/square/charge/route.ts:178-204` — an existing `booking_payments` row in `pending` status is ignored by the idempotency check (only `completed` short-circuits), so a retry after a crash between booking-insert and Square-charge proceeds to create a new booking hold instead of returning/resuming the existing one.
- Fix: on `pending`, return the existing hold (or its failure) instead of creating a new booking.

## B6. LOW — Reviews can be filed before the stay, still labelled "verified"

- `src/app/api/reviews/route.ts` accepts statuses `confirmed`, `checked_in`, `checked_out` and hardcodes `is_verified: true`. A guest can post a "verified stay" review before ever staying. Restrict to `checked_out` (or label pre-stay reviews distinctly).

## B7. LOW — Confirmation email can be sent twice on concurrent rollups

- `src/lib/services/bookingLedger.ts` `recomputeBookingRollup` sends the confirmation email on the `pending_payment → confirmed` transition; two concurrent rollups could both see the pre-confirm state and send twice. A sent-flag or idempotent email-log check would close this.

## B8. LOW — Date-validation grace allows a "yesterday" check-in

- `src/lib/services/pricing.ts` `parseAndValidateStayDates` allows check-in "yesterday" (UTC − 1 day grace for western timezones) — intentional, but it means a same-day-late booking for yesterday's date can be created in some timezones; confirm this grace is deliberate.

### Correctness that was verified and holds up

- **Double-booking is structurally prevented.** Half-open `[check_in, check_out)` overlap logic (`src/lib/services/availabilityUtils.ts:12-23`), a Postgres `btree_gist` exclusion constraint covering `confirmed`/`pending_payment`/`checked_in` (`20261207_pms_operations_channels.sql`, re-issued after the first migration), plus a `prevent_booking_on_room_block()` trigger — defence in depth, and the charge route correctly maps `23P01` to HTTP 409.
- **Money math is integer-cent and drift-free.** `splitInclusiveTotalCents` (`src/lib/services/pricing.ts`) guarantees `subtotal + taxes + fees == total` penny-for-penny; Square orders are built from the same line items (`src/lib/square.ts` `buildSquareOrderInput`).
- **Square webhook handling is otherwise careful.** HMAC verification against both sandbox and production keys, idempotency table, monotonic status guards (never downgrades completed/refunded), dashboard-refund reconciliation, dispute handling. (See B1 for the one ordering flaw.)
- **Cancellation/refund flow is unusually thorough.** Atomic `confirmed → cancelling` lock, deterministic UUID idempotency keys per refund chunk, pre-reserved refund ledger rows with unique-key dedupe, 24-hour policy with timezone-aware check-in math (`getZonedCheckInDate`).
- **Resilience by default.** Settings load falls back to sane defaults when the DB is unavailable (`src/lib/services/settingsService.ts`), which is why the production build succeeds with no env vars; the `/setup` bootstrap flow redirects when keys are missing instead of crashing.
- **Tests, types, lint, build all green** (see §D) — 29 unit tests covering the pure pricing/availability/promo/calendar logic.

---

# C. Documentation and process gaps

## C1. MEDIUM — README/docs claim NextAuth v5; actual auth is Supabase Google OAuth

- `README.md:11` badge: "Auth — NextAuth v5". No `next-auth` dependency or code exists. Also `package.json` still names the app `my-next-app` v0.1.0, and the brief's "Next.js 15" is stale — installed is **Next.js 16.5.0**.
- Fix: correct the badge/docs, rename the package, and correct any client-facing material that promises NextAuth.

## C2. MEDIUM — No CI and no scheduled jobs: tests/build/lint are unenforced, and timed features have no trigger

- No `.github/` workflows, no `vercel.json` cron. `npm test` / `tsc` / `lint` / `build` all pass today, but nothing enforces them on push. Concretely: the iCal channel sync (`src/app/api/channels/sync/route.ts`, bearer-token protected) and pre-arrival emails (`sendPreArrivalEmail`, only callable manually from `src/lib/services/adminHousekeepingAction.ts:123`) have **no scheduler**, so they only run when someone triggers them.
- Fix: add a minimal GitHub Actions workflow (install → test → tsc → lint → build) and a `vercel.json` cron (or document manual sync) for channel sync and any future timed email.

## C3. LOW — Dead code and unused dependencies

- `src/lib/supabase.ts` — placeholder client (`https://placeholder.supabase.co`), zero imports anywhere.
- `babel-plugin-react-compiler` in devDependencies with no config referencing it.
- Fix: delete the dead module and the unused dep.

## C4. LOW — README screenshots (5.6 MB) ship in `public/`

- `public/screenshots/*.png` (7 files, ~5.6 MB) are referenced only by `README.md`; they are still deployed with the site. Move them out of `public/` (e.g. `docs/`) or accept the bloat.

---

# D. Verification performed (this audit)

Ran locally in the clone (dependencies installed with `npm ci`, 532 packages; `node_modules/` and `.next/` are git-ignored, repo tree untouched, `git status` clean):

| Check | Result |
|---|---|
| `npm test` (node --test) | **29/29 pass**, 10 suites, ~3.2 s |
| `npx tsc --noEmit` | **Clean, exit 0** |
| `npm run lint` (ESLint 9, flat config) | **Clean, exit 0** |
| `npm run build` | **Success**, ~79 s, all 50 routes compile; largest client chunk 267 KB, `.next/static` 2.3 MB |
| Secret grep (`sk_live`, `sq0atp-`, `sq0csp-`, private keys, `ghp_`, `AKIA…`) | **No hardcoded secrets found** |
| `dangerouslySetInnerHTML` / `eval(` | Only JSON-LD via `JSON.stringify` (safe); no `eval` / `new Function` |
| Raw `<img>` vs `next/image` | 0 raw `<img>`, `next/image` used in 10 files; hero is AVIF (454 KB) |

### Not verified (no credentials, no live access)

- No live Supabase project, Square account, Resend key, or Vercel deployment was available, so **no live behaviour was tested**: no real payment, webhook delivery, email send, or auth flow.
- No PageSpeed/Lighthouse run (live URL not probed).
- Domain ownership of `penderandsilk.ca` / `luxestay-guest-platform.vercel.app` not checked.
- Tax rates (GST 5% / BC PST 8% / MRDT 3% defaults) not verified against current BC law.
- JSON-LD amenity claims (Cedar Sauna & Gym, Dim Sum Parlour & Tea Room, Gigabit Wi-Fi) are content claims, not verified.
- Placeholder contact defaults are unverified: phone `+1 604 555 0142` (555 = fictional range), email `concierge@penderandsilk.ca` (`src/lib/types/payments.ts` `DEFAULT_HOTEL_SETTINGS`).

---

# E. Phases 5–10 plan (`new-features-plan.md`) — feasibility & risks

The plan is well-structured and correctly reuses existing patterns (HMAC guest tokens, Zod, `*Utils.ts` + node tests, idempotent migrations, local-adapter fallback). Risks per phase:

| Phase | Verdict | Main risks |
|---|---|---|
| 5 — Pre-arrival check-in | **Straightforward.** Small schema addition, reuse guest-token auth. | Valet plate + preferences are PII — keep admin-only RLS. Needs a trigger for the pre-arrival email or it stays manual (see C2). |
| 6 — Waitlist alerts | **Feasible, with a race.** Hooking `cancelBooking` is the right trigger. | (a) With default `outbox_only` email, "auto-notify" silently logs instead of sending — Resend must be configured for this to work at all. (b) Notifying *all* overlapping waitlisters for one freed room creates a stampede; consider a short exclusive hold or notify-one-at-a-time. (c) Needs a unique index on `(room_id, guest_email, check_in, check_out)` to make the planned dedupe real. |
| 7 — Gift cards / vouchers | **Highest-risk phase.** Custom ledger + partial redemption + "$0 Square bypass". | (a) Redemption must be atomic (`UPDATE … WHERE remaining >= amount`) or two concurrent checkouts double-spend one voucher — same TOCTOU class as B4. (b) Voucher codes (`GIFT-PS-XXXXXX`, 6 chars) need rate-limited validation like confirmation codes. (c) Cancellation must reverse redemptions back to the voucher, not to cash — design the reversal ledger now. (d) The $0-bypass path must still create the booking hold + ledger rows through the same code path as paid checkout, or it will drift. |
| 8 — Guest CRM / VIP | **Straightforward.** Aggregation by normalised email. | Preferences can include health-adjacent data (allergies) — treat as sensitive PII, admin-only, no export without purpose. Lifetime-spend must use *net* paid (paid − refunded), not gross. |
| 9 — Group cart | **Hardest phase.** Multi-suite atomic holds + one Square payment. | (a) `booking_payments` is per-booking; a single group payment needs an allocation model, and refunds/rollups assume one payment per booking — design this before building. (b) Rollback if one suite fails the exclusion constraint: the plan says "rolling back all holds" — implement as a single DB transaction or compensating deletes, not best-effort. (c) Promo/addon semantics per suite vs per group must be specified. |
| 10 — Multi-language (EN/FR/Traditional Chinese) | **Feasible for content, weak for SEO as specified.** | Cookie-only locale (`ps_locale`) is invisible to crawlers — translated pages won't be indexed and there are no `hreflang` alternates. Use locale-prefixed routes (`/fr`, `/zh-Hant`) with canonicals + hreflang if SEO matters. Also scope explicitly: checkout, Square errors, emails, and admin stay English unless the plan covers them; date/currency formatting must use `Intl` per locale. |
| Cross-cutting | — | Every phase must extend `src/lib/localSupabaseAdapter.ts` (already 1,247 lines duplicating schema/seed logic) — this is a growing maintenance tax. Consider generating the local seed from migrations or dropping the adapter. The plan's "zero tsc/eslint errors + `npm run build`" gate is good; add the missing CI (C2) so the gate actually runs. |

---

# F. Recommended next steps (in order)

1. **A1:** Lock down first-admin — disable public sign-up / create the owner admin out-of-band before launch; remove or gate the first-user-admin trigger.
2. **A2:** Require `GUEST_TOKEN_SECRET` in production; fail closed, add to `.env.example`, rotate.
3. **A3:** Rewrite booking lookup as indexed queries (confirmation code first, email-scoped fallback); drop the full-table scan and `listUsers`.
4. **A4:** Scope charge-route idempotency returns to the requesting user/email.
5. **B1:** Fix webhook idempotency ordering (received → processed).
6. **B2 + B3:** Add a `cancelling` reconciliation path and auto-refund (or explicit stored-credit) on cheaper reschedules.
7. **B4:** Atomic promo increment; same pattern ready for Phase 7 voucher redemption.
8. **C1/C2:** Correct the README (NextAuth badge, package name, Next.js 16), add GitHub Actions CI and a `vercel.json` cron for channel sync.
9. **Before launch:** verify live — real Square sandbox payment + webhook, Resend email delivery, Google sign-in as a non-admin, and the `penderandsilk.ca` domain/DNS; confirm BC tax rates and that the placeholder phone `+1 604 555 0142` / `concierge@penderandsilk.ca` are replaced with real contact details.
