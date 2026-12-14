-- Cafe POS Hardening: Order Type, Notes, Split Payment, Manual Discount & Void Metadata
-- Safe, idempotent migration (no destructive DROP statements).

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS order_type TEXT NOT NULL DEFAULT 'takeaway',
  ADD COLUMN IF NOT EXISTS notes TEXT NULL,
  ADD COLUMN IF NOT EXISTS payment_split JSONB NULL,
  ADD COLUMN IF NOT EXISTS manual_discount_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancelled_by UUID NULL;

-- Normalize legacy 1-'l' canceled rows so all revenue/void filters agree
UPDATE public.orders
SET status = 'cancelled'
WHERE LOWER(COALESCE(status, '')) = 'canceled';
