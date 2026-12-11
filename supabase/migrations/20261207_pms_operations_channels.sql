-- ============================================================================
-- LuxeStay Boutique Hotel — Phase 1 PMS Operations, Reporting & OTA Channels
-- Idempotent migration: safe to run via /admin/setup 1-click installer or
-- directly inside Supabase SQL Editor.
-- ============================================================================

-- ============================================================================
-- 1. Booking Sources & Business Source Attribution
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.booking_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL
    CHECK (category IN ('direct', 'walk_in', 'phone', 'corporate', 'travel_agent', 'ota', 'metasearch')),
  commission_rate NUMERIC(5, 4) NOT NULL DEFAULT 0 CHECK (commission_rate >= 0 AND commission_rate <= 0.5),
  color_hex TEXT NOT NULL DEFAULT '#0f172a',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed canonical booking sources with stable UUIDs
INSERT INTO public.booking_sources (id, code, name, category, commission_rate, color_hex, is_active)
VALUES
  ('22222222-2222-4222-8222-222222222201', 'direct_web',    'Direct Website',    'direct',       0.0000, '#d97706', TRUE),
  ('22222222-2222-4222-8222-222222222202', 'walk_in',       'Walk-In',           'walk_in',      0.0000, '#059669', TRUE),
  ('22222222-2222-4222-8222-222222222203', 'phone',         'Phone Reservation', 'phone',        0.0000, '#0284c7', TRUE),
  ('22222222-2222-4222-8222-222222222204', 'corporate',     'Corporate Account', 'corporate',    0.0000, '#4f46e5', TRUE),
  ('22222222-2222-4222-8222-222222222205', 'travel_agent',  'Travel Agent',      'travel_agent', 0.1000, '#7c3aed', TRUE),
  ('22222222-2222-4222-8222-222222222206', 'google_hotels', 'Google Hotels',     'metasearch',   0.0000, '#2563eb', TRUE),
  ('22222222-2222-4222-8222-222222222207', 'booking_com',   'Booking.com',       'ota',          0.1500, '#1d4ed8', TRUE),
  ('22222222-2222-4222-8222-222222222208', 'airbnb',        'Airbnb',            'ota',          0.1400, '#e11d48', TRUE),
  ('22222222-2222-4222-8222-222222222209', 'expedia',       'Expedia',           'ota',          0.1800, '#ca8a04', TRUE),
  ('22222222-2222-4222-8222-222222222210', 'vrbo',          'VRBO',              'ota',          0.1200, '#0d9488', TRUE)
ON CONFLICT (code) DO NOTHING;

ALTER TABLE public.booking_sources ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage booking_sources" ON public.booking_sources;
CREATE POLICY "Admins manage booking_sources"
  ON public.booking_sources
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- ============================================================================
-- 2. Channel Connections (Per-Suite iCal Feeds, Google Hotel Center & API)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.channel_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID REFERENCES public.rooms(id) ON DELETE CASCADE,
  provider TEXT NOT NULL
    CHECK (provider IN ('airbnb', 'booking_com', 'expedia', 'vrbo', 'google_hotels', 'custom_ical', 'channel_api')),
  display_name TEXT NOT NULL,
  ical_import_url TEXT NOT NULL DEFAULT '',
  export_token_hash TEXT NOT NULL DEFAULT '',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_synced_at TIMESTAMPTZ,
  last_sync_status TEXT NOT NULL DEFAULT 'idle'
    CHECK (last_sync_status IN ('idle', 'success', 'warning', 'error')),
  last_sync_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_channel_connections_room_id
  ON public.channel_connections (room_id);

ALTER TABLE public.channel_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage channel_connections" ON public.channel_connections;
CREATE POLICY "Admins manage channel_connections"
  ON public.channel_connections
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- ============================================================================
-- 3. Channel Sync Audit Logs
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.channel_sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_connection_id UUID REFERENCES public.channel_connections(id) ON DELETE SET NULL,
  direction TEXT NOT NULL CHECK (direction IN ('import', 'export', 'webhook', 'api')),
  status TEXT NOT NULL CHECK (status IN ('success', 'warning', 'error')),
  events_processed INTEGER NOT NULL DEFAULT 0,
  blocks_created INTEGER NOT NULL DEFAULT 0,
  blocks_removed INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_channel_sync_logs_created_at
  ON public.channel_sync_logs (created_at DESC);

ALTER TABLE public.channel_sync_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage channel_sync_logs" ON public.channel_sync_logs;
CREATE POLICY "Admins manage channel_sync_logs"
  ON public.channel_sync_logs
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- ============================================================================
-- 4. Independent Room Blackout / Maintenance / OTA Sync Blocks
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.room_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  block_type TEXT NOT NULL DEFAULT 'maintenance'
    CHECK (block_type IN ('maintenance', 'owner_hold', 'renovation', 'ota_sync')),
  reason TEXT NOT NULL DEFAULT '',
  channel_connection_id UUID REFERENCES public.channel_connections(id) ON DELETE CASCADE,
  external_uid TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT room_blocks_valid_dates CHECK (end_date > start_date)
);

CREATE INDEX IF NOT EXISTS idx_room_blocks_room_dates
  ON public.room_blocks (room_id, start_date, end_date);

CREATE UNIQUE INDEX IF NOT EXISTS idx_room_blocks_channel_uid
  ON public.room_blocks (channel_connection_id, external_uid)
  WHERE channel_connection_id IS NOT NULL AND external_uid IS NOT NULL;

ALTER TABLE public.room_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage room_blocks" ON public.room_blocks;
CREATE POLICY "Admins manage room_blocks"
  ON public.room_blocks
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- ============================================================================
-- 5. Connected / Adjoining Suites
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.room_connections (
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  connected_room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  connection_note TEXT NOT NULL DEFAULT 'Connecting interior door',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, connected_room_id),
  CONSTRAINT room_connections_not_self CHECK (room_id <> connected_room_id)
);

ALTER TABLE public.room_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read room_connections" ON public.room_connections;
CREATE POLICY "Public read room_connections"
  ON public.room_connections
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins manage room_connections" ON public.room_connections;
CREATE POLICY "Admins manage room_connections"
  ON public.room_connections
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'admin'
    )
  );

-- ============================================================================
-- 6. Extend Bookings Table (PMS Lifecycle States, Walk-In/OTA Guests & Sources)
-- ============================================================================
ALTER TABLE public.bookings
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS booking_source_id UUID REFERENCES public.booking_sources(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS business_source_note TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS external_channel_id UUID REFERENCES public.channel_connections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS external_reservation_id TEXT,
  ADD COLUMN IF NOT EXISTS guest_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS guest_email TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS guest_phone TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS internal_notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS checked_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS no_show_at TIMESTAMPTZ;

-- Backfill existing direct bookings with Direct Website source if unset
UPDATE public.bookings
SET booking_source_id = '22222222-2222-4222-8222-222222222201'
WHERE booking_source_id IS NULL;

-- Ensure bookings.status accepts extended PMS lifecycle states
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_valid_status,
  ADD CONSTRAINT bookings_valid_status CHECK (
    status IN (
      'pending',
      'pending_payment',
      'confirmed',
      'checked_in',
      'checked_out',
      'no_show',
      'cancelling',
      'cancelled',
      'expired',
      'failed'
    )
  );

-- Deduplicate OTA bookings ingested via Channel Manager API
CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_external_reservation
  ON public.bookings (external_channel_id, external_reservation_id)
  WHERE external_channel_id IS NOT NULL AND external_reservation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_source_id
  ON public.bookings (booking_source_id);

-- Update exclusion constraint so confirmed, pending_payment, and checked_in all block overlaps
ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS bookings_no_room_overlap,
  ADD CONSTRAINT bookings_no_room_overlap
    EXCLUDE USING gist (
      room_id WITH =,
      daterange(check_in::date, check_out::date, '[)') WITH &&
    )
    WHERE (status IN ('confirmed', 'pending_payment', 'checked_in'));

-- Atomic trigger preventing active bookings from overlapping room_blocks
CREATE OR REPLACE FUNCTION public.prevent_booking_on_room_block()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status IN ('confirmed', 'pending_payment', 'checked_in') THEN
    IF EXISTS (
      SELECT 1
      FROM public.room_blocks rb
      WHERE rb.room_id = NEW.room_id
        AND rb.start_date < NEW.check_out
        AND rb.end_date > NEW.check_in
        AND (
          NEW.external_channel_id IS NULL
          OR rb.channel_connection_id IS DISTINCT FROM NEW.external_channel_id
        )
    ) THEN
      RAISE EXCEPTION 'room_block_overlap: suite is blocked for maintenance or external reservation on selected dates'
        USING ERRCODE = '23P01';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_booking_on_room_block ON public.bookings;
CREATE TRIGGER trg_prevent_booking_on_room_block
  BEFORE INSERT OR UPDATE OF room_id, check_in, check_out, status
  ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_booking_on_room_block();
