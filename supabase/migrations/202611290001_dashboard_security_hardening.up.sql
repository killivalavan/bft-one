-- ==============================================================================
-- COUNTERCUB — DASHBOARD & API SECURITY HARDENING (UP)
-- Migration: 202611290001_dashboard_security_hardening.up.sql
-- Rollback:  202611290001_dashboard_security_hardening.down.sql
--
-- Remediates:
--   1. Tighten RLS on salary_entries, salary_settlements, timesheets, leaves,
--      products, categories, and expense_price_list (prevent staff payroll,
--      attendance backdating, and price-list tampering via direct REST).
--   2. Protect public.businesses.name and platform-controlled enabled_modules
--      keys via BEFORE UPDATE trigger so Store Admins cannot spoof store names
--      or self-enable locked modules.
--   3. Restrict public.profiles SELECT to own profile or tenant admin
--      (prevent staff from reading coworkers' Aadhaar & salary PII).
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. PROTECT public.businesses NAME & PLATFORM MODULE FLAGS FROM TENANT SPOOFING
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.enforce_business_update_invariants()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role TEXT;
    v_protected_keys TEXT[] := ARRAY[
        'pos',
        'billing',
        'inventory',
        'expenses',
        'analytics',
        'employees',
        'baker_mode',
        'b2c_mode',
        'b2b_bridge',
        'store_id',
        'store_prefix'
    ];
    v_key TEXT;
    v_old_mods JSONB;
    v_new_mods JSONB;
BEGIN
    v_role := COALESCE(pg_catalog.current_setting('role', true), '');

    -- Trusted service_role, DB superuser, and verified Super Admins may update all fields
    IF v_role = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin')
       OR public.is_super_admin() THEN
        RETURN NEW;
    END IF;

    -- Store Admins cannot rename their business directly
    IF NEW.name IS DISTINCT FROM OLD.name THEN
        RAISE EXCEPTION 'FORBIDDEN: Business name can only be changed by Platform Super Admin.'
            USING ERRCODE = '42501';
    END IF;

    -- Preserve platform-controlled module flags & store identifiers in enabled_modules
    v_old_mods := COALESCE(OLD.enabled_modules, '{}'::jsonb);
    v_new_mods := COALESCE(NEW.enabled_modules, '{}'::jsonb);

    FOREACH v_key IN ARRAY v_protected_keys
    LOOP
        IF v_old_mods ? v_key THEN
            v_new_mods := pg_catalog.jsonb_set(v_new_mods, ARRAY[v_key], v_old_mods -> v_key, true);
        ELSE
            v_new_mods := v_new_mods - v_key;
        END IF;
    END LOOP;

    NEW.enabled_modules := v_new_mods;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_business_update_invariants ON public.businesses;
CREATE TRIGGER trg_enforce_business_update_invariants
    BEFORE UPDATE ON public.businesses
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_business_update_invariants();

-- ==============================================================================
-- 2. RESTRICT public.profiles SELECT TO OWN PROFILE OR TENANT ADMIN
-- ==============================================================================

DROP POLICY IF EXISTS "profiles_select_same_tenant" ON public.profiles;
CREATE POLICY "profiles_select_same_tenant"
    ON public.profiles FOR SELECT TO authenticated
    USING (
        id = auth.uid()
        OR (
            business_id IS NOT NULL
            AND business_id = public.get_current_business_id()
            AND public.is_current_tenant_admin()
        )
    );

-- ==============================================================================
-- 3. TIGHTEN RLS ON PAYROLL, ATTENDANCE, AND CATALOG/PRICE TABLES
-- ==============================================================================

-- 3.1 Helper: is caller tenant admin OR stock manager for current business
CREATE OR REPLACE FUNCTION public.is_current_tenant_stock_manager()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID;
    v_active_biz UUID;
    v_allowed BOOLEAN;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;

    v_active_biz := public.get_current_business_id();
    IF v_active_biz IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT ((COALESCE(p.is_admin, false) OR COALESCE(p.is_stock_manager, false)) AND p.business_id = v_active_biz)
           OR COALESCE(p.is_super_admin, false)
    INTO v_allowed
    FROM public.profiles p
    WHERE p.id = v_uid
    LIMIT 1;

    RETURN COALESCE(v_allowed, false);
END;
$$;

REVOKE ALL ON FUNCTION public.is_current_tenant_stock_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_current_tenant_stock_manager() TO authenticated, service_role;

-- 3.2 salary_entries & salary_settlements: staff can only SELECT own; Admin-only writes
DO $$
DECLARE
    t_name TEXT;
    payroll_tables TEXT[] := ARRAY['salary_entries', 'salary_settlements'];
BEGIN
    FOREACH t_name IN ARRAY payroll_tables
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
                'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND (user_id = auth.uid() OR public.is_current_tenant_admin()))',
                t_name || '_select_tenant',
                t_name
            );
            EXECUTE pg_catalog.format(
                'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
                t_name || '_insert_tenant',
                t_name
            );
            EXECUTE pg_catalog.format(
                'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin()) WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
                t_name || '_update_tenant',
                t_name
            );
            EXECUTE pg_catalog.format(
                'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())',
                t_name || '_delete_tenant',
                t_name
            );
        END IF;
    END LOOP;
END $$;

-- 3.3 timesheets & leaves: staff can SELECT own and INSERT own (timesheets within 2-day TZ window); Admin manages all
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'timesheets' AND column_name = 'business_id') THEN
        DROP POLICY IF EXISTS "timesheets_select_tenant" ON public.timesheets;
        DROP POLICY IF EXISTS "timesheets_insert_tenant" ON public.timesheets;
        DROP POLICY IF EXISTS "timesheets_update_tenant" ON public.timesheets;
        DROP POLICY IF EXISTS "timesheets_delete_tenant" ON public.timesheets;

        CREATE POLICY "timesheets_select_tenant"
            ON public.timesheets FOR SELECT TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND (user_id = auth.uid() OR public.is_current_tenant_admin())
            );

        CREATE POLICY "timesheets_insert_tenant"
            ON public.timesheets FOR INSERT TO authenticated
            WITH CHECK (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND (
                    public.is_current_tenant_admin()
                    OR (user_id = auth.uid() AND work_date >= (CURRENT_DATE - 2))
                )
            );

        CREATE POLICY "timesheets_update_tenant"
            ON public.timesheets FOR UPDATE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin());

        CREATE POLICY "timesheets_delete_tenant"
            ON public.timesheets FOR DELETE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin());
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'leaves' AND column_name = 'business_id') THEN
        DROP POLICY IF EXISTS "leaves_select_tenant" ON public.leaves;
        DROP POLICY IF EXISTS "leaves_insert_tenant" ON public.leaves;
        DROP POLICY IF EXISTS "leaves_update_tenant" ON public.leaves;
        DROP POLICY IF EXISTS "leaves_delete_tenant" ON public.leaves;

        CREATE POLICY "leaves_select_tenant"
            ON public.leaves FOR SELECT TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND (user_id = auth.uid() OR public.is_current_tenant_admin())
            );

        CREATE POLICY "leaves_insert_tenant"
            ON public.leaves FOR INSERT TO authenticated
            WITH CHECK (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND (user_id = auth.uid() OR public.is_current_tenant_admin())
            );

        CREATE POLICY "leaves_update_tenant"
            ON public.leaves FOR UPDATE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin());

        CREATE POLICY "leaves_delete_tenant"
            ON public.leaves FOR DELETE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin());
    END IF;
END $$;

-- 3.4 products, categories, expense_price_list: same-tenant SELECT; Admin/StockManager writes
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'products' AND column_name = 'business_id') THEN
        DROP POLICY IF EXISTS "products_insert_tenant" ON public.products;
        DROP POLICY IF EXISTS "products_update_tenant" ON public.products;
        DROP POLICY IF EXISTS "products_delete_tenant" ON public.products;

        CREATE POLICY "products_insert_tenant"
            ON public.products FOR INSERT TO authenticated
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_stock_manager());
        CREATE POLICY "products_update_tenant"
            ON public.products FOR UPDATE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_stock_manager())
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_stock_manager());
        CREATE POLICY "products_delete_tenant"
            ON public.products FOR DELETE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_stock_manager());
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'categories' AND column_name = 'business_id') THEN
        DROP POLICY IF EXISTS "categories_insert_tenant" ON public.categories;
        DROP POLICY IF EXISTS "categories_update_tenant" ON public.categories;
        DROP POLICY IF EXISTS "categories_delete_tenant" ON public.categories;

        CREATE POLICY "categories_insert_tenant"
            ON public.categories FOR INSERT TO authenticated
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_stock_manager());
        CREATE POLICY "categories_update_tenant"
            ON public.categories FOR UPDATE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_stock_manager())
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_stock_manager());
        CREATE POLICY "categories_delete_tenant"
            ON public.categories FOR DELETE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_stock_manager());
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'expense_price_list' AND column_name = 'business_id') THEN
        DROP POLICY IF EXISTS "expense_price_list_insert_tenant" ON public.expense_price_list;
        DROP POLICY IF EXISTS "expense_price_list_update_tenant" ON public.expense_price_list;
        DROP POLICY IF EXISTS "expense_price_list_delete_tenant" ON public.expense_price_list;

        CREATE POLICY "expense_price_list_insert_tenant"
            ON public.expense_price_list FOR INSERT TO authenticated
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin());
        CREATE POLICY "expense_price_list_update_tenant"
            ON public.expense_price_list FOR UPDATE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin())
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin());
        CREATE POLICY "expense_price_list_delete_tenant"
            ON public.expense_price_list FOR DELETE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id() AND public.is_current_tenant_admin());
    END IF;
END $$;

COMMIT;
