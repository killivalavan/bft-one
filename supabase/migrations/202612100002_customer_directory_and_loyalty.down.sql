-- ==============================================================================
-- Migration: 202612100002_customer_directory_and_loyalty.down.sql
-- Purpose: Roll back customer directory & loyalty points tables
-- ==============================================================================
BEGIN;

DROP TABLE IF EXISTS public.customer_loyalty_ledger CASCADE;
DROP TABLE IF EXISTS public.pos_customers CASCADE;

COMMIT;
