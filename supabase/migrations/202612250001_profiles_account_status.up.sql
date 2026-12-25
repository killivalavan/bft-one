-- ==============================================================================
-- Migration: 202612250001_profiles_account_status.up.sql
-- Purpose: Add status and suspended_at columns to public.profiles so Store Admins
--          can suspend/reactivate staff accounts while preserving all historical
--          attendance, salary, payslip, and sales records.
-- ==============================================================================

BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ DEFAULT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_profiles_status_valid'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_status_valid
      CHECK (status IN ('active', 'suspended', 'disabled'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_business_status
  ON public.profiles (business_id, status);

COMMIT;
