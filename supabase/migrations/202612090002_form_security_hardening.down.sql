-- ==============================================================================
-- Migration: 202612090002_form_security_hardening.down.sql
-- Purpose: Revert form security hardening policies, triggers, and constraints.
-- ==============================================================================

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'external_contacts') THEN
        DROP POLICY IF EXISTS "external_contacts_insert_admin" ON public.external_contacts;
        DROP POLICY IF EXISTS "external_contacts_update_admin" ON public.external_contacts;
        DROP POLICY IF EXISTS "external_contacts_delete_admin" ON public.external_contacts;

        CREATE POLICY "external_contacts_insert_tenant"
            ON public.external_contacts FOR INSERT TO authenticated
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id());
        CREATE POLICY "external_contacts_update_tenant"
            ON public.external_contacts FOR UPDATE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id())
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id());
        CREATE POLICY "external_contacts_delete_tenant"
            ON public.external_contacts FOR DELETE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id());
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'orders') THEN
        DROP TRIGGER IF EXISTS trg_enforce_orders_update_invariants ON public.orders;
        DROP POLICY IF EXISTS "orders_update_guarded" ON public.orders;
        DROP POLICY IF EXISTS "orders_delete_admin" ON public.orders;
        ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS chk_orders_non_negative_total;

        CREATE POLICY "orders_update_tenant"
            ON public.orders FOR UPDATE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id())
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id());
        CREATE POLICY "orders_delete_tenant"
            ON public.orders FOR DELETE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id());
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'order_items') THEN
        DROP POLICY IF EXISTS "order_items_update_admin" ON public.order_items;
        DROP POLICY IF EXISTS "order_items_delete_admin" ON public.order_items;
        ALTER TABLE public.order_items DROP CONSTRAINT IF EXISTS chk_order_items_positive;

        CREATE POLICY "order_items_update_tenant"
            ON public.order_items FOR UPDATE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id())
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id());
        CREATE POLICY "order_items_delete_tenant"
            ON public.order_items FOR DELETE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id());
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'daily_expenses') THEN
        DROP POLICY IF EXISTS "daily_expenses_insert_staff_own" ON public.daily_expenses;
        DROP POLICY IF EXISTS "daily_expenses_update_admin" ON public.daily_expenses;
        DROP POLICY IF EXISTS "daily_expenses_delete_admin" ON public.daily_expenses;
        ALTER TABLE public.daily_expenses DROP CONSTRAINT IF EXISTS chk_daily_expenses_positive;

        CREATE POLICY "daily_expenses_insert_tenant"
            ON public.daily_expenses FOR INSERT TO authenticated
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id());
        CREATE POLICY "daily_expenses_update_tenant"
            ON public.daily_expenses FOR UPDATE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id())
            WITH CHECK (business_id IS NOT NULL AND business_id = public.get_current_business_id());
        CREATE POLICY "daily_expenses_delete_tenant"
            ON public.daily_expenses FOR DELETE TO authenticated
            USING (business_id IS NOT NULL AND business_id = public.get_current_business_id());
    END IF;
END $$;

DROP FUNCTION IF EXISTS public.enforce_orders_update_invariants();

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT COALESCE(
        (
            SELECT p.is_super_admin
            FROM public.profiles p
            WHERE p.id = auth.uid()
            LIMIT 1
        ),
        false
    );
$$;
