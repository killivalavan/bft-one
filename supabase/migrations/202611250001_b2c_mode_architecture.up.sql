-- ==============================================================================
-- COUNTERCUB — B2C HOME DELIVERY & MICRO-VENDOR MODE MIGRATION (UP)
-- ==============================================================================
-- Non-destructive & idempotent. Extends existing tenant-isolated B2B tables
-- with a `channel` discriminator ('b2b' | 'b2c') and structured `b2c_meta` JSONB
-- so B2C household deliveries, returnable containers (water cans / tiffin boxes),
-- recurring schedules, and prepaid wallets never mix with B2B wholesale data.
-- ==============================================================================

BEGIN;

-- 1. Clients / Households
ALTER TABLE IF EXISTS public.b2b_clients
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'b2b',
  ADD COLUMN IF NOT EXISTS b2c_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_b2b_clients_biz_channel
  ON public.b2b_clients(business_id, channel);

-- 2. Products / Simple Menu
ALTER TABLE IF EXISTS public.b2b_products
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'b2b',
  ADD COLUMN IF NOT EXISTS b2c_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_b2b_products_biz_channel
  ON public.b2b_products(business_id, channel);

-- 3. Dispatches / Daily Drops & Quick Sales
ALTER TABLE IF EXISTS public.b2b_dispatches
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'b2b',
  ADD COLUMN IF NOT EXISTS b2c_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_b2b_dispatches_biz_channel_date
  ON public.b2b_dispatches(business_id, channel, date DESC);

-- 4. Payments / Khata Collections & Prepaid Wallet Top-ups
ALTER TABLE IF EXISTS public.b2b_payments
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'b2b',
  ADD COLUMN IF NOT EXISTS b2c_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_b2b_payments_biz_channel_date
  ON public.b2b_payments(business_id, channel, date DESC);

COMMIT;
