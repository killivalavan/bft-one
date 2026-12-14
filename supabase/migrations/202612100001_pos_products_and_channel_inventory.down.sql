-- ==============================================================================
-- Migration: 202612100001_pos_products_and_channel_inventory.down.sql
-- Purpose: Roll back Cafe POS channel inventory extension and pos_product_costs
-- ==============================================================================
BEGIN;

DROP TABLE IF EXISTS public.pos_product_costs CASCADE;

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
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = t_name
    ) THEN
      EXECUTE pg_catalog.format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', t_name, 'chk_' || t_name || '_channel');
      EXECUTE pg_catalog.format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (channel IN (''b2b'', ''b2c'')) NOT VALID',
        t_name,
        'chk_' || t_name || '_channel'
      );
    END IF;
  END LOOP;
END $$;

COMMIT;
