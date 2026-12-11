-- LuxeStay: Complete All-in-One Supabase Schema, Vault Secrets & Square Payments Migration
-- Safe to run on BOTH a brand-new empty Supabase project AND an existing LuxeStay database.
-- Run this in Supabase SQL Editor (or via the 1-Click Installer at /admin/setup).

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS supabase_vault CASCADE;

-- ============================================================================
-- 0. Base Tables (profiles, rooms, bookings) + First-User Auto-Admin Trigger
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  full_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
CREATE POLICY "Users read own profile"
  ON public.profiles
  FOR SELECT
  USING (auth.uid() = id);

-- Automatically create a profiles row on signup; the very first user becomes 'admin'
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  has_admin BOOLEAN;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE role = 'admin') INTO has_admin;
  INSERT INTO public.profiles (id, role, full_name, avatar_url)
  VALUES (
    NEW.id,
    CASE WHEN has_admin THEN 'user' ELSE 'admin' END,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name'),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

CREATE TABLE IF NOT EXISTS public.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  price_per_night NUMERIC(10, 2) NOT NULL CHECK (price_per_night > 0),
  category TEXT NOT NULL DEFAULT 'Luxury',
  capacity INTEGER NOT NULL DEFAULT 2,
  image_url TEXT NOT NULL DEFAULT '',
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  check_in DATE NOT NULL,
  check_out DATE NOT NULL,
  total_price NUMERIC(10, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending_payment',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Public storage bucket for room photos (uploads are handled server-side by Admin Server Actions)
INSERT INTO storage.buckets (id, name, public)
VALUES ('room-images', 'room-images', true)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 1. Hotel Settings (Singleton row id = 1, 100% configurable from /admin/settings)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.hotel_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  currency TEXT NOT NULL DEFAULT 'CAD',
  timezone TEXT NOT NULL DEFAULT 'America/Vancouver',
  checkin_hour INTEGER NOT NULL DEFAULT 14 CHECK (checkin_hour BETWEEN 0 AND 23),
  checkout_hour INTEGER NOT NULL DEFAULT 12 CHECK (checkout_hour BETWEEN 0 AND 23),
  free_cancellation_hours INTEGER NOT NULL DEFAULT 24 CHECK (free_cancellation_hours >= 0),
  hold_ttl_minutes INTEGER NOT NULL DEFAULT 15 CHECK (hold_ttl_minutes BETWEEN 5 AND 120),
  require_one_night_deposit BOOLEAN NOT NULL DEFAULT TRUE,
  allow_full_payment_at_checkout BOOLEAN NOT NULL DEFAULT TRUE,
  tax_and_fee_items JSONB NOT NULL DEFAULT '[
    {"id":"gst","name":"GST","rate":0.05,"kind":"tax","active":true},
    {"id":"pst","name":"BC PST","rate":0.08,"kind":"tax","active":true},
    {"id":"mrdt","name":"Municipal & Regional District Tax","rate":0.03,"kind":"tax","active":true}
  ]'::jsonb,
  -- Payment method toggles
  enable_web_payments_sdk BOOLEAN NOT NULL DEFAULT TRUE,
  enable_apple_pay BOOLEAN NOT NULL DEFAULT TRUE,
  enable_google_pay BOOLEAN NOT NULL DEFAULT TRUE,
  enable_hosted_checkout BOOLEAN NOT NULL DEFAULT TRUE,
  enable_guest_balance_links BOOLEAN NOT NULL DEFAULT TRUE,
  -- Public Square config (secret tokens & webhook signature keys live ONLY in Supabase Vault)
  square_environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (square_environment IN ('sandbox', 'production')),
  square_sandbox_app_id TEXT NOT NULL DEFAULT '',
  square_sandbox_location_id TEXT NOT NULL DEFAULT '',
  square_sandbox_webhook_url TEXT NOT NULL DEFAULT '',
  square_production_app_id TEXT NOT NULL DEFAULT '',
  square_production_location_id TEXT NOT NULL DEFAULT '',
  square_production_webhook_url TEXT NOT NULL DEFAULT '',
  -- Hotel branding & footer contact info (editable in /admin/settings)
  hotel_name TEXT NOT NULL DEFAULT 'LuxeStay',
  hotel_tagline TEXT NOT NULL DEFAULT 'An intimate boutique sanctuary where timeless luxury meets effortless modern comfort.',
  contact_phone TEXT NOT NULL DEFAULT '+1 (604) 555-0199',
  contact_email TEXT NOT NULL DEFAULT 'concierge@luxestay.ca',
  contact_address TEXT NOT NULL DEFAULT 'Vancouver, BC, Canada',
  -- Masked last-4 hints for admin GUI display (never contains raw secrets)
  secret_hints JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES auth.users(id)
);

-- Ensure branding columns exist on existing installations
ALTER TABLE public.hotel_settings
  ADD COLUMN IF NOT EXISTS hotel_name TEXT NOT NULL DEFAULT 'LuxeStay',
  ADD COLUMN IF NOT EXISTS hotel_tagline TEXT NOT NULL DEFAULT 'An intimate boutique sanctuary where timeless luxury meets effortless modern comfort.',
  ADD COLUMN IF NOT EXISTS contact_phone TEXT NOT NULL DEFAULT '+1 (604) 555-0199',
  ADD COLUMN IF NOT EXISTS contact_email TEXT NOT NULL DEFAULT 'concierge@luxestay.ca',
  ADD COLUMN IF NOT EXISTS contact_address TEXT NOT NULL DEFAULT 'Vancouver, BC, Canada';

INSERT INTO public.hotel_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.hotel_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read hotel_settings" ON public.hotel_settings;
DROP POLICY IF EXISTS "Admins read hotel_settings" ON public.hotel_settings;
CREATE POLICY "Admins read hotel_settings"
  ON public.hotel_settings
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'admin'
    )
  );

-- Only service_role (via verified Admin Server Actions) may insert/update/delete hotel_settings.
REVOKE INSERT, UPDATE, DELETE ON public.hotel_settings FROM anon, authenticated;

-- ============================================================================
-- 2. Service-Role-Only Supabase Vault RPCs (Encrypted Square Secrets at Rest)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.upsert_hotel_secret(
  p_name TEXT,
  p_secret TEXT,
  p_description TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  existing_id UUID;
BEGIN
  SELECT id INTO existing_id
  FROM vault.secrets
  WHERE name = p_name
  LIMIT 1;

  IF existing_id IS NOT NULL THEN
    PERFORM vault.update_secret(existing_id, p_secret, p_name, p_description);
    RETURN existing_id;
  ELSE
    RETURN vault.create_secret(p_secret, p_name, p_description);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.read_hotel_secret(p_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  val TEXT;
BEGIN
  SELECT decrypted_secret INTO val
  FROM vault.decrypted_secrets
  WHERE name = p_name
  LIMIT 1;
  RETURN val;
END;
$$;

-- Lock Vault RPCs strictly to service_role so anon/authenticated keys can NEVER read or write secrets
REVOKE ALL ON FUNCTION public.upsert_hotel_secret(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_hotel_secret(TEXT, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.read_hotel_secret(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_hotel_secret(TEXT) TO service_role;

-- ============================================================================
-- 3. Extend Bookings Table (CAD Totals, Inclusive Breakdown Snapshot & Holds)
-- ============================================================================
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'CAD',
  ADD COLUMN IF NOT EXISTS nights INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS nightly_rate_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS subtotal_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fee_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS amount_total_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS deposit_required_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS amount_paid_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS amount_refunded_cents BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pricing_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS payment_plan TEXT NOT NULL DEFAULT 'deposit'
    CHECK (payment_plan IN ('deposit', 'full')),
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'deposit_paid', 'paid', 'failed', 'partially_refunded', 'refunded', 'disputed')),
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_valid_dates,
  ADD CONSTRAINT bookings_valid_dates CHECK (check_out > check_in);

-- Prevent double-booking overlapping dates for confirmed stays & active 15-min holds
-- Half-open '[check_in, check_out)' allows same-day checkout & check-in turnover
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_no_room_overlap,
  ADD CONSTRAINT bookings_no_room_overlap
    EXCLUDE USING gist (
      room_id WITH =,
      daterange(check_in::date, check_out::date, '[)') WITH &&
    )
    WHERE (status IN ('confirmed', 'pending_payment'));

CREATE INDEX IF NOT EXISTS idx_bookings_pending_expiry
  ON public.bookings (expires_at)
  WHERE status = 'pending_payment';

CREATE INDEX IF NOT EXISTS idx_bookings_room_dates
  ON public.bookings (room_id, check_in, check_out);

-- ============================================================================
-- 4. Multi-Payment Ledger (1-Night Deposit + Remaining Balance Payment Links)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.booking_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('deposit', 'full', 'balance')),
  method TEXT NOT NULL CHECK (method IN ('square_web', 'square_checkout_link', 'property_manual')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'failed', 'canceled', 'partially_refunded', 'refunded')),
  currency TEXT NOT NULL DEFAULT 'CAD',
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  refunded_cents BIGINT NOT NULL DEFAULT 0 CHECK (refunded_cents >= 0),
  idempotency_key UUID NOT NULL UNIQUE,
  square_payment_id TEXT UNIQUE,
  square_order_id TEXT UNIQUE,
  square_payment_link_id TEXT,
  square_payment_link_url TEXT,
  receipt_url TEXT,
  card_brand TEXT,
  card_last_4 TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_booking_payments_booking_id
  ON public.booking_payments (booking_id);

CREATE INDEX IF NOT EXISTS idx_booking_payments_square_order_id
  ON public.booking_payments (square_order_id)
  WHERE square_order_id IS NOT NULL;

ALTER TABLE public.booking_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own booking_payments" ON public.booking_payments;
CREATE POLICY "Users read own booking_payments"
  ON public.booking_payments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_payments.booking_id
        AND b.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'admin'
    )
  );

-- ============================================================================
-- 5. Refund Audit Ledger (24h Policy Auto-Refunds + Admin Overrides)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.booking_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  booking_payment_id UUID NOT NULL REFERENCES public.booking_payments(id) ON DELETE CASCADE,
  square_refund_id TEXT UNIQUE,
  idempotency_key UUID NOT NULL UNIQUE,
  currency TEXT NOT NULL DEFAULT 'CAD',
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'failed', 'rejected')),
  reason TEXT,
  initiated_by UUID REFERENCES auth.users(id),
  is_admin_override BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_booking_refunds_booking_id
  ON public.booking_refunds (booking_id);

ALTER TABLE public.booking_refunds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own booking_refunds" ON public.booking_refunds;
CREATE POLICY "Users read own booking_refunds"
  ON public.booking_refunds
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_refunds.booking_id
        AND b.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'admin'
    )
  );

-- ============================================================================
-- 6. Webhook Idempotency & Audit Log (Service Role Only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.square_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  merchant_id TEXT,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'processed',
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.square_webhook_events ENABLE ROW LEVEL SECURITY;
-- Zero client policies on square_webhook_events: accessible only via service_role.

-- ============================================================================
-- 7. Expire Stale Pending Holds (Releases Abandoned Checkout Locks)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.expire_stale_booking_holds()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  affected INTEGER;
BEGIN
  UPDATE public.bookings
  SET status = 'expired',
      payment_status = CASE WHEN payment_status = 'pending' THEN 'failed' ELSE payment_status END,
      updated_at = NOW()
  WHERE status = 'pending_payment'
    AND expires_at IS NOT NULL
    AND expires_at < NOW();

  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_stale_booking_holds() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_booking_holds() TO service_role;

-- ============================================================================
-- 8. Explicit RLS Hardening for Legacy bookings & rooms Tables
-- ============================================================================
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

-- Drop any legacy permissive client write policies on bookings
DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'bookings'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.bookings', pol.policyname);
  END LOOP;
END;
$$;

CREATE POLICY "Users and admins read bookings"
  ON public.bookings
  FOR SELECT
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'admin'
    )
  );

-- All booking creation, payment capture, cancellation, and refund updates occur server-side via service_role
REVOKE INSERT, UPDATE, DELETE ON public.bookings FROM anon, authenticated;

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'rooms'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.rooms', pol.policyname);
  END LOOP;
END;
$$;

CREATE POLICY "Public read rooms"
  ON public.rooms
  FOR SELECT
  USING (true);

-- Room creation & deletion run exclusively through verified Admin Server Actions using service_role
REVOKE INSERT, UPDATE, DELETE ON public.rooms FROM anon, authenticated;

