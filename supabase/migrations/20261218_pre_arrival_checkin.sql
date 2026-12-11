-- Phase 5: Digital Pre-Arrival Check-In & Scheduled T-48h Pre-Arrival Emails
-- Idempotent migration adding guest pre-arrival preference columns to public.bookings.

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS pre_checkin_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS valet_vehicle_plate text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pillow_preference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS welcome_beverage text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS house_rules_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS pre_checkin_notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pre_arrival_email_sent_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_bookings_pre_arrival_cron
  ON public.bookings (status, check_in)
  WHERE pre_arrival_email_sent_at IS NULL;
