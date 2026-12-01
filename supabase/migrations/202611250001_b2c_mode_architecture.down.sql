-- ==============================================================================
-- COUNTERCUB — B2C HOME DELIVERY & MICRO-VENDOR MODE MIGRATION (DOWN)
-- ==============================================================================
BEGIN;

DROP INDEX IF EXISTS public.idx_b2b_payments_biz_channel_date;
DROP INDEX IF EXISTS public.idx_b2b_dispatches_biz_channel_date;
DROP INDEX IF EXISTS public.idx_b2b_products_biz_channel;
DROP INDEX IF EXISTS public.idx_b2b_clients_biz_channel;

ALTER TABLE IF EXISTS public.b2b_payments
  DROP COLUMN IF EXISTS b2c_meta,
  DROP COLUMN IF EXISTS channel;

ALTER TABLE IF EXISTS public.b2b_dispatches
  DROP COLUMN IF EXISTS b2c_meta,
  DROP COLUMN IF EXISTS channel;

ALTER TABLE IF EXISTS public.b2b_products
  DROP COLUMN IF EXISTS b2c_meta,
  DROP COLUMN IF EXISTS channel;

ALTER TABLE IF EXISTS public.b2b_clients
  DROP COLUMN IF EXISTS b2c_meta,
  DROP COLUMN IF EXISTS channel;

COMMIT;
