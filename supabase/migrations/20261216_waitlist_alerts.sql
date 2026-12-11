-- Phase 6: Sold-Out Date Waitlist Alerts
-- Idempotent migration with DB-level active deduplication, FIFO index, and Admin RLS.

CREATE TABLE IF NOT EXISTS public.availability_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  guest_name text NOT NULL,
  guest_email text NOT NULL,
  check_in date NOT NULL,
  check_out date NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'notified', 'expired', 'unsubscribed')),
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT waitlist_valid_dates CHECK (check_out > check_in)
);

-- Real DB-level deduplication for active waitlist entries per suite + email + date range
CREATE UNIQUE INDEX IF NOT EXISTS idx_availability_waitlist_active_dedupe
  ON public.availability_waitlist (room_id, lower(guest_email), check_in, check_out)
  WHERE status = 'active';

-- Fast FIFO lookup when a booking is cancelled or marked no-show
CREATE INDEX IF NOT EXISTS idx_availability_waitlist_room_status_dates
  ON public.availability_waitlist (room_id, status, check_in, check_out, created_at ASC);

ALTER TABLE public.availability_waitlist ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'availability_waitlist'
      AND policyname = 'Admins manage availability waitlist'
  ) THEN
    CREATE POLICY "Admins manage availability waitlist"
      ON public.availability_waitlist
      FOR ALL
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles
          WHERE profiles.id = auth.uid() AND profiles.role = 'admin'
        )
      )
      WITH CHECK (
        EXISTS (
          SELECT 1 FROM public.profiles
          WHERE profiles.id = auth.uid() AND profiles.role = 'admin'
        )
      );
  END IF;
END $$;
