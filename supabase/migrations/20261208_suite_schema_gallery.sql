-- ============================================================================
-- LuxeStay Boutique Hotel — Enriched Suite Schema & Multi-Photo Gallery
-- Idempotent migration: safe to run via /admin/setup 1-click installer or
-- directly inside Supabase SQL Editor.
-- ============================================================================

-- ============================================================================
-- 1. Enrich Rooms Table with Structured Hospitality Specifications
-- ============================================================================
ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS room_number TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS short_description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS max_adults INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS max_children INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS size_sqft INTEGER NOT NULL DEFAULT 480,
  ADD COLUMN IF NOT EXISTS bathrooms NUMERIC(3, 1) NOT NULL DEFAULT 1.0,
  ADD COLUMN IF NOT EXISTS floor_label TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS view_type TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bed_configuration JSONB NOT NULL DEFAULT '[{"type":"king","count":1}]'::jsonb,
  ADD COLUMN IF NOT EXISTS amenities TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS highlights TEXT[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN IF NOT EXISTS pet_friendly BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS accessible BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS smoking_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS min_nights INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS max_nights INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.rooms
  DROP CONSTRAINT IF EXISTS rooms_valid_status,
  ADD CONSTRAINT rooms_valid_status
    CHECK (status IN ('active', 'draft', 'out_of_service'));

ALTER TABLE public.rooms
  DROP CONSTRAINT IF EXISTS rooms_valid_stay_nights,
  ADD CONSTRAINT rooms_valid_stay_nights
    CHECK (min_nights >= 1 AND max_nights >= min_nights);

-- Backfill unique SEO slugs for existing suites where slug is NULL or blank
WITH base_slugs AS (
  SELECT
    id,
    COALESCE(
      NULLIF(
        trim(both '-' FROM regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')),
        ''
      ),
      'luxury-suite'
    ) AS raw_slug,
    row_number() OVER (
      PARTITION BY COALESCE(
        NULLIF(
          trim(both '-' FROM regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')),
          ''
        ),
        'luxury-suite'
      )
      ORDER BY created_at ASC, id ASC
    ) AS rn
  FROM public.rooms
  WHERE slug IS NULL OR slug = ''
)
UPDATE public.rooms r
SET slug = CASE
  WHEN b.rn = 1 THEN b.raw_slug
  ELSE b.raw_slug || '-' || left(r.id::text, 6)
END
FROM base_slugs b
WHERE r.id = b.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_slug
  ON public.rooms (slug)
  WHERE slug IS NOT NULL AND slug <> '';

-- ============================================================================
-- 2. Categorized Multi-Photo Suite Gallery (`room_images`)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.room_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  storage_path TEXT NOT NULL DEFAULT '',
  alt_text TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'bedroom'
    CHECK (category IN ('bedroom', 'bathroom', 'living', 'view', 'balcony', 'amenity', 'floorplan', 'exterior')),
  is_cover BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_room_images_room_sort
  ON public.room_images (room_id, is_cover DESC, sort_order ASC);

-- Guarantee at most one cover photo per suite
CREATE UNIQUE INDEX IF NOT EXISTS idx_room_images_single_cover
  ON public.room_images (room_id)
  WHERE is_cover = TRUE;

ALTER TABLE public.room_images ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read room_images" ON public.room_images;
CREATE POLICY "Public read room_images"
  ON public.room_images
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admins manage room_images" ON public.room_images;
CREATE POLICY "Admins manage room_images"
  ON public.room_images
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

-- Backfill existing suite cover photos into room_images once
INSERT INTO public.room_images (room_id, url, alt_text, caption, category, is_cover, sort_order)
SELECT
  r.id,
  r.image_url,
  r.name,
  '',
  'bedroom',
  TRUE,
  0
FROM public.rooms r
WHERE r.image_url IS NOT NULL
  AND r.image_url <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.room_images ri WHERE ri.room_id = r.id
  );
