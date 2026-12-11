-- ============================================================================
-- Pender & Silk — Phase 3: Dynamic Pricing Rules, Promo Codes & Stay Add-Ons
-- Idempotent migration: safe to run via /admin/setup or Supabase SQL Editor.
-- ============================================================================

-- 1. Dynamic Rate Rules (Seasonal overrides, Weekend multipliers, LOS discounts)
CREATE TABLE IF NOT EXISTS public.rate_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  room_id UUID REFERENCES public.rooms(id) ON DELETE CASCADE,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('seasonal', 'weekend', 'los_discount')),
  adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('percent', 'fixed_cents', 'override_cents')),
  adjustment_value INTEGER NOT NULL,
  start_date DATE,
  end_date DATE,
  days_of_week INTEGER[] NOT NULL DEFAULT '{}'::integer[],
  min_nights INTEGER NOT NULL DEFAULT 1 CHECK (min_nights >= 1),
  priority INTEGER NOT NULL DEFAULT 10,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rate_rules_active ON public.rate_rules (is_active, room_id);

ALTER TABLE public.rate_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active rate_rules" ON public.rate_rules;
CREATE POLICY "Public read active rate_rules"
  ON public.rate_rules FOR SELECT
  USING (is_active = TRUE);

DROP POLICY IF EXISTS "Admins manage rate_rules" ON public.rate_rules;
CREATE POLICY "Admins manage rate_rules"
  ON public.rate_rules FOR ALL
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

-- 2. Promo & Corporate Discount Codes (server-validated; no public SELECT scraping)
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'fixed_cents')),
  discount_value INTEGER NOT NULL CHECK (discount_value > 0),
  min_nights INTEGER NOT NULL DEFAULT 1 CHECK (min_nights >= 1),
  valid_from DATE,
  valid_to DATE,
  max_uses INTEGER CHECK (max_uses IS NULL OR max_uses >= 1),
  times_used INTEGER NOT NULL DEFAULT 0 CHECK (times_used >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_promo_codes_upper_code
  ON public.promo_codes (UPPER(code));

ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins manage promo_codes" ON public.promo_codes;
CREATE POLICY "Admins manage promo_codes"
  ON public.promo_codes FOR ALL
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

-- 3. Curated Checkout Stay Add-Ons / Upsells
CREATE TABLE IF NOT EXISTS public.stay_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  pricing_mode TEXT NOT NULL CHECK (pricing_mode IN ('per_stay', 'per_night')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.stay_addons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active stay_addons" ON public.stay_addons;
CREATE POLICY "Public read active stay_addons"
  ON public.stay_addons FOR SELECT
  USING (is_active = TRUE);

DROP POLICY IF EXISTS "Admins manage stay_addons" ON public.stay_addons;
CREATE POLICY "Admins manage stay_addons"
  ON public.stay_addons FOR ALL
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

-- 4. Extend Bookings with Promo & Add-On Ledger Columns
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS promo_code TEXT,
  ADD COLUMN IF NOT EXISTS discount_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS addons_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS selected_addons JSONB NOT NULL DEFAULT '[]'::jsonb;
