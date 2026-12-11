-- Add configurable brand_subtitle for the storefront navbar wordmark
ALTER TABLE public.hotel_settings
  ADD COLUMN IF NOT EXISTS brand_subtitle text NOT NULL DEFAULT 'East Pender · Vancouver';
