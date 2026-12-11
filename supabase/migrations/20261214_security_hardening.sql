-- Security & Reliability Hardening Migration (Idempotent)
-- Resolves audit findings A1, A9, B4, B7.

-- 1. A1: Stop auto-promoting the first Google OAuth signup to admin.
-- New signups always receive role = 'user'. Promote owner accounts explicitly via
-- promote_user_to_admin(email) from the Supabase SQL Editor or service-role tooling.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, role, full_name, avatar_url)
  VALUES (
    NEW.id,
    'user',
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''),
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.promote_user_to_admin(p_email text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  SELECT id INTO v_user_id
  FROM auth.users
  WHERE LOWER(email) = LOWER(TRIM(p_email))
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.profiles (id, role)
  VALUES (v_user_id, 'admin')
  ON CONFLICT (id) DO UPDATE SET role = 'admin';

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.promote_user_to_admin(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_user_to_admin(text) TO service_role;

-- 2. B4: Atomic promo code redemption counter (prevents check-then-act race over-redemption)
CREATE OR REPLACE FUNCTION public.increment_promo_code_usage(p_code text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated_id uuid;
BEGIN
  UPDATE public.promo_codes
  SET times_used = times_used + 1
  WHERE UPPER(TRIM(code)) = UPPER(TRIM(p_code))
    AND is_active = true
    AND (max_uses IS NULL OR times_used < max_uses)
  RETURNING id INTO v_updated_id;

  RETURN v_updated_id IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_promo_code_usage(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_promo_code_usage(text) TO service_role;

-- 3. B7: Track confirmation email dispatch atomically to prevent duplicate sends on concurrent rollups
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS confirmation_email_sent_at timestamptz;

-- 4. A9: 90-day retention helper for email_logs
CREATE OR REPLACE FUNCTION public.purge_old_email_logs(p_retention_days integer DEFAULT 90)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.email_logs
  WHERE created_at < now() - make_interval(days => GREATEST(1, p_retention_days));
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_old_email_logs(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_old_email_logs(integer) TO service_role;
