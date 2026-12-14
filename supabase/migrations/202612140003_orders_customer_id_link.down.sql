-- Rollback for 202612140003_orders_customer_id_link
DROP INDEX IF EXISTS public.idx_orders_business_customer_id;
ALTER TABLE public.orders
  DROP COLUMN IF EXISTS customer_id;
