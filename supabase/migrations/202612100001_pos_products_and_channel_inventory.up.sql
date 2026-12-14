-- ==============================================================================
-- Migration: 202612100001_pos_products_and_channel_inventory.up.sql
-- Purpose:
--   1. Extend optional channel inventory tables to support Cafe POS ('pos').
--   2. Harden channel inventory write policies to Store Admin only.
--   3. Create zero-trust admin-only public.pos_product_costs table.
--   4. Extend public.get_tenant_cost_sheet(p_kind) for 'pos_products'.
--   5. Ensure Cafe POS columns exist on public.products and public.categories.
-- ==============================================================================
BEGIN;

-- 1. Expand channel CHECK constraints on channel inventory tables to include 'pos'
DO $$
DECLARE
  t_name TEXT;
  c_name TEXT;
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
      FOR c_name IN
        SELECT conname
        FROM pg_catalog.pg_constraint
        WHERE conrelid = (pg_catalog.quote_ident('public') || '.' || pg_catalog.quote_ident(t_name))::regclass
          AND contype = 'c'
          AND pg_catalog.pg_get_constraintdef(oid) ILIKE '%channel%'
      LOOP
        EXECUTE pg_catalog.format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', t_name, c_name);
      END LOOP;

      EXECUTE pg_catalog.format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (channel IN (''b2b'', ''b2c'', ''pos''))',
        t_name,
        'chk_' || t_name || '_channel'
      );
    END IF;
  END LOOP;
END $$;

-- 2. Harden channel inventory write policies to Store Admin only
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
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_insert_tenant', t_name);
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_update_tenant', t_name);
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_delete_tenant', t_name);
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_insert_admin', t_name);
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_update_admin', t_name);
      EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_delete_admin', t_name);

      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
        t_name || '_insert_admin',
        t_name
      );
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin()) WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
        t_name || '_update_admin',
        t_name
      );
      EXECUTE pg_catalog.format(
        'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
        t_name || '_delete_admin',
        t_name
      );
    END IF;
  END LOOP;
END $$;

-- 3. Zero-trust Store Admin-only table for Cafe POS product manual making costs
CREATE TABLE IF NOT EXISTS public.pos_product_costs (
  product_id TEXT PRIMARY KEY,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  making_cost NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (making_cost >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_pos_product_costs_biz
  ON public.pos_product_costs(business_id);

ALTER TABLE public.pos_product_costs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.pos_product_costs FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pos_product_costs TO authenticated, service_role;

DO $$
BEGIN
  BEGIN
    CREATE POLICY pos_product_costs_select_admin
      ON public.pos_product_costs FOR SELECT TO authenticated
      USING (
        business_id IS NOT NULL
        AND business_id = public.get_current_business_id()
        AND public.is_current_tenant_admin()
      );
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;

  BEGIN
    CREATE POLICY pos_product_costs_insert_admin
      ON public.pos_product_costs FOR INSERT TO authenticated
      WITH CHECK (
        business_id IS NOT NULL
        AND business_id = public.get_current_business_id()
        AND public.is_current_tenant_admin()
      );
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;

  BEGIN
    CREATE POLICY pos_product_costs_update_admin
      ON public.pos_product_costs FOR UPDATE TO authenticated
      USING (
        business_id IS NOT NULL
        AND business_id = public.get_current_business_id()
        AND public.is_current_tenant_admin()
      )
      WITH CHECK (
        business_id IS NOT NULL
        AND business_id = public.get_current_business_id()
        AND public.is_current_tenant_admin()
      );
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;

  BEGIN
    CREATE POLICY pos_product_costs_delete_admin
      ON public.pos_product_costs FOR DELETE TO authenticated
      USING (
        business_id IS NOT NULL
        AND business_id = public.get_current_business_id()
        AND public.is_current_tenant_admin()
      );
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

-- 4. Extend admin-only cost sheet RPC to support 'pos_products'
CREATE OR REPLACE FUNCTION public.get_tenant_cost_sheet(p_kind TEXT)
RETURNS TABLE (
    id TEXT,
    cost_value NUMERIC,
    unit_profit NUMERIC,
    profit_margin_pct NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_biz_id UUID;
BEGIN
    IF NOT public.is_current_tenant_admin() AND NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'FORBIDDEN: Cost sheet requires Store Admin privileges.'
            USING ERRCODE = '42501';
    END IF;

    v_biz_id := public.get_current_business_id();
    IF v_biz_id IS NULL THEN
        RETURN;
    END IF;

    IF p_kind = 'b2b_products' THEN
        RETURN QUERY
        SELECT
            bp.id::TEXT,
            COALESCE(bp.making_cost, 0)::NUMERIC,
            COALESCE(bp.unit_profit, 0)::NUMERIC,
            COALESCE(bp.profit_margin_pct, 0)::NUMERIC
        FROM public.b2b_products bp
        WHERE bp.business_id = v_biz_id;
    ELSIF p_kind = 'pos_products' THEN
        RETURN QUERY
        SELECT
            pc.product_id::TEXT,
            COALESCE(pc.making_cost, 0)::NUMERIC,
            0::NUMERIC,
            0::NUMERIC
        FROM public.pos_product_costs pc
        WHERE pc.business_id = v_biz_id;
    ELSIF p_kind = 'inventory_items' THEN
        RETURN QUERY
        SELECT
            ii.id::TEXT,
            COALESCE(ii.cost_per_unit, 0)::NUMERIC,
            0::NUMERIC,
            0::NUMERIC
        FROM public.inventory_items ii
        WHERE ii.business_id = v_biz_id;
    ELSIF p_kind = 'channel_inventory_materials' THEN
        RETURN QUERY
        SELECT
            cim.id::TEXT,
            COALESCE(cim.cost_per_unit, 0)::NUMERIC,
            0::NUMERIC,
            0::NUMERIC
        FROM public.channel_inventory_materials cim
        WHERE cim.business_id = v_biz_id;
    ELSE
        RAISE EXCEPTION 'Invalid cost sheet kind: %', p_kind
            USING ERRCODE = '22023';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_tenant_cost_sheet(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_tenant_cost_sheet(TEXT) TO authenticated, service_role;

-- 5. Ensure Cafe POS menu columns & positive price guard exist on products/categories
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'products') THEN
    ALTER TABLE public.products ADD COLUMN IF NOT EXISTS unit_label TEXT DEFAULT 'Pcs';
    ALTER TABLE public.products ADD COLUMN IF NOT EXISTS subtitle TEXT;
    ALTER TABLE public.products ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;
    ALTER TABLE public.products ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT pg_catalog.now();
    ALTER TABLE public.products DROP CONSTRAINT IF EXISTS chk_products_non_negative_price;
    ALTER TABLE public.products
      ADD CONSTRAINT chk_products_non_negative_price
      CHECK (price_cents >= 0) NOT VALID;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'categories') THEN
    ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS icon_emoji TEXT DEFAULT '☕';
    ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT pg_catalog.now();
  END IF;
END $$;

-- 6. Hotfix: Refresh adjust_pos_stock_atomic to ensure standard SQL `current_user`
--    (fixes `missing FROM-clause entry for table "pg_catalog"` on Stock Adjust RPC)
CREATE OR REPLACE FUNCTION public.adjust_pos_stock_atomic(
    p_business_id UUID,
    p_items JSONB,
    p_user_id UUID DEFAULT NULL,
    p_idempotency_key TEXT DEFAULT NULL,
    p_strict_stock BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role TEXT;
    v_caller_biz UUID;
    v_item RECORD;
    v_prod_id UUID;
    v_use_qty NUMERIC;
    v_stock RECORD;
    v_before NUMERIC;
    v_after NUMERIC;
    v_max NUMERIC;
    v_low_threshold NUMERIC;
    v_prod_name TEXT;
    v_recipe RECORD;
    v_deduct NUMERIC;
    v_cur_inv NUMERIC;
    v_cost NUMERIC;
    v_updated_count INTEGER := 0;
    v_notif_count INTEGER := 0;
    v_insufficient_prods JSONB := '[]'::jsonb;
    v_inserted_key TEXT;
BEGIN
    v_role := COALESCE(pg_catalog.current_setting('role', true), '');
    IF p_business_id IS NULL THEN
        RAISE EXCEPTION 'TENANT_ISOLATION_VIOLATION: p_business_id is required'
            USING ERRCODE = '42501';
    END IF;

    IF v_role <> 'service_role' AND current_user NOT IN ('postgres', 'supabase_admin') THEN
        v_caller_biz := public.get_current_business_id();
        IF v_caller_biz IS NULL OR p_business_id IS DISTINCT FROM v_caller_biz THEN
            RAISE EXCEPTION 'TENANT_ISOLATION_VIOLATION: Caller cannot adjust stock for foreign business %', p_business_id
                USING ERRCODE = '42501';
        END IF;
    END IF;

    IF p_idempotency_key IS NOT NULL AND pg_catalog.btrim(p_idempotency_key) <> '' THEN
        INSERT INTO public.pos_stock_idempotency (key, business_id, operation)
        VALUES (pg_catalog.btrim(p_idempotency_key), p_business_id, 'stock_adjust')
        ON CONFLICT (key) DO NOTHING
        RETURNING key INTO v_inserted_key;

        IF v_inserted_key IS NULL THEN
            RETURN pg_catalog.jsonb_build_object(
                'ok', true,
                'already_processed', true,
                'updated', 0,
                'notified', 0,
                'message', 'Idempotent request already processed'
            );
        END IF;
    END IF;

    IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
        RETURN pg_catalog.jsonb_build_object('ok', true, 'skipped', true, 'updated', 0, 'notified', 0);
    END IF;

    IF p_strict_stock THEN
        FOR v_item IN SELECT * FROM pg_catalog.jsonb_to_recordset(p_items) AS x(product_id TEXT, qty NUMERIC)
        LOOP
            IF v_item.product_id IS NOT NULL AND v_item.qty > 0 THEN
                BEGIN
                    v_prod_id := v_item.product_id::uuid;
                EXCEPTION WHEN OTHERS THEN
                    CONTINUE;
                END;

                SELECT ps.available_qty INTO v_before
                FROM public.product_stocks ps
                WHERE ps.product_id = v_prod_id AND ps.business_id = p_business_id
                FOR UPDATE;

                IF COALESCE(v_before, 0) < v_item.qty THEN
                    v_insufficient_prods := v_insufficient_prods || pg_catalog.jsonb_build_object(
                        'product_id', v_item.product_id,
                        'available', COALESCE(v_before, 0),
                        'requested', v_item.qty
                    );
                END IF;
            END IF;
        END LOOP;

        IF pg_catalog.jsonb_array_length(v_insufficient_prods) > 0 THEN
            RAISE EXCEPTION 'INSUFFICIENT_STOCK: %', v_insufficient_prods::text;
        END IF;
    END IF;

    FOR v_item IN SELECT * FROM pg_catalog.jsonb_to_recordset(p_items) AS x(product_id TEXT, qty NUMERIC)
    LOOP
        IF v_item.product_id IS NULL OR v_item.qty IS NULL OR v_item.qty <= 0 THEN
            CONTINUE;
        END IF;

        BEGIN
            v_prod_id := v_item.product_id::uuid;
        EXCEPTION WHEN OTHERS THEN
            CONTINUE;
        END;

        v_use_qty := pg_catalog.floor(v_item.qty);

        SELECT ps.available_qty, ps.max_qty, ps.notify_at_count
        INTO v_stock
        FROM public.product_stocks ps
        WHERE ps.product_id = v_prod_id AND ps.business_id = p_business_id
        FOR UPDATE;

        IF FOUND THEN
            v_before := COALESCE(v_stock.available_qty, 0);
            v_max := COALESCE(v_stock.max_qty, 0);
            v_low_threshold := v_stock.notify_at_count;
            v_after := GREATEST(0, v_before - v_use_qty);

            UPDATE public.product_stocks
            SET available_qty = v_after,
                updated_at = pg_catalog.now()
            WHERE product_id = v_prod_id AND business_id = p_business_id;

            v_updated_count := v_updated_count + 1;

            SELECT pr.name INTO v_prod_name
            FROM public.products pr
            WHERE pr.id = v_prod_id AND pr.business_id = p_business_id;
            IF v_prod_name IS NULL THEN
                v_prod_name := 'Product';
            END IF;

            IF v_low_threshold IS NOT NULL AND v_low_threshold > 0 THEN
                IF v_before > v_low_threshold AND v_after <= v_low_threshold AND v_after > 0 THEN
                    INSERT INTO public.notifications (
                        business_id, product_id, kind, message, meta
                    ) VALUES (
                        p_business_id,
                        v_prod_id,
                        'stock',
                        'Low stock: ' || v_prod_name || ' remaining ' || v_after || ' (threshold ' || v_low_threshold || ')',
                        pg_catalog.jsonb_build_object('remaining', v_after, 'threshold', v_low_threshold)
                    );
                    v_notif_count := v_notif_count + 1;
                END IF;
            END IF;

            IF v_before > 0 AND v_after = 0 THEN
                INSERT INTO public.notifications (
                    business_id, product_id, kind, message, meta
                ) VALUES (
                    p_business_id,
                    v_prod_id,
                    'stock',
                    'Out of stock: ' || v_prod_name,
                    pg_catalog.jsonb_build_object('remaining', v_after, 'max', v_max)
                );
                v_notif_count := v_notif_count + 1;
            END IF;
        ELSE
            IF EXISTS (SELECT 1 FROM public.products pr WHERE pr.id = v_prod_id AND pr.business_id = p_business_id) THEN
                INSERT INTO public.product_stocks (product_id, business_id, max_qty, available_qty)
                VALUES (v_prod_id, p_business_id, 0, 0)
                ON CONFLICT (product_id) DO UPDATE
                SET available_qty = GREATEST(0, public.product_stocks.available_qty - v_use_qty),
                    updated_at = pg_catalog.now()
                WHERE public.product_stocks.business_id = p_business_id;

                v_updated_count := v_updated_count + 1;
            END IF;
        END IF;

        FOR v_recipe IN
            SELECT ir.inventory_item_id, ir.quantity_required, ir.waste_factor_pct
            FROM public.item_recipes ir
            WHERE ir.product_id = v_prod_id AND ir.business_id = p_business_id
        LOOP
            v_deduct := (v_recipe.quantity_required * v_use_qty * (1 + COALESCE(v_recipe.waste_factor_pct, 0) / 100.0));

            UPDATE public.inventory_items
            SET current_stock = GREATEST(0, current_stock - v_deduct),
                updated_at = pg_catalog.now()
            WHERE id = v_recipe.inventory_item_id AND business_id = p_business_id
            RETURNING current_stock, cost_per_unit INTO v_cur_inv, v_cost;

            INSERT INTO public.stock_ledger (
                business_id,
                inventory_item_id,
                transaction_type,
                quantity_delta,
                balance_after,
                unit_cost,
                reason,
                created_by
            ) VALUES (
                p_business_id,
                v_recipe.inventory_item_id,
                'POS_CONSUMPTION',
                -v_deduct,
                COALESCE(v_cur_inv, 0),
                COALESCE(v_cost, 0),
                'POS Order Auto-Deduction (Recipe BOM)',
                COALESCE(p_user_id, auth.uid())
            );
        END LOOP;
    END LOOP;

    RETURN pg_catalog.jsonb_build_object(
        'ok', true,
        'updated', v_updated_count,
        'notified', v_notif_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_pos_stock_atomic(UUID, JSONB, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_pos_stock_atomic(UUID, JSONB, UUID, TEXT, BOOLEAN) TO authenticated, service_role;

COMMIT;
