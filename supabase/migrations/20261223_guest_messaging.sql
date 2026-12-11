-- =============================================================================
-- Phase 11: In-App Guest <-> Concierge Messaging & Scheduled Templates
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.booking_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  sender_role text NOT NULL CHECK (sender_role IN ('guest', 'staff', 'system')),
  sender_name text NOT NULL DEFAULT '',
  body text NOT NULL,
  template_slug text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS booking_messages_booking_created_idx
  ON public.booking_messages (booking_id, created_at ASC);

CREATE UNIQUE INDEX IF NOT EXISTS booking_messages_scheduled_dedupe_idx
  ON public.booking_messages (booking_id, template_slug)
  WHERE template_slug IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.message_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  title text NOT NULL,
  trigger_type text NOT NULL CHECK (
    trigger_type IN ('manual', 'before_checkin_24h', 'mid_stay', 'morning_checkout')
  ),
  body_template text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.booking_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage booking_messages" ON public.booking_messages;
CREATE POLICY "Admins manage booking_messages"
  ON public.booking_messages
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

DROP POLICY IF EXISTS "Admins manage message_templates" ON public.message_templates;
CREATE POLICY "Admins manage message_templates"
  ON public.message_templates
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

-- Seed default hospitality quick-reply & automated lifecycle templates
INSERT INTO public.message_templates (slug, title, trigger_type, body_template, is_active)
VALUES
  (
    'arrival_24h',
    'T-24h Arrival Welcome',
    'before_checkin_24h',
    'Hello {{guest_name}}, we look forward to welcoming you to {{room_name}} tomorrow ({{check_in}}). Check-in begins at {{checkin_hour}}. Reply here anytime if you need valet, luggage storage, or early arrival arrangements.',
    true
  ),
  (
    'mid_stay_check',
    'Mid-Stay Comfort Check',
    'mid_stay',
    'Hello {{guest_name}}, we hope you are enjoying your stay in {{room_name}} at {{hotel_name}}. Please let us know here if you need fresh towels, tea replenishment, or restaurant recommendations.',
    true
  ),
  (
    'morning_checkout',
    'Checkout Morning Reminder',
    'morning_checkout',
    'Good morning {{guest_name}}! A gentle reminder that checkout for {{room_name}} is at {{checkout_hour}} today ({{check_out}}). Reply here if you would like us to store your luggage or arrange an airport transfer.',
    true
  ),
  (
    'early_checkin_ready',
    'Suite Ready Early (Quick Reply)',
    'manual',
    'Good news {{guest_name}} — {{room_name}} has been inspected and is ready for you early! Feel free to head over whenever you arrive.',
    true
  )
ON CONFLICT (slug) DO NOTHING;
