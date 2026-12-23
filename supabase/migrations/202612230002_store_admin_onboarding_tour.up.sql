-- ==============================================================================
-- Migration: 202612230002_store_admin_onboarding_tour.up.sql
-- Purpose: Persist first-login Store Admin welcome modal, guided workspace tour,
--          and per-page intro banner state on public.profiles.
-- Note: Existing profiles are backfilled as completed so live stores are NOT
--       interrupted. Newly onboarded Store Admins keep onboarding_completed_at
--       as NULL so the welcome & demo triggers strictly on their first login.
-- ==============================================================================

BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS onboarding_state JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Backfill existing profiles so live stores do not see the first-login tour
UPDATE public.profiles
SET onboarding_completed_at = NOW()
WHERE onboarding_completed_at IS NULL;

COMMIT;
