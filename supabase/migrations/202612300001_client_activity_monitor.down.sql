-- ==============================================================================
-- COUNTERCUB — CLIENT ACTIVITY & CHURN FOLLOW-UP MONITOR (DOWN / ROLLBACK)
-- Migration: 202612300001_client_activity_monitor.down.sql
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.record_tenant_activity_heartbeat(UUID, DATE, INTEGER, INTEGER, JSONB, TEXT, TEXT, BOOLEAN);
DROP TABLE IF EXISTS public.tenant_followups;
DROP TABLE IF EXISTS public.tenant_daily_activity;

COMMIT;
