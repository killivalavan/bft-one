-- ==============================================================================
-- Migration: 202612100002_customer_directory_and_loyalty.up.sql
-- Purpose:
--   1. Create channel-isolated public.pos_customers table (pos, b2c, b2b).
--   2. Create immutable public.customer_loyalty_ledger audit table with
--      idempotent per-order unique index.
--   3. Ensure public.orders has discount_cents column for point redemption.
--   4. Enforce strict top-level RLS (Store Admin-only direct table access).
-- ==============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.pos_customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'pos' CHECK (channel IN ('pos', 'b2c', 'b2b')),
  phone TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT,
  notes TEXT NOT NULL DEFAULT '',
  tags TEXT[] NOT NULL DEFAULT '{}'::text[],
  points_balance INTEGER NOT NULL DEFAULT 0 CHECK (points_balance >= 0),
  lifetime_points_earned INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_points_earned >= 0),
  lifetime_points_redeemed INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_points_redeemed >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT uq_pos_customers_biz_chan_phone UNIQUE (business_id, channel, phone)
);

CREATE INDEX IF NOT EXISTS idx_pos_customers_biz_chan_updated
  ON public.pos_customers(business_id, channel, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.customer_loyalty_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'pos' CHECK (channel IN ('pos', 'b2c', 'b2b')),
  customer_id UUID NOT NULL REFERENCES public.pos_customers(id) ON DELETE CASCADE,
  order_id TEXT,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('earn', 'redeem', 'bonus', 'adjust')),
  points_delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  bill_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_customer_loyalty_ledger_cust_created
  ON public.customer_loyalty_ledger(business_id, customer_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_loyalty_order_entry
  ON public.customer_loyalty_ledger(business_id, channel, order_id, entry_type)
  WHERE order_id IS NOT NULL;

ALTER TABLE public.pos_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_loyalty_ledger ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.pos_customers FROM anon, PUBLIC;
REVOKE ALL ON public.customer_loyalty_ledger FROM anon, PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.pos_customers TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_loyalty_ledger TO authenticated, service_role;

DO $$
DECLARE
  t_name TEXT;
  cust_tables TEXT[] := ARRAY['pos_customers', 'customer_loyalty_ledger'];
BEGIN
  FOREACH t_name IN ARRAY cust_tables
  LOOP
    BEGIN
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
        t_name || '_select_admin',
        t_name
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
        t_name || '_insert_admin',
        t_name
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin()) WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
        t_name || '_update_admin',
        t_name
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
        t_name || '_delete_admin',
        t_name
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'orders'
  ) THEN
    ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS discount_cents INTEGER NOT NULL DEFAULT 0;
  END IF;
END $$;

COMMIT;
