-- ==============================================================================
-- Rollback: 202612220001_lock_sole_super_admin_email.down.sql
-- ==============================================================================

BEGIN;

DROP TRIGGER IF EXISTS trg_enforce_sole_immutable_super_admin ON public.profiles;
DROP FUNCTION IF EXISTS public.enforce_sole_immutable_super_admin();

COMMIT;
