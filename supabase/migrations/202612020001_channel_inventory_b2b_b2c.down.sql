-- Rollback optional B2B & B2C channel inventory tables
BEGIN;

DROP TABLE IF EXISTS public.channel_waste_logs CASCADE;
DROP TABLE IF EXISTS public.channel_product_recipes CASCADE;
DROP TABLE IF EXISTS public.channel_inventory_materials CASCADE;

COMMIT;
