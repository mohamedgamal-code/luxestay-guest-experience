-- Launch Essentials, Verified Reviews, Rate Plans & Self-Service Rescheduling
-- Idempotent migration safe for repeated runs.

-- 1. Guest & Group Inquiries Inbox
CREATE TABLE IF NOT EXISTS public.guest_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL DEFAULT '',
  inquiry_type text NOT NULL DEFAULT 'general'
    CHECK (inquiry_type IN ('general', 'group_block', 'private_event', 'concierge', 'press')),
  preferred_dates text NOT NULL DEFAULT '',
  guest_count integer,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'replied', 'archived')),
  admin_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guest_inquiries_status_created
  ON public.guest_inquiries (status, created_at DESC);

ALTER TABLE public.guest_inquiries ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'guest_inquiries'
      AND policyname = 'Admins manage guest inquiries'
  ) THEN
    CREATE POLICY "Admins manage guest inquiries"
      ON public.guest_inquiries
      FOR ALL
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid() AND p.role = 'admin'
        )
      );
  END IF;
END $$;

-- 2. Verified Suite Reviews & Owner Replies
CREATE TABLE IF NOT EXISTS public.suite_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE SET NULL,
  guest_name text NOT NULL,
  guest_location text NOT NULL DEFAULT '',
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  title text NOT NULL DEFAULT '',
  comment text NOT NULL,
  stay_date text NOT NULL DEFAULT '',
  is_verified boolean NOT NULL DEFAULT true,
  is_published boolean NOT NULL DEFAULT true,
  owner_reply text NOT NULL DEFAULT '',
  owner_replied_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_suite_reviews_room_published
  ON public.suite_reviews (room_id, is_published, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_suite_reviews_booking_unique
  ON public.suite_reviews (booking_id)
  WHERE booking_id IS NOT NULL;

ALTER TABLE public.suite_reviews ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'suite_reviews'
      AND policyname = 'Public reads published suite reviews'
  ) THEN
    CREATE POLICY "Public reads published suite reviews"
      ON public.suite_reviews
      FOR SELECT
      USING (is_published = true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'suite_reviews'
      AND policyname = 'Admins manage all suite reviews'
  ) THEN
    CREATE POLICY "Admins manage all suite reviews"
      ON public.suite_reviews
      FOR ALL
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = auth.uid() AND p.role = 'admin'
        )
      );
  END IF;
END $$;

-- 3. Rate Plans & Rescheduling tracking on bookings
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS rate_plan text NOT NULL DEFAULT 'flexible',
  ADD COLUMN IF NOT EXISTS rate_plan_label text NOT NULL DEFAULT 'Best Flexible Rate',
  ADD COLUMN IF NOT EXISTS rescheduled_at timestamptz;
