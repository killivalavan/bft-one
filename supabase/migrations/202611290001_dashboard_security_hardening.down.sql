-- ==============================================================================
-- COUNTERCUB — DASHBOARD & API SECURITY HARDENING (DOWN / ROLLBACK)
-- Migration: 202611290001_dashboard_security_hardening.down.sql
-- ==============================================================================

BEGIN;

DROP TRIGGER IF EXISTS trg_enforce_business_update_invariants ON public.businesses;
DROP FUNCTION IF EXISTS public.enforce_business_update_invariants();
DROP FUNCTION IF EXISTS public.is_current_tenant_stock_manager();

DROP POLICY IF EXISTS "profiles_select_same_tenant" ON public.profiles;
CREATE POLICY "profiles_select_same_tenant"
    ON public.profiles FOR SELECT TO authenticated
    USING (
        id = auth.uid()
        OR (business_id IS NOT NULL AND business_id = public.get_current_business_id())
    );

DO $$
DECLARE
    t_name TEXT;
    restored_tables TEXT[] := ARRAY[
        'salary_entries',
        'salary_settlements',
        'timesheets',
        'leaves',
        'products',
        'categories',
        'expense_price_list'
    ];
BEGIN
    FOREACH t_name IN ARRAY restored_tables
    LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = t_name AND column_name = 'business_id'
        ) THEN
            EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_select_tenant', t_name);
            EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_insert_tenant', t_name);
            EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_update_tenant', t_name);
            EXECUTE pg_catalog.format('DROP POLICY IF EXISTS %I ON public.%I', t_name || '_delete_tenant', t_name);

            EXECUTE pg_catalog.format(
                'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id())',
                t_name || '_select_tenant',
                t_name
            );
            EXECUTE pg_catalog.format(
                'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id())',
                t_name || '_insert_tenant',
                t_name
            );
            EXECUTE pg_catalog.format(
                'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id()) WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id())',
                t_name || '_update_tenant',
                t_name
            );
            EXECUTE pg_catalog.format(
                'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id())',
                t_name || '_delete_tenant',
                t_name
            );
        END IF;
    END LOOP;
END $$;

COMMIT;
