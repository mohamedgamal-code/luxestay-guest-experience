-- Performance Optimization Indexes (Idempotent)
-- Speeds up availability conflict scans, booking history, hold expiration, and gallery hydration.

CREATE INDEX IF NOT EXISTS idx_bookings_room_status_dates
  ON public.bookings (room_id, status, check_in, check_out);

CREATE INDEX IF NOT EXISTS idx_bookings_user_created
  ON public.bookings (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_bookings_pending_expires
  ON public.bookings (expires_at)
  WHERE status = 'pending_payment';

CREATE INDEX IF NOT EXISTS idx_room_blocks_room_dates
  ON public.room_blocks (room_id, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_room_images_room_sort
  ON public.room_images (room_id, sort_order);

CREATE INDEX IF NOT EXISTS idx_booking_payments_booking_status
  ON public.booking_payments (booking_id, status);
