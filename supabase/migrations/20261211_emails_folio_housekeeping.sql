-- Phase 4: Transactional Emails, Printable Guest Folio & Housekeeping Readiness Board
-- Idempotent migration safe for repeated runs.

-- 1. Housekeeping fields on rooms
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS housekeeping_status text NOT NULL DEFAULT 'clean',
  ADD COLUMN IF NOT EXISTS housekeeping_notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS housekeeping_assigned_to text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS housekeeping_updated_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rooms_housekeeping_status_check'
  ) THEN
    ALTER TABLE public.rooms
      ADD CONSTRAINT rooms_housekeeping_status_check
      CHECK (
        housekeeping_status IN (
          'clean',
          'dirty',
          'in_progress',
          'inspecting',
          'out_of_service'
        )
      );
  END IF;
END $$;

-- 2. Transactional Email Settings on hotel_settings (GUI-configurable; API key stored in Vault)
ALTER TABLE public.hotel_settings
  ADD COLUMN IF NOT EXISTS email_provider text NOT NULL DEFAULT 'outbox_only',
  ADD COLUMN IF NOT EXISTS email_from_name text NOT NULL DEFAULT 'Pender & Silk',
  ADD COLUMN IF NOT EXISTS email_from_address text NOT NULL DEFAULT 'concierge@penderandsilk.ca',
  ADD COLUMN IF NOT EXISTS email_send_confirmations boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_send_cancellations boolean NOT NULL DEFAULT true;

-- 3. Transactional Email Outbox & Delivery Audit Log
CREATE TABLE IF NOT EXISTS public.email_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  template text NOT NULL,
  recipient_email text NOT NULL,
  subject text NOT NULL,
  provider text NOT NULL DEFAULT 'outbox',
  status text NOT NULL DEFAULT 'logged',
  provider_message_id text,
  error_message text,
  html_body text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_logs_created_at
  ON public.email_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_logs_booking_id
  ON public.email_logs (booking_id);

ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'email_logs'
      AND policyname = 'Admins can read email logs'
  ) THEN
    CREATE POLICY "Admins can read email logs"
      ON public.email_logs
      FOR SELECT
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid() AND p.role = 'admin'
        )
      );
  END IF;
END $$;
