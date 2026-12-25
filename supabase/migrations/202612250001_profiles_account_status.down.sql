-- ==============================================================================
-- Rollback: 202612250001_profiles_account_status.down.sql
-- ==============================================================================

BEGIN;

DROP INDEX IF EXISTS public.idx_profiles_business_status;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS chk_profiles_status_valid;

ALTER TABLE public.profiles
  DROP COLUMN IF EXISTS suspended_at,
  DROP COLUMN IF EXISTS status;

COMMIT;
