# Boutique Hotel (Pender & Silk) — Code Quality Audit

**Repo:** https://github.com/kielforeman-collab/boutique-hotel
**Audit date:** 2026-12-11 (America/Vancouver)
**HEAD commit:** `3604b5e` — "Implement Phase 11: In-app guest concierge messaging and scheduled templates"
**Scope:** code quality only (structure, type safety, tests, maintainability). Security/bugs were audited 2026-12-07 in `muse-sec-audit.md`.
**Method:** pulled to HEAD, ran test suite + typecheck + lint, measured the codebase, spot-checked patterns. **Filed as:** `muse-quality-audit.md` in this repo.

## State of the repo

- 12 commits since the Dec 7 audit remediation (`1b4d0f8`). Phases 5 (pre-arrival check-in), 6 (waitlist), 7 (gift vouchers), 8 (guest CRM), 9 (group cart), and 11 (guest messaging) are implemented. Phase 10 (multi-language) is not done; a Phases 11–18 roadmap was added.
- 213 source files (TS/TSX/SQL), 54,477 lines (was 40,706 on Dec 7).
- 18 migrations, 30 API routes, 45 service modules.
- Package correctly renamed `pender-and-silk-hotel` v1.0.0; 19 runtime dependencies — lean for the feature set.

## Verification

| Check | Result |
|---|---|
| `npm test` | **46/46 pass**, 16 suites |
| `npx tsc --noEmit` | **Clean, exit 0** |
| `npm run lint` | **Clean, exit 0** (but slow — ~2 min) |

## What's genuinely good

- **Type discipline is excellent.** Zero `any` in the codebase (the two grep hits are a variable named `anySuccess`), zero `@ts-ignore`/`@ts-expect-error`, zero `eslint-disable`, zero `console.log`, zero real TODO/FIXME markers. At 54k lines, that almost never happens by accident.
- **Consistent architecture.** `src/lib/services/` follows a clear pattern across 45 modules: `*Utils.ts` (pure logic, unit-tested), `*Service.ts` (DB/external calls), `*Action.ts` (admin server actions). New phases slot into the same shape instead of inventing new ones.
- **Validation is uniform.** Zod schemas live in the domain utils modules (`CreateWaitlistSchema`, `PreArrivalCheckInSchema`, …) and routes call `safeParse` — schemas sit next to the logic they guard and are testable. Routes without a body (feeds, crons) correctly skip it.
- **Tests grew with features.** 10 suites / 29 tests → 16 suites / 46 tests; every new phase (waitlist, vouchers, CRM, group bookings, messaging, pre-checkin) shipped with a utils test suite.
- **Migrations are idempotent and ordered**, one per feature, matching the plan's verification standards.
- **CI + cron exist** (GitHub Actions test/tsc/lint/build; Vercel cron for channel sync) — the Dec 7 C2 finding is closed.

## Quality concerns, in order

### 1. Giant state-heavy client components (main maintainability risk)
The largest files are admin/storefront client components:
- `BookingCalendarClient.tsx` — 1,668 lines, 35 `useState`
- `checkout/[id]/page.tsx` — 1,615 lines, 26 `useState`
- `AdminSettingsClient.tsx` — 1,447 lines
- `AdminRoomEditorClient.tsx` — 1,395 lines
- `AdminPricingClient.tsx` — 1,343 lines

These work, but 26–35 pieces of local state in one component means every change risks side effects elsewhere in the file, and none of it is unit-testable. The fix isn't a rewrite — it's extracting sub-components and a `useReducer`/custom hook per concern (filters, selection, dialogs) when each file is next touched.

### 2. Test coverage shape: pure utils only
All 46 tests cover pure functions. There are no tests for API routes, server actions, components, or anything touching Supabase/Square — i.e. the highest-risk code (charge route, webhook, cancel/refund, group holds) has no automated regression net beyond typechecking. The pure-logic extraction is good design; the next step is a small set of integration tests around the payment and booking flows with a mocked Supabase client.

### 3. `localSupabaseAdapter.ts` keeps growing (1,304 lines)
It duplicates schema/seed logic so the app runs without Supabase. Every new phase adds to it. It's the single biggest ongoing maintenance tax in the repo — worth either generating the local seed from migrations or deciding the adapter's long-term fate before Phases 12–18 pile on.

### 4. Claim-vs-code gap: audit finding B6 not actually fixed
The Dec 7 remediation commit claims "A1–A10, B1–B7, C1–C4", but `src/app/api/reviews/route.ts` still accepts `confirmed`/`checked_in` bookings and hardcodes `is_verified: true` — a guest can still post a "verified stay" review before staying. Everything else spot-checked from that commit was real; this one slipped. Worth a small fix and a habit of checking the claim list against the diff.

### 5. Minor items
- **Radix duplication:** both the unified `radix-ui` package (label, alert-dialog) and individual `@radix-ui/*` packages (avatar, dropdown-menu, slot) are dependencies. Consolidate to one style; saves bundle and confusion.
- **Three silent `.catch(() => {})`** — all cleanup paths (connection close etc.), acceptable, but silent failures in cleanup hide real errors; a `console.warn` costs nothing.
- **77 `console.error/warn` calls, no structured logger.** Fine at this scale; becomes painful when debugging production payment issues. A tiny logger wrapper would future-proof it.
- **Slow local checks:** lint takes ~2 minutes, tests ~16 s. Slow feedback loops discourage running them; worth checking whether lint is type-aware or scanning `node_modules`-adjacent paths.
- **Guest-token service-key fallback remains** (from the Dec 7 audit): if `GUEST_TOKEN_SECRET` is unset, tokens derive from the service-role key with a console warning. Better than before, still not fail-closed.

## Bottom line

This is unusually disciplined code for its size and build speed — the type safety, naming consistency, and test-per-phase habit are real. The risks are concentration risks, not sloppiness: a handful of 1,300–1,700-line components, an ever-growing local adapter, and no integration tests around money movement. None of these block shipping; all three get more expensive with each new phase, so they're cheapest to address incrementally as those files are touched.
