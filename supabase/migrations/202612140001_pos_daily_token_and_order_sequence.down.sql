-- Rollback for 202612140001_pos_daily_token_and_order_sequence
DROP FUNCTION IF EXISTS public.next_pos_order_numbers(UUID, DATE);
DROP TABLE IF EXISTS public.pos_order_counters;
DROP INDEX IF EXISTS public.idx_orders_business_order_number;
ALTER TABLE public.orders
  DROP COLUMN IF EXISTS order_number,
  DROP COLUMN IF EXISTS token_number;
