# 🏨 Pender & Silk — Boutique Hotel Direct Booking & PMS Platform

<div align="center">

<br />

[![Framework](https://img.shields.io/badge/Framework-Next.js_16.5-black?style=for-the-badge&logo=next.js)](https://nextjs.org)
[![Database](https://img.shields.io/badge/Database-Supabase_PostgreSQL-emerald?style=for-the-badge&logo=supabase)](https://supabase.com)
[![Auth](https://img.shields.io/badge/Auth-Supabase_Google_OAuth-3ecf8e?style=for-the-badge&logo=supabase)](https://supabase.com/docs/guides/auth)
[![Payments](https://img.shields.io/badge/Payments-Square_CAD-006aff?style=for-the-badge&logo=square)](https://developer.squareup.com)
[![Language](https://img.shields.io/badge/Language-TypeScript-blue?style=for-the-badge&logo=typescript)](https://www.typescriptlang.org)

<p align="center">
<strong>
A full-stack heritage boutique hotel direct-booking engine and Property Management System (PMS) —
combining Square CAD payments, dynamic revenue management, channel syncing, and front-desk operations.
</strong>
<br />
Built with <b>Next.js 16.5 (App Router)</b>, <b>React 19</b>, <b>TypeScript</b>, <b>Supabase</b>, and <b>Square</b>.
</p>

</div>

---

## 🧠 Project Overview

**Pender & Silk** is a production-oriented boutique hotel web platform and operations PMS.

The guest storefront enables visitors to:
- 🏨 Explore curated heritage suites with live date availability, occupancy filtering, and verified guest reviews.
- 💳 Reserve direct stays with **Square CAD Payments** (Card, Apple Pay, Google Pay, Hosted Checkout Links, 1-night deposit or pay-in-full, Flexible / Advance Purchase / Bed & Breakfast rate plans, promo codes, and stay add-ons).
- 🔑 Manage reservations with or without an account via `/manage-booking` (confirmation code + email lookup, self-service date rescheduling with automatic Square overpayment refunds, balance payment links, policy-driven cancellations, and printable tax invoice folios).
- 🛎️ Explore the Vancouver Chinatown neighbourhood guide, property policies, and concierge inquiry portal.

While giving hotel staff a complete **Admin PMS** (`/admin/*`):
- 📅 Visual drag-and-filter Tape Chart (`/admin/calendar`), manual bookings, room blocks, check-in / check-out / no-show workflows, and stuck-cancellation recovery.
- 🧹 Live Housekeeping Readiness Board (`/admin/housekeeping`) with automated dirty-on-checkout tracking and pre-arrival email triggers.
- 💰 Dynamic Pricing, Promo Codes & Curated Add-Ons (`/admin/pricing`), Revenue & Occupancy Reports (`/admin/reports`), and OTA iCal Channel Sync (`/admin/channels`).
- 🔐 Encrypted **Supabase Vault** storage for Square tokens, webhook signature keys, Resend API keys, and channel secrets.

---

## 📂 Project Structure

Organized following the **Next.js 16 App Router** architecture:

```bash
src/
├── app/
│   ├── (auth)/               # Google OAuth Sign-In (Supabase SSR Auth)
│   ├── admin/                # Role-Protected Admin PMS (Dashboard, Calendar, Bookings, Rooms, Pricing, Housekeeping, Channels, Inquiries, Reports, Setup)
│   ├── api/                  # Square Payments & Webhooks, Availability, Guest Lookup, Rescheduling, Reviews, Inquiries, iCal Feed & Sync
│   ├── checkout/[id]/        # Dynamic Square Checkout Flow
│   ├── folio/[id]/           # Printable Guest Tax Invoice Folio
│   ├── guide/                # Heritage Neighbourhood Digital Guide
│   ├── manage-booking/       # Passwordless Guest Self-Service Portal
│   ├── profile/              # Authenticated Guest Dashboard (My Stays)
│   ├── rooms/                # Suite Browsing & Detail Pages
│   └── setup/                # Guided Bootstrap Setup Wizard
├── components/               # Reusable Storefront & Admin PMS Components
├── lib/
│   ├── services/             # Pure Domain Logic (*Utils.ts + Node Unit Tests) & Server Services
│   ├── types/                # Shared TypeScript Interfaces & Zod Schemas
│   ├── guestToken.ts         # HMAC-SHA256 Guest Reservation Tokens
│   ├── security.ts           # Rate Limiting & Deterministic Idempotency Helpers
│   └── square.ts             # Square SDK v46 Client & Tax-Inclusive Order Builder
└── proxy.ts                  # Route Protection & Security Headers (CSP, HSTS)
```

---

## 🗄️ Step-by-Step Supabase Setup

Pender & Silk uses **Supabase** for PostgreSQL, Guest/Admin Auth (Google OAuth), Room Photo Storage, and encrypted **Supabase Vault** storage for Square and Resend secret keys.

1. **Create a Supabase Project**
   - Sign in at [supabase.com/dashboard](https://supabase.com/dashboard) and click **New Project** (choose **Canada (Central)** for Canadian properties).
2. **Configure Environment Variables** (see [`.env.example`](./.env.example))
   - `NEXT_PUBLIC_SUPABASE_URL` — Supabase Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase Publishable / `anon` key
   - `SUPABASE_SERVICE_ROLE_KEY` — Supabase Secret / `service_role` key *(server-side only)*
   - `GUEST_TOKEN_SECRET` — Dedicated random 32+ byte secret (`openssl rand -hex 32`) required in production for signing `/manage-booking` HMAC guest tokens
   - `NEXT_PUBLIC_SITE_URL` — Canonical site origin (e.g. `https://penderandsilk.ca`)
   - `CRON_SECRET` — Optional Bearer secret used by Vercel Cron (`vercel.json`) to trigger `/api/channels/sync` every 30 minutes
3. **Run Database Migrations**
   - Apply all SQL files in [`supabase/migrations/`](./supabase/migrations/) in chronological order (including `20261214_security_hardening.sql`), or run the setup wizard at `/admin/setup`.
   - All newly signed-up accounts receive the `'user'` role by default.
4. **Promote Your First Owner Account to Admin (Out-of-Band)**
   - After signing in once with Google, promote your owner account in Supabase **SQL Editor**:
     ```sql
     SELECT public.promote_user_to_admin('owner@penderandsilk.ca');
     ```
5. **Enable Google Sign-In & Redirect URL**
   - In Supabase, go to **Authentication → Providers → Google**, toggle it on, and configure your Google OAuth Client ID & Secret.
   - Under **Authentication → URL Configuration**, set **Site URL** and add `https://your-domain.com/auth/callback` (and `http://localhost:3000/auth/callback` for local development).

---

## ⚡ Deploy & Local Development

### Deploy to Vercel

1. Import the repository in Vercel and configure the environment variables listed in [`.env.example`](./.env.example).
2. Scheduled iCal channel syncing is configured in [`vercel.json`](./vercel.json) (`*/30 * * * *` → `GET /api/channels/sync` authenticated via `CRON_SECRET` or your Vault cron token).
3. Sign in with your promoted admin account and open **`/admin/setup`** to connect Square Sandbox/Production, register HMAC webhooks, and configure Canadian province taxes & Resend transactional email.

### Run Locally

```bash
git clone https://github.com/kielforeman-collab/boutique-hotel.git
cd boutique-hotel
npm install
npm run dev
```

Without Supabase env vars configured, local development can either bootstrap via **`/setup`** or run in the built-in Local Dev Mode adapter.

### Verification Commands

```bash
npm test              # Node 22 native unit test suite
npx tsc --noEmit      # TypeScript strict check
npm run lint          # ESLint 9 flat config
npm run build         # Production Next.js build
```

All four checks run automatically in GitHub Actions (`.github/workflows/ci.yml`) on every push and pull request to `main`.

---

## 🛠️ Tech Stack

- **Framework:** Next.js 16.5 (App Router + Turbopack + `proxy.ts`), React 19.3, TypeScript 6
- **Styling:** Tailwind CSS 4.3, Radix UI, Lucide Icons, Sonner Toasts
- **Database & Auth:** Supabase (PostgreSQL with `btree_gist` double-booking exclusion constraints, SSR Google OAuth, Row Level Security, Supabase Vault)
- **Payments:** Square Node.js SDK v46 (`SquareClient`), Square Web Payments SDK (Card, Apple Pay, Google Pay, 3DS/SCA), Square Checkout API (Payment Links), HMAC-SHA256 Webhooks, Automated 24h Deposit-Retention & Reschedule Overpayment Refunds
- **Email & Channels:** Resend API (with Vault-stored key & outbox fallback) and RFC-5545 iCal two-way channel sync

---

## 🤝 Contributing
Contributions are welcome! Please feel free to submit a Pull Request.
