-- ==============================================================================
-- Migration: 202612090002_form_security_hardening.up.sql
-- Purpose: Close direct browser-to-Supabase form tampering gaps:
--   1. Strict column allowlist on public.profiles for non-admins.
--   2. daily_expenses: admin-only UPDATE/DELETE, staff INSERT own + positive CHECK.
--   3. orders / order_items: admin-only DELETE, locked total/cancel UPDATE + CHECK.
--   4. external_contacts: admin-only INSERT/UPDATE/DELETE.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. public.profiles: Non-admin staff may ONLY update contact_number,
--    emergency_contact_number, and updated_at.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_profile_security_invariants()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role TEXT;
BEGIN
    v_role := COALESCE(pg_catalog.current_setting('role', true), '');

    IF v_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        NEW.is_super_admin := false;
        IF NOT public.is_current_tenant_admin() THEN
            RAISE EXCEPTION 'FORBIDDEN: Only Store Administrators can create profiles in their workspace.'
                USING ERRCODE = '42501';
        END IF;
        IF NEW.business_id IS NULL OR NEW.business_id IS DISTINCT FROM public.get_current_business_id() THEN
            RAISE EXCEPTION 'TENANT_ISOLATION_VIOLATION: Cannot create a profile for another business workspace.'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.is_super_admin IS DISTINCT FROM OLD.is_super_admin THEN
            RAISE EXCEPTION 'PRIVILEGE_ESCALATION_BLOCKED: Cannot modify is_super_admin flag.'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.business_id IS DISTINCT FROM OLD.business_id THEN
            RAISE EXCEPTION 'TENANT_ISOLATION_VIOLATION: Cannot reassign profile business_id.'
                USING ERRCODE = '42501';
        END IF;

        IF NOT public.is_current_tenant_admin() THEN
            IF (pg_catalog.to_jsonb(NEW) - ARRAY['contact_number', 'emergency_contact_number', 'updated_at'])
               IS DISTINCT FROM
               (pg_catalog.to_jsonb(OLD) - ARRAY['contact_number', 'emergency_contact_number', 'updated_at']) THEN
                RAISE EXCEPTION 'PRIVILEGE_ESCALATION_BLOCKED: Staff may only update their contact numbers.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;

        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. daily_expenses: Admin-only UPDATE/DELETE, staff INSERT own, positive CHECK
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'daily_expenses') THEN
        DROP POLICY IF EXISTS "daily_expenses_insert_tenant" ON public.daily_expenses;
        DROP POLICY IF EXISTS "daily_expenses_update_tenant" ON public.daily_expenses;
        DROP POLICY IF EXISTS "daily_expenses_delete_tenant" ON public.daily_expenses;
        DROP POLICY IF EXISTS "daily_expenses_insert_staff_own" ON public.daily_expenses;
        DROP POLICY IF EXISTS "daily_expenses_update_admin" ON public.daily_expenses;
        DROP POLICY IF EXISTS "daily_expenses_delete_admin" ON public.daily_expenses;

        CREATE POLICY "daily_expenses_insert_staff_own"
            ON public.daily_expenses FOR INSERT TO authenticated
            WITH CHECK (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND (public.is_current_tenant_admin() OR submitted_by = auth.uid())
            );

        CREATE POLICY "daily_expenses_update_admin"
            ON public.daily_expenses FOR UPDATE TO authenticated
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

        CREATE POLICY "daily_expenses_delete_admin"
            ON public.daily_expenses FOR DELETE TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND public.is_current_tenant_admin()
            );

        ALTER TABLE public.daily_expenses DROP CONSTRAINT IF EXISTS chk_daily_expenses_positive;
        ALTER TABLE public.daily_expenses
            ADD CONSTRAINT chk_daily_expenses_positive
            CHECK (price_cents >= 0 AND quantity > 0) NOT VALID;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 3. orders & order_items: Admin-only DELETE, guarded UPDATE, positive CHECK
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'orders') THEN
        DROP POLICY IF EXISTS "orders_update_tenant" ON public.orders;
        DROP POLICY IF EXISTS "orders_delete_tenant" ON public.orders;
        DROP POLICY IF EXISTS "orders_update_guarded" ON public.orders;
        DROP POLICY IF EXISTS "orders_delete_admin" ON public.orders;

        CREATE POLICY "orders_update_guarded"
            ON public.orders FOR UPDATE TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND (public.is_current_tenant_admin() OR status = 'pending')
            )
            WITH CHECK (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND (
                    public.is_current_tenant_admin()
                    OR status = 'delivered'
                )
            );

        CREATE POLICY "orders_delete_admin"
            ON public.orders FOR DELETE TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND public.is_current_tenant_admin()
            );

        ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS chk_orders_non_negative_total;
        ALTER TABLE public.orders
            ADD CONSTRAINT chk_orders_non_negative_total
            CHECK (total_cents >= 0) NOT VALID;
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'order_items') THEN
        DROP POLICY IF EXISTS "order_items_update_tenant" ON public.order_items;
        DROP POLICY IF EXISTS "order_items_delete_tenant" ON public.order_items;
        DROP POLICY IF EXISTS "order_items_update_admin" ON public.order_items;
        DROP POLICY IF EXISTS "order_items_delete_admin" ON public.order_items;

        CREATE POLICY "order_items_update_admin"
            ON public.order_items FOR UPDATE TO authenticated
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

        CREATE POLICY "order_items_delete_admin"
            ON public.order_items FOR DELETE TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND public.is_current_tenant_admin()
            );

        ALTER TABLE public.order_items DROP CONSTRAINT IF EXISTS chk_order_items_positive;
        ALTER TABLE public.order_items
            ADD CONSTRAINT chk_order_items_positive
            CHECK (qty > 0 AND price_cents >= 0) NOT VALID;
    END IF;
END $$;

-- Prevent staff from altering order totals/items when marking a pending order delivered
CREATE OR REPLACE FUNCTION public.enforce_orders_update_invariants()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_role TEXT;
BEGIN
    v_role := COALESCE(pg_catalog.current_setting('role', true), '');
    IF v_role = 'service_role'
       OR current_user IN ('postgres', 'supabase_admin')
       OR public.is_current_tenant_admin() THEN
        RETURN NEW;
    END IF;

    IF (pg_catalog.to_jsonb(NEW) - ARRAY['status', 'updated_at'])
       IS DISTINCT FROM
       (pg_catalog.to_jsonb(OLD) - ARRAY['status', 'updated_at']) THEN
        RAISE EXCEPTION 'FORBIDDEN: Staff cannot modify order amounts or details.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'orders') THEN
        DROP TRIGGER IF EXISTS trg_enforce_orders_update_invariants ON public.orders;
        CREATE TRIGGER trg_enforce_orders_update_invariants
            BEFORE UPDATE ON public.orders
            FOR EACH ROW
            EXECUTE FUNCTION public.enforce_orders_update_invariants();
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4. external_contacts: Admin-only INSERT / UPDATE / DELETE
-- ------------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'external_contacts') THEN
        DROP POLICY IF EXISTS "external_contacts_insert_tenant" ON public.external_contacts;
        DROP POLICY IF EXISTS "external_contacts_update_tenant" ON public.external_contacts;
        DROP POLICY IF EXISTS "external_contacts_delete_tenant" ON public.external_contacts;
        DROP POLICY IF EXISTS "external_contacts_insert_admin" ON public.external_contacts;
        DROP POLICY IF EXISTS "external_contacts_update_admin" ON public.external_contacts;
        DROP POLICY IF EXISTS "external_contacts_delete_admin" ON public.external_contacts;

        CREATE POLICY "external_contacts_insert_admin"
            ON public.external_contacts FOR INSERT TO authenticated
            WITH CHECK (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND public.is_current_tenant_admin()
            );

        CREATE POLICY "external_contacts_update_admin"
            ON public.external_contacts FOR UPDATE TO authenticated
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

        CREATE POLICY "external_contacts_delete_admin"
            ON public.external_contacts FOR DELETE TO authenticated
            USING (
                business_id IS NOT NULL
                AND business_id = public.get_current_business_id()
                AND public.is_current_tenant_admin()
            );
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 5. public.is_super_admin(): Enforce MFA AAL2 at the PostgreSQL layer
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (
        COALESCE(pg_catalog.nullif(auth.jwt() ->> 'aal', ''), 'aal1') = 'aal2'
    ) AND COALESCE(
        (
            SELECT p.is_super_admin
            FROM public.profiles p
            WHERE p.id = auth.uid()
            LIMIT 1
        ),
        false
    );
$$;
