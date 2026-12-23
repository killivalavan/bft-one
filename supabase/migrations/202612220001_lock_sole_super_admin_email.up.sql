-- ==============================================================================
-- Migration: 202612220001_lock_sole_super_admin_email.up.sql
-- Purpose: Enforce support@countercub.com as the ONLY Platform Super Admin and
--          make its email and Super Admin status immutable at the database layer.
-- ==============================================================================

BEGIN;

-- 1. Demote any non-canonical Super Admin rows if present
UPDATE public.profiles
SET is_super_admin = FALSE,
    is_admin = FALSE,
    is_stock_manager = FALSE
WHERE is_super_admin = TRUE
  AND lower(COALESCE(email, '')) <> 'support@countercub.com';

-- 2. Trigger function enforcing sole & immutable Super Admin email
CREATE OR REPLACE FUNCTION public.enforce_sole_immutable_super_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.is_super_admin = TRUE AND lower(COALESCE(OLD.email, '')) = 'support@countercub.com' THEN
            RAISE EXCEPTION 'SUPER_ADMIN_DELETE_BLOCKED: The sole Platform Super Admin profile (support@countercub.com) cannot be deleted.';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        -- Block changing email on any Super Admin profile
        IF OLD.is_super_admin = TRUE AND lower(COALESCE(NEW.email, '')) IS DISTINCT FROM lower(COALESCE(OLD.email, '')) THEN
            RAISE EXCEPTION 'SUPER_ADMIN_EMAIL_IMMUTABLE: Platform Super Admin email (support@countercub.com) is locked and cannot be changed.';
        END IF;

        -- Block accidental or malicious demotion of support@countercub.com
        IF OLD.is_super_admin = TRUE
           AND lower(COALESCE(OLD.email, '')) = 'support@countercub.com'
           AND COALESCE(NEW.is_super_admin, FALSE) = FALSE THEN
            RAISE EXCEPTION 'SUPER_ADMIN_DEMOTE_BLOCKED: support@countercub.com is the locked Platform Super Admin and cannot be demoted.';
        END IF;
    END IF;

    -- On INSERT or UPDATE: only support@countercub.com may hold is_super_admin = TRUE
    IF COALESCE(NEW.is_super_admin, FALSE) = TRUE
       AND lower(COALESCE(NEW.email, '')) <> 'support@countercub.com' THEN
        RAISE EXCEPTION 'SOLE_SUPER_ADMIN_ENFORCED: Only support@countercub.com is authorized to hold Platform Super Admin privileges.';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_sole_immutable_super_admin ON public.profiles;
CREATE TRIGGER trg_enforce_sole_immutable_super_admin
    BEFORE INSERT OR UPDATE OR DELETE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_sole_immutable_super_admin();

COMMIT;
