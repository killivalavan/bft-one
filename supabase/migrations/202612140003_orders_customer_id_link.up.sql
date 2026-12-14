-- Relational link from public.orders to public.pos_customers
-- Safe, idempotent migration (no destructive DROP statements).

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS customer_id UUID NULL REFERENCES public.pos_customers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_business_customer_id
  ON public.orders (business_id, customer_id)
  WHERE customer_id IS NOT NULL;
