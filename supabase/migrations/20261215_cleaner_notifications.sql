-- Phase 5B: Automated Cleaner Turnover Alerts
-- Idempotent migration for hotel_settings and rooms cleaner notification fields.

ALTER TABLE public.hotel_settings
  ADD COLUMN IF NOT EXISTS housekeeping_notify_emails text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS housekeeping_notify_on_checkout boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS housekeeping_daily_digest_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS assigned_cleaner_email text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_cleaning_alert_at timestamptz;
