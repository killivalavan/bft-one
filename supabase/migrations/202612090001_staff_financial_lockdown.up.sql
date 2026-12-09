-- ==============================================================================
-- Migration: 202612090001_staff_financial_lockdown.up.sql
-- Purpose: Enforce strict Store Admin-only database access for financial tables,
--          cost columns, daily_sales (Cash/UPI), legacy enabled_modules blobs,
--          and historical orders.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Admin-Only SELECT Policies for Financial, Inventory & Import Tables
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    t_name TEXT;
    admin_only_select_tables TEXT[] := ARRAY[
        'b2b_expenses',
        'inventory_items',
        'invoices',
        'purchase_orders',
        'purchase_order_items',
        'suppliers',
        'waste_logs',
        'channel_waste_logs',
        'stock_audits',
        'stock_audit_items',
        'data_import_jobs',
        'data_import_files',
        'data_import_mappings',
        'data_import_staging',
        'data_import_errors',
        'data_import_logs'
    ];
BEGIN
    FOREACH t_name IN ARRAY admin_only_select_tables
    LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = t_name
              AND column_name = 'business_id'
        ) THEN
            EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_select_tenant', t_name);
            EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_select_admin', t_name);
            EXECUTE pg_catalog.format(
                'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
                t_name || '_select_admin',
                t_name
            );
        END IF;
    END LOOP;
END $$;

-- ------------------------------------------------------------------------------
-- 2. daily_expenses: Admin sees all; Staff see only their own submitted entries
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'daily_expenses'
    ) THEN
        DROP POLICY IF EXISTS "daily_expenses_select_tenant" ON public.daily_expenses;
        DROP POLICY IF EXISTS "daily_expenses_select_admin_or_own" ON public.daily_expenses;
        CREATE POLICY "daily_expenses_select_admin_or_own"
            ON public.daily_expenses FOR SELECT TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND (public.is_current_tenant_admin() OR submitted_by = auth.uid())
            );
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 3. daily_sales (Cash & UPI): Admin-only direct table access
--    Staff Cash Settlement uses /api/sales/settlement (cash-only, server-filtered)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'daily_sales'
    ) THEN
        DROP POLICY IF EXISTS "daily_sales_select_tenant" ON public.daily_sales;
        DROP POLICY IF EXISTS "daily_sales_insert_tenant" ON public.daily_sales;
        DROP POLICY IF EXISTS "daily_sales_update_tenant" ON public.daily_sales;
        DROP POLICY IF EXISTS "daily_sales_delete_tenant" ON public.daily_sales;

        DROP POLICY IF EXISTS "daily_sales_select_admin" ON public.daily_sales;
        DROP POLICY IF EXISTS "daily_sales_insert_admin" ON public.daily_sales;
        DROP POLICY IF EXISTS "daily_sales_update_admin" ON public.daily_sales;
        DROP POLICY IF EXISTS "daily_sales_delete_admin" ON public.daily_sales;

        CREATE POLICY "daily_sales_select_admin"
            ON public.daily_sales FOR SELECT TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND public.is_current_tenant_admin()
            );

        CREATE POLICY "daily_sales_insert_admin"
            ON public.daily_sales FOR INSERT TO authenticated
            WITH CHECK (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND public.is_current_tenant_admin()
            );

        CREATE POLICY "daily_sales_update_admin"
            ON public.daily_sales FOR UPDATE TO authenticated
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

        CREATE POLICY "daily_sales_delete_admin"
            ON public.daily_sales FOR DELETE TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND public.is_current_tenant_admin()
            );
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4. Column-Level Cost Revocation + Admin-Only Cost Sheet RPC
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    t_name TEXT;
    col_list TEXT;
    cost_tables TEXT[] := ARRAY[
        'b2b_products',
        'channel_inventory_materials'
    ];
BEGIN
    FOREACH t_name IN ARRAY cost_tables
    LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = t_name
        ) THEN
            SELECT pg_catalog.string_agg(pg_catalog.quote_ident(column_name), ', ' ORDER BY ordinal_position)
            INTO col_list
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = t_name
              AND column_name NOT IN (
                  'making_cost',
                  'unit_profit',
                  'profit_margin_pct',
                  'cost_per_unit',
                  'unit_cost',
                  'total_cost'
              );

            IF col_list IS NOT NULL THEN
                EXECUTE pg_catalog.format('REVOKE SELECT ON public.%I FROM authenticated', t_name);
                EXECUTE pg_catalog.format('GRANT SELECT (%s) ON public.%I TO authenticated', col_list, t_name);
            END IF;
        END IF;
    END LOOP;
END $$;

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

-- ------------------------------------------------------------------------------
-- 5. business_private_store: Move legacy financial blobs out of enabled_modules
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.business_private_store (
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
    PRIMARY KEY (business_id, key)
);

ALTER TABLE public.business_private_store ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.business_private_store FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_private_store TO authenticated, service_role;

DROP POLICY IF EXISTS "business_private_store_select_admin" ON public.business_private_store;
DROP POLICY IF EXISTS "business_private_store_insert_admin" ON public.business_private_store;
DROP POLICY IF EXISTS "business_private_store_update_admin" ON public.business_private_store;
DROP POLICY IF EXISTS "business_private_store_delete_admin" ON public.business_private_store;

CREATE POLICY "business_private_store_select_admin"
    ON public.business_private_store FOR SELECT TO authenticated
    USING (
        business_id IS NOT NULL
        AND business_id = public.get_current_business_id()
        AND public.is_current_tenant_admin()
    );

CREATE POLICY "business_private_store_insert_admin"
    ON public.business_private_store FOR INSERT TO authenticated
    WITH CHECK (
        business_id IS NOT NULL
        AND business_id = public.get_current_business_id()
        AND public.is_current_tenant_admin()
    );

CREATE POLICY "business_private_store_update_admin"
    ON public.business_private_store FOR UPDATE TO authenticated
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

CREATE POLICY "business_private_store_delete_admin"
    ON public.business_private_store FOR DELETE TO authenticated
    USING (
        business_id IS NOT NULL
        AND business_id = public.get_current_business_id()
        AND public.is_current_tenant_admin()
    );

-- Backfill legacy blobs from businesses.enabled_modules into business_private_store
INSERT INTO public.business_private_store (business_id, key, data)
SELECT
    b.id,
    kv.key,
    kv.value
FROM public.businesses b
CROSS JOIN LATERAL jsonb_each(COALESCE(b.enabled_modules, '{}'::jsonb)) AS kv(key, value)
WHERE kv.key IN (
    '_b2b_data',
    '_b2c_data',
    '_b2b_clients',
    '_b2c_clients',
    '_b2b_inventory',
    '_b2c_inventory'
)
ON CONFLICT (business_id, key) DO UPDATE
SET data = EXCLUDED.data,
    updated_at = pg_catalog.now();

-- Strip sensitive blobs from public.businesses.enabled_modules
UPDATE public.businesses
SET enabled_modules = enabled_modules
    - '_b2b_data'
    - '_b2c_data'
    - '_b2b_clients'
    - '_b2c_clients'
    - '_b2b_inventory'
    - '_b2c_inventory'
WHERE enabled_modules ?| ARRAY[
    '_b2b_data',
    '_b2c_data',
    '_b2b_clients',
    '_b2c_clients',
    '_b2b_inventory',
    '_b2c_inventory'
];

-- ------------------------------------------------------------------------------
-- 6. orders & order_items: Staff can only read last 24 hours; Admins see all
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'orders'
    ) THEN
        DROP POLICY IF EXISTS "orders_select_tenant" ON public.orders;
        DROP POLICY IF EXISTS "orders_select_admin_or_recent" ON public.orders;
        CREATE POLICY "orders_select_admin_or_recent"
            ON public.orders FOR SELECT TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND (
                    public.is_current_tenant_admin()
                    OR created_at >= (pg_catalog.now() - INTERVAL '24 hours')
                )
            );
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'order_items'
    ) THEN
        DROP POLICY IF EXISTS "order_items_select_tenant" ON public.order_items;
        DROP POLICY IF EXISTS "order_items_select_admin_or_recent" ON public.order_items;
        CREATE POLICY "order_items_select_admin_or_recent"
            ON public.order_items FOR SELECT TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND (
                    public.is_current_tenant_admin()
                    OR EXISTS (
                        SELECT 1 FROM public.orders o
                        WHERE o.id = order_items.order_id
                          AND o.business_id = public.get_current_business_id()
                          AND o.created_at >= (pg_catalog.now() - INTERVAL '24 hours')
                    )
                )
            );
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 7. Atomic Payment Settlement RPCs (prevents concurrent balance overwrite)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_b2c_payment_atomic(
    p_business_id UUID,
    p_client_id TEXT,
    p_amount NUMERIC,
    p_type TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_remaining NUMERIC := GREATEST(0, COALESCE(p_amount, 0));
    v_apply NUMERIC;
    v_row RECORD;
BEGIN
    IF p_business_id IS NULL OR p_business_id <> public.get_current_business_id() THEN
        RAISE EXCEPTION 'FORBIDDEN: Business mismatch' USING ERRCODE = '42501';
    END IF;
    IF v_remaining <= 0 THEN
        RETURN;
    END IF;

    IF p_type = 'wallet_topup' THEN
        UPDATE public.b2b_clients
        SET b2c_meta = pg_catalog.jsonb_set(
                COALESCE(b2c_meta, '{}'::jsonb),
                '{wallet_balance}',
                to_jsonb(COALESCE((b2c_meta->>'wallet_balance')::numeric, 0) + v_remaining),
                true
            ),
            updated_at = pg_catalog.now()
        WHERE id = p_client_id
          AND business_id = p_business_id
          AND channel = 'b2c';
        RETURN;
    END IF;

    FOR v_row IN
        SELECT id, COALESCE(paid_amount, 0) AS paid_amount, COALESCE(balance_due, 0) AS balance_due
        FROM public.b2b_dispatches
        WHERE business_id = p_business_id
          AND channel = 'b2c'
          AND client_id = p_client_id
          AND status <> 'paid'
        ORDER BY date ASC
        FOR UPDATE
    LOOP
        EXIT WHEN v_remaining <= 0;
        IF v_row.balance_due <= 0 THEN
            CONTINUE;
        END IF;
        v_apply := LEAST(v_remaining, v_row.balance_due);
        v_remaining := v_remaining - v_apply;

        UPDATE public.b2b_dispatches
        SET paid_amount = v_row.paid_amount + v_apply,
            balance_due = GREATEST(0, v_row.balance_due - v_apply),
            status = CASE WHEN GREATEST(0, v_row.balance_due - v_apply) <= 0 THEN 'paid' ELSE 'pending' END,
            updated_at = pg_catalog.now()
        WHERE id = v_row.id
          AND business_id = p_business_id;
    END LOOP;

    IF v_remaining > 0 THEN
        UPDATE public.b2b_clients
        SET b2c_meta = pg_catalog.jsonb_set(
                COALESCE(b2c_meta, '{}'::jsonb),
                '{wallet_balance}',
                to_jsonb(COALESCE((b2c_meta->>'wallet_balance')::numeric, 0) + v_remaining),
                true
            ),
            updated_at = pg_catalog.now()
        WHERE id = p_client_id
          AND business_id = p_business_id
          AND channel = 'b2c';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_b2c_payment_atomic(UUID, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_b2c_payment_atomic(UUID, TEXT, NUMERIC, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.apply_b2b_payment_atomic(
    p_business_id UUID,
    p_allocations JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    v_item JSONB;
    v_id TEXT;
    v_delta NUMERIC;
    v_row RECORD;
BEGIN
    IF p_business_id IS NULL OR p_business_id <> public.get_current_business_id() THEN
        RAISE EXCEPTION 'FORBIDDEN: Business mismatch' USING ERRCODE = '42501';
    END IF;

    FOR v_item IN SELECT * FROM pg_catalog.jsonb_array_elements(COALESCE(p_allocations, '[]'::jsonb))
    LOOP
        v_id := v_item->>'id';
        v_delta := GREATEST(0, COALESCE((v_item->>'amount')::numeric, 0));
        IF v_id IS NULL OR v_delta <= 0 THEN
            CONTINUE;
        END IF;

        SELECT id, COALESCE(total_amount, 0) AS total_amount, COALESCE(paid_amount, 0) AS paid_amount
        INTO v_row
        FROM public.b2b_dispatches
        WHERE id = v_id AND business_id = p_business_id
        FOR UPDATE;

        IF FOUND THEN
            UPDATE public.b2b_dispatches
            SET paid_amount = v_row.paid_amount + v_delta,
                balance_due = GREATEST(0, v_row.total_amount - (v_row.paid_amount + v_delta)),
                status = CASE WHEN GREATEST(0, v_row.total_amount - (v_row.paid_amount + v_delta)) <= 0 THEN 'paid' ELSE 'pending' END,
                updated_at = pg_catalog.now()
            WHERE id = v_id AND business_id = p_business_id;
        END IF;
    END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_b2b_payment_atomic(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_b2b_payment_atomic(UUID, JSONB) TO authenticated, service_role;
