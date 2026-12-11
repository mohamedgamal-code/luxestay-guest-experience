-- ============================================================================
-- Pender & Silk — Guest Checkout, Special Requests & Confirmation Code Lookup
-- Idempotent migration: safe to run via /admin/setup or Supabase SQL Editor.
-- ============================================================================

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS confirmation_code TEXT,
  ADD COLUMN IF NOT EXISTS guest_count_adults INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS guest_count_children INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS estimated_arrival_time TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS special_requests TEXT NOT NULL DEFAULT '';

-- Backfill existing bookings that lack a human-readable confirmation code
UPDATE public.bookings
SET confirmation_code = 'PS-' || UPPER(LEFT(REPLACE(id::text, '-', ''), 6))
WHERE confirmation_code IS NULL OR confirmation_code = '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_confirmation_code_unique
  ON public.bookings (UPPER(confirmation_code))
  WHERE confirmation_code IS NOT NULL AND confirmation_code <> '';

CREATE INDEX IF NOT EXISTS idx_bookings_guest_email_lookup
  ON public.bookings (LOWER(guest_email));
