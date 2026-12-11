-- Phase 8: Guest CRM & VIP Directory
-- Idempotent migration with strict admin-only RLS (preferences_notes may contain sensitive PII such as allergies).

CREATE TABLE IF NOT EXISTS public.guest_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL CHECK (email = lower(email)),
  full_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  vip_tier text NOT NULL DEFAULT 'standard'
    CHECK (vip_tier IN ('standard', 'returning', 'vip')),
  preferences_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guest_profiles_vip_tier
  ON public.guest_profiles (vip_tier);

ALTER TABLE public.guest_profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'guest_profiles'
      AND policyname = 'Admins manage guest profiles'
  ) THEN
    CREATE POLICY "Admins manage guest profiles"
      ON public.guest_profiles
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
