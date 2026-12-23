-- ==============================================================================
-- Rollback: 202612230002_store_admin_onboarding_tour.down.sql
-- ==============================================================================

BEGIN;

ALTER TABLE public.profiles
  DROP COLUMN IF EXISTS onboarding_state,
  DROP COLUMN IF EXISTS onboarding_completed_at;

COMMIT;
