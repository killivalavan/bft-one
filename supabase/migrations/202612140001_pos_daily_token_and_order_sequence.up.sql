-- Cafe POS: Daily-resetting Token # and Sequential Order # (ORD-YYMMDD-001)
-- Safe, idempotent migration (no destructive DROP statements).

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS token_number INTEGER NULL,
  ADD COLUMN IF NOT EXISTS order_number TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_business_order_number
  ON public.orders (business_id, order_number)
  WHERE order_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.pos_order_counters (
  business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  current_date_key DATE NOT NULL,
  daily_token_seq INTEGER NOT NULL DEFAULT 0,
  total_order_seq BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.pos_order_counters ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.pos_order_counters FROM anon, PUBLIC;
GRANT SELECT ON TABLE public.pos_order_counters TO authenticated;
GRANT ALL ON TABLE public.pos_order_counters TO service_role;

DO $$
BEGIN
  CREATE POLICY pos_order_counters_select_tenant
    ON public.pos_order_counters
    FOR SELECT
    TO authenticated
    USING (
      business_id IS NOT NULL
      AND business_id = public.get_current_business_id()
    );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.next_pos_order_numbers(
  p_business_id UUID,
  p_date_key DATE
)
RETURNS TABLE (
  token_number INTEGER,
  order_seq BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_role TEXT := current_user;
  v_token INTEGER;
  v_total BIGINT;
BEGIN
  IF p_business_id IS NULL OR p_date_key IS NULL THEN
    RAISE EXCEPTION 'business_id and date_key are required';
  END IF;

  IF v_caller_role <> 'service_role' THEN
    IF public.get_current_business_id() IS DISTINCT FROM p_business_id THEN
      RAISE EXCEPTION 'Forbidden: cross-tenant counter access';
    END IF;
  END IF;

  INSERT INTO public.pos_order_counters (
    business_id,
    current_date_key,
    daily_token_seq,
    total_order_seq,
    updated_at
  )
  VALUES (
    p_business_id,
    p_date_key,
    1,
    1,
    NOW()
  )
  ON CONFLICT (business_id) DO UPDATE
  SET
    daily_token_seq = CASE
      WHEN public.pos_order_counters.current_date_key < EXCLUDED.current_date_key THEN 1
      ELSE public.pos_order_counters.daily_token_seq + 1
    END,
    current_date_key = GREATEST(public.pos_order_counters.current_date_key, EXCLUDED.current_date_key),
    total_order_seq = public.pos_order_counters.total_order_seq + 1,
    updated_at = NOW()
  RETURNING
    public.pos_order_counters.daily_token_seq,
    public.pos_order_counters.total_order_seq
  INTO v_token, v_total;

  RETURN QUERY SELECT v_token, v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.next_pos_order_numbers(UUID, DATE) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.next_pos_order_numbers(UUID, DATE) TO authenticated, service_role;
