-- ==============================================================================
-- Migration: 202612090001_staff_financial_lockdown.down.sql
-- Purpose: Revert staff financial lockdown policies, column grants, and
--          business_private_store migration.
-- ==============================================================================

-- 1. Restore orders & order_items SELECT policies
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'orders') THEN
        DROP POLICY IF EXISTS "orders_select_admin_or_recent" ON public.orders;
        CREATE POLICY "orders_select_tenant"
            ON public.orders FOR SELECT TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id());
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'order_items') THEN
        DROP POLICY IF EXISTS "order_items_select_admin_or_recent" ON public.order_items;
        CREATE POLICY "order_items_select_tenant"
            ON public.order_items FOR SELECT TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id());
    END IF;
END $$;

-- 2. Restore legacy blobs back to businesses.enabled_modules (if table exists)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'business_private_store') THEN
        UPDATE public.businesses b
        SET enabled_modules = COALESCE(b.enabled_modules, '{}'::jsonb) || COALESCE(
            (
                SELECT pg_catalog.jsonb_object_agg(bps.key, bps.data)
                FROM public.business_private_store bps
                WHERE bps.business_id = b.id
            ),
            '{}'::jsonb
        )
        WHERE EXISTS (
            SELECT 1 FROM public.business_private_store bps WHERE bps.business_id = b.id
        );

        DROP TABLE IF EXISTS public.business_private_store;
    END IF;
END $$;

-- 3. Restore full SELECT on cost tables and drop RPC
DROP FUNCTION IF EXISTS public.apply_b2c_payment_atomic(UUID, TEXT, NUMERIC, TEXT);
DROP FUNCTION IF EXISTS public.apply_b2b_payment_atomic(UUID, JSONB);
DROP FUNCTION IF EXISTS public.get_tenant_cost_sheet(TEXT);

DO $$
DECLARE
    t_name TEXT;
    cost_tables TEXT[] := ARRAY[
        'b2b_products',
        'channel_inventory_materials'
    ];
BEGIN
    FOREACH t_name IN ARRAY cost_tables
    LOOP
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t_name) THEN
            EXECUTE pg_catalog.format('GRANT SELECT ON public.%I TO authenticated', t_name);
        END IF;
    END LOOP;
END $$;

-- 4. Restore daily_sales & daily_expenses policies
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'daily_sales') THEN
        DROP POLICY IF EXISTS "daily_sales_select_admin" ON public.daily_sales;
        DROP POLICY IF EXISTS "daily_sales_insert_admin" ON public.daily_sales;
        DROP POLICY IF EXISTS "daily_sales_update_admin" ON public.daily_sales;
        DROP POLICY IF EXISTS "daily_sales_delete_admin" ON public.daily_sales;

        CREATE POLICY "daily_sales_select_tenant"
            ON public.daily_sales FOR SELECT TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id());
        CREATE POLICY "daily_sales_insert_tenant"
            ON public.daily_sales FOR INSERT TO authenticated
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id());
        CREATE POLICY "daily_sales_update_tenant"
            ON public.daily_sales FOR UPDATE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id())
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id());
        CREATE POLICY "daily_sales_delete_tenant"
            ON public.daily_sales FOR DELETE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id());
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'daily_expenses') THEN
        DROP POLICY IF EXISTS "daily_expenses_select_admin_or_own" ON public.daily_expenses;
        CREATE POLICY "daily_expenses_select_tenant"
            ON public.daily_expenses FOR SELECT TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id());
    END IF;
END $$;

-- 5. Restore tenant-wide SELECT policies on admin-only tables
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
            EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_select_admin', t_name);
            EXECUTE pg_catalog.format(
                'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id())',
                t_name || '_select_tenant',
                t_name
            );
        END IF;
    END LOOP;
END $$;
