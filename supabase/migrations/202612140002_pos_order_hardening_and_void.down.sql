-- Rollback for 202612140002_pos_order_hardening_and_void
ALTER TABLE public.orders
  DROP COLUMN IF EXISTS cancelled_by,
  DROP COLUMN IF EXISTS cancelled_at,
  DROP COLUMN IF EXISTS cancel_reason,
  DROP COLUMN IF EXISTS manual_discount_cents,
  DROP COLUMN IF EXISTS payment_split,
  DROP COLUMN IF EXISTS notes,
  DROP COLUMN IF EXISTS order_type;
