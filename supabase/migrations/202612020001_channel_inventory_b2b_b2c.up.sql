-- ==============================================================================
-- B2B & B2C OPTIONAL CHANNEL INVENTORY, RECIPES & WASTAGE
-- ==============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.channel_inventory_materials (
  id TEXT PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('b2b', 'b2c')),
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'ingredient' CHECK (kind IN ('ingredient', 'packaging', 'ready_item')),
  unit TEXT NOT NULL DEFAULT 'kg',
  cost_per_unit NUMERIC(12, 2) NOT NULL DEFAULT 0,
  current_stock NUMERIC(12, 3) NOT NULL DEFAULT 0,
  low_stock_level NUMERIC(12, 3) NOT NULL DEFAULT 5,
  linked_product_id TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_channel_inv_materials_biz_chan
  ON public.channel_inventory_materials(business_id, channel, is_active);

CREATE TABLE IF NOT EXISTS public.channel_product_recipes (
  id TEXT PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('b2b', 'b2c')),
  product_id TEXT NOT NULL,
  tracking_mode TEXT NOT NULL DEFAULT 'none' CHECK (tracking_mode IN ('none', 'recipe', 'ready_stock')),
  batch_yield NUMERIC(12, 3) NOT NULL DEFAULT 1,
  ingredients JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT uq_channel_product_recipe UNIQUE (business_id, channel, product_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_product_recipes_biz_chan
  ON public.channel_product_recipes(business_id, channel);

CREATE TABLE IF NOT EXISTS public.channel_waste_logs (
  id TEXT PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('b2b', 'b2c')),
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  target_type TEXT NOT NULL CHECK (target_type IN ('material', 'product')),
  target_id TEXT NOT NULL,
  target_name TEXT NOT NULL,
  quantity NUMERIC(12, 3) NOT NULL,
  unit TEXT NOT NULL,
  cost_loss NUMERIC(12, 2) NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT 'Expired',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_channel_waste_logs_biz_chan_date
  ON public.channel_waste_logs(business_id, channel, date DESC);

ALTER TABLE public.channel_inventory_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_product_recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_waste_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.channel_inventory_materials FROM anon, PUBLIC;
REVOKE ALL ON public.channel_product_recipes FROM anon, PUBLIC;
REVOKE ALL ON public.channel_waste_logs FROM anon, PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.channel_inventory_materials TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.channel_product_recipes TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.channel_waste_logs TO authenticated, service_role;

DO $$
DECLARE
  t_name TEXT;
  inv_tables TEXT[] := ARRAY[
    'channel_inventory_materials',
    'channel_product_recipes',
    'channel_waste_logs'
  ];
BEGIN
  FOREACH t_name IN ARRAY inv_tables
  LOOP
    BEGIN
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id())',
        t_name || '_select_tenant',
        t_name
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id())',
        t_name || '_insert_tenant',
        t_name
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id()) WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id())',
        t_name || '_update_tenant',
        t_name
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;

    BEGIN
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id())',
        t_name || '_delete_tenant',
        t_name
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;

COMMIT;
