-- =============================================================================
-- Audit Hardening Migration
-- 1. Enforce one gift voucher per Square payment (prevents duplicate issuance
--    when a client retries with the same idempotencyKey).
-- 2. Partial index for pre-arrival check-in cron queries.
-- =============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS gift_vouchers_square_payment_id_unique_idx
  ON public.gift_vouchers (square_payment_id)
  WHERE square_payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS bookings_pre_arrival_cron_idx
  ON public.bookings (check_in)
  WHERE status = 'confirmed' AND pre_arrival_email_sent_at IS NULL;
