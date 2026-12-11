-- Phase 7: Digital Gift Cards / Stay Vouchers
-- Idempotent migration with atomic redemption & reversal RPCs, ledger table, and Admin RLS.

-- 1. Allow 'gift_voucher' in booking_payments.method so $0-Square and split-tender stays share the exact same ledger
DO $$
DECLARE
  v_conname text;
BEGIN
  SELECT conname INTO v_conname
  FROM pg_constraint
  WHERE conrelid = 'public.booking_payments'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%property_manual%';

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.booking_payments DROP CONSTRAINT %I', v_conname);
  END IF;

  ALTER TABLE public.booking_payments
    ADD CONSTRAINT booking_payments_method_check
    CHECK (method IN ('square_web', 'square_checkout_link', 'property_manual', 'gift_voucher'));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 2. Gift vouchers table
CREATE TABLE IF NOT EXISTS public.gift_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  initial_amount_cents integer NOT NULL CHECK (initial_amount_cents >= 2500),
  remaining_amount_cents integer NOT NULL CHECK (remaining_amount_cents >= 0),
  currency text NOT NULL DEFAULT 'CAD',
  purchaser_name text NOT NULL,
  purchaser_email text NOT NULL,
  recipient_name text NOT NULL,
  recipient_email text NOT NULL,
  personal_message text NOT NULL DEFAULT '',
  square_payment_id text,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('pending', 'active', 'redeemed', 'void')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gift_vouchers_code_upper
  ON public.gift_vouchers (upper(code));

-- 3. Redemption & reversal ledger
CREATE TABLE IF NOT EXISTS public.gift_voucher_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id uuid NOT NULL REFERENCES public.gift_vouchers(id) ON DELETE RESTRICT,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  amount_cents integer NOT NULL, -- positive = redemption, negative = credit restored on cancellation/failure
  reversal_of_id uuid REFERENCES public.gift_voucher_redemptions(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gift_voucher_redemptions_booking
  ON public.gift_voucher_redemptions (booking_id);

CREATE INDEX IF NOT EXISTS idx_gift_voucher_redemptions_voucher
  ON public.gift_voucher_redemptions (voucher_id, created_at DESC);

ALTER TABLE public.gift_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_voucher_redemptions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'gift_vouchers' AND policyname = 'Admins manage gift vouchers'
  ) THEN
    CREATE POLICY "Admins manage gift vouchers"
      ON public.gift_vouchers
      FOR ALL
      USING (
        EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
      )
      WITH CHECK (
        EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'gift_voucher_redemptions' AND policyname = 'Admins view gift voucher redemptions'
  ) THEN
    CREATE POLICY "Admins view gift voucher redemptions"
      ON public.gift_voucher_redemptions
      FOR SELECT
      USING (
        EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'admin')
      );
  END IF;
END $$;

-- 4. Atomic voucher redemption RPC (eliminates TOCTOU double-spend races)
CREATE OR REPLACE FUNCTION public.redeem_gift_voucher(
  p_voucher_id uuid,
  p_booking_id uuid,
  p_amount_cents integer,
  p_note text DEFAULT ''
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_remaining integer;
BEGIN
  IF p_amount_cents IS NULL OR p_amount_cents <= 0 THEN
    RETURN -1;
  END IF;

  UPDATE public.gift_vouchers
  SET
    remaining_amount_cents = remaining_amount_cents - p_amount_cents,
    status = CASE
      WHEN remaining_amount_cents - p_amount_cents = 0 THEN 'redeemed'
      ELSE 'active'
    END,
    updated_at = now()
  WHERE id = p_voucher_id
    AND status = 'active'
    AND remaining_amount_cents >= p_amount_cents
  RETURNING remaining_amount_cents INTO v_remaining;

  IF NOT FOUND THEN
    RETURN -1;
  END IF;

  INSERT INTO public.gift_voucher_redemptions (voucher_id, booking_id, amount_cents, note)
  VALUES (p_voucher_id, p_booking_id, p_amount_cents, COALESCE(p_note, ''));

  RETURN v_remaining;
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_gift_voucher(uuid, uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_gift_voucher(uuid, uuid, integer, text) TO service_role;

-- 5. Atomic voucher credit restoration RPC (for cancellations and failed split-tender charges)
CREATE OR REPLACE FUNCTION public.restore_gift_voucher_for_booking(
  p_booking_id uuid,
  p_restore_cents integer,
  p_note text DEFAULT ''
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_remaining_to_restore integer := COALESCE(p_restore_cents, 0);
  v_total_restored integer := 0;
  v_rec record;
  v_already_reversed integer;
  v_restorable integer;
  v_chunk integer;
BEGIN
  IF v_remaining_to_restore <= 0 THEN
    RETURN 0;
  END IF;

  FOR v_rec IN
    SELECT id, voucher_id, amount_cents
    FROM public.gift_voucher_redemptions
    WHERE booking_id = p_booking_id
      AND amount_cents > 0
    ORDER BY created_at DESC
  LOOP
    EXIT WHEN v_remaining_to_restore <= 0;

    SELECT COALESCE(SUM(ABS(amount_cents)), 0)
    INTO v_already_reversed
    FROM public.gift_voucher_redemptions
    WHERE reversal_of_id = v_rec.id
      AND amount_cents < 0;

    v_restorable := GREATEST(0, v_rec.amount_cents - v_already_reversed);
    CONTINUE WHEN v_restorable <= 0;

    v_chunk := LEAST(v_remaining_to_restore, v_restorable);

    UPDATE public.gift_vouchers
    SET
      remaining_amount_cents = LEAST(initial_amount_cents, remaining_amount_cents + v_chunk),
      status = CASE WHEN status = 'redeemed' THEN 'active' ELSE status END,
      updated_at = now()
    WHERE id = v_rec.voucher_id;

    INSERT INTO public.gift_voucher_redemptions (
      voucher_id, booking_id, amount_cents, reversal_of_id, note
    )
    VALUES (
      v_rec.voucher_id, p_booking_id, -v_chunk, v_rec.id, COALESCE(p_note, '')
    );

    v_total_restored := v_total_restored + v_chunk;
    v_remaining_to_restore := v_remaining_to_restore - v_chunk;
  END LOOP;

  RETURN v_total_restored;
END;
$$;

REVOKE ALL ON FUNCTION public.restore_gift_voucher_for_booking(uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_gift_voucher_for_booking(uuid, integer, text) TO service_role;
