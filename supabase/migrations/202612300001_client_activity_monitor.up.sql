-- ==============================================================================
-- COUNTERCUB — CLIENT ACTIVITY & CHURN FOLLOW-UP MONITOR (UP)
-- Migration: 202612300001_client_activity_monitor.up.sql
-- Rollback:  202612300001_client_activity_monitor.down.sql
--
-- Additive, zero-trust migration introducing:
--   1. public.tenant_daily_activity (bounded 1 row per business x user x day)
--   2. public.tenant_followups (Super Admin internal follow-up CRM state)
--   3. public.record_tenant_activity_heartbeat(...) atomic SECURITY DEFINER RPC
--   4. Zero-trust RLS policies & least-privilege grants
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. TABLES
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.tenant_daily_activity (
    business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    activity_date DATE NOT NULL,
    user_role TEXT NOT NULL DEFAULT 'staff'
        CHECK (user_role IN ('admin', 'stock_manager', 'staff')),
    active_seconds INTEGER NOT NULL DEFAULT 0
        CHECK (active_seconds >= 0 AND active_seconds <= 86400),
    session_count INTEGER NOT NULL DEFAULT 1
        CHECK (session_count >= 0),
    page_views INTEGER NOT NULL DEFAULT 0
        CHECK (page_views >= 0),
    feature_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
    last_path TEXT NULL,
    device_type TEXT NULL
        CHECK (device_type IS NULL OR device_type IN ('desktop', 'tablet', 'mobile')),
    PRIMARY KEY (business_id, user_id, activity_date)
);

CREATE INDEX IF NOT EXISTS idx_tenant_daily_activity_biz_date
    ON public.tenant_daily_activity(business_id, activity_date DESC);

CREATE INDEX IF NOT EXISTS idx_tenant_daily_activity_last_seen
    ON public.tenant_daily_activity(last_seen_at DESC);

CREATE TABLE IF NOT EXISTS public.tenant_followups (
    business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
    followup_status TEXT NOT NULL DEFAULT 'none'
        CHECK (followup_status IN ('none', 'needs_followup', 'contacted', 'waiting_reply', 'healthy', 'churned')),
    notes TEXT NOT NULL DEFAULT '',
    last_contacted_at TIMESTAMPTZ NULL,
    last_contact_channel TEXT NULL
        CHECK (last_contact_channel IS NULL OR last_contact_channel IN ('call', 'whatsapp', 'email', 'note')),
    next_followup_at TIMESTAMPTZ NULL,
    history JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_tenant_followups_status
    ON public.tenant_followups(followup_status, next_followup_at);

-- ==============================================================================
-- 2. ZERO-TRUST RLS & LEAST-PRIVILEGE GRANTS
-- ==============================================================================

ALTER TABLE public.tenant_daily_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_followups ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.tenant_daily_activity FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.tenant_followups FROM PUBLIC, anon, authenticated;

-- Authenticated tenant users may only inspect their own activity rows (writes go via validated RPC)
GRANT SELECT ON public.tenant_daily_activity TO authenticated;

DROP POLICY IF EXISTS tenant_daily_activity_select_own ON public.tenant_daily_activity;
CREATE POLICY tenant_daily_activity_select_own
    ON public.tenant_daily_activity
    FOR SELECT
    TO authenticated
    USING (
        business_id = public.get_current_business_id()
        AND user_id = auth.uid()
    );

-- public.tenant_followups has ZERO policies/grants for anon or authenticated:
-- strictly accessible by service_role inside MFA-verified Super Admin API routes.

-- ==============================================================================
-- 3. ATOMIC HEARTBEAT RPC (SECURITY DEFINER + PINNED search_path)
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.record_tenant_activity_heartbeat(
    p_business_id UUID,
    p_activity_date DATE,
    p_active_seconds INTEGER,
    p_page_views INTEGER DEFAULT 0,
    p_feature_deltas JSONB DEFAULT '{}'::jsonb,
    p_last_path TEXT DEFAULT NULL,
    p_device_type TEXT DEFAULT NULL,
    p_is_new_session BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID;
    v_caller_biz UUID;
    v_is_super_admin BOOLEAN := FALSE;
    v_is_admin BOOLEAN := FALSE;
    v_is_stock_manager BOOLEAN := FALSE;
    v_user_role TEXT := 'staff';
    v_clamped_seconds INTEGER;
    v_clamped_views INTEGER;
    v_clean_device TEXT;
    v_clean_path TEXT;
    v_now TIMESTAMPTZ := pg_catalog.now();
    v_existing_last_seen TIMESTAMPTZ;
    v_existing_breakdown JSONB;
    v_merged_breakdown JSONB;
    v_session_inc INTEGER := 0;
    v_key TEXT;
    v_val JSONB;
    v_cur_sec INTEGER;
    v_cur_views INTEGER;
    v_add_sec INTEGER;
    v_add_views INTEGER;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'UNAUTHORIZED: Authentication required.'
            USING ERRCODE = '42501';
    END IF;

    SELECT
        COALESCE(p.is_super_admin, FALSE),
        COALESCE(p.is_admin, FALSE),
        COALESCE(p.is_stock_manager, FALSE)
    INTO v_is_super_admin, v_is_admin, v_is_stock_manager
    FROM public.profiles p
    WHERE p.id = v_uid
    LIMIT 1;

    -- Never record Super Admin or impersonation sessions as client engagement
    IF v_is_super_admin THEN
        RETURN pg_catalog.jsonb_build_object('ok', true, 'skipped', true, 'reason', 'super_admin');
    END IF;

    v_caller_biz := public.get_current_business_id();
    IF v_caller_biz IS NULL OR p_business_id IS NULL OR p_business_id IS DISTINCT FROM v_caller_biz THEN
        RAISE EXCEPTION 'TENANT_ISOLATION_VIOLATION: Cannot record activity for foreign business.'
            USING ERRCODE = '42501';
    END IF;

    IF v_is_admin THEN
        v_user_role := 'admin';
    ELSIF v_is_stock_manager THEN
        v_user_role := 'stock_manager';
    ELSE
        v_user_role := 'staff';
    END IF;

    -- Clamp per-heartbeat deltas to prevent clock skew or payload inflation
    v_clamped_seconds := GREATEST(0, LEAST(COALESCE(p_active_seconds, 0), 90));
    v_clamped_views := GREATEST(0, LEAST(COALESCE(p_page_views, 0), 30));
    v_clean_device := CASE
        WHEN p_device_type IN ('desktop', 'tablet', 'mobile') THEN p_device_type
        ELSE NULL
    END;
    v_clean_path := CASE
        WHEN p_last_path IS NOT NULL THEN pg_catalog.left(pg_catalog.btrim(p_last_path), 160)
        ELSE NULL
    END;

    SELECT t.last_seen_at, t.feature_breakdown
    INTO v_existing_last_seen, v_existing_breakdown
    FROM public.tenant_daily_activity t
    WHERE t.business_id = p_business_id
      AND t.user_id = v_uid
      AND t.activity_date = COALESCE(p_activity_date, CURRENT_DATE)
    FOR UPDATE;

    IF NOT FOUND THEN
        -- Build sanitized initial feature breakdown
        v_merged_breakdown := '{}'::jsonb;
        IF p_feature_deltas IS NOT NULL AND pg_catalog.jsonb_typeof(p_feature_deltas) = 'object' THEN
            FOR v_key, v_val IN SELECT key, value FROM pg_catalog.jsonb_each(p_feature_deltas)
            LOOP
                IF pg_catalog.char_length(v_key) <= 40 AND pg_catalog.jsonb_typeof(v_val) = 'object' THEN
                    v_add_sec := GREATEST(0, LEAST(COALESCE((v_val->>'seconds')::INTEGER, 0), 90));
                    v_add_views := GREATEST(0, LEAST(COALESCE((v_val->>'views')::INTEGER, 0), 30));
                    IF v_add_sec > 0 OR v_add_views > 0 THEN
                        v_merged_breakdown := pg_catalog.jsonb_set(
                            v_merged_breakdown,
                            ARRAY[v_key],
                            pg_catalog.jsonb_build_object('seconds', v_add_sec, 'views', v_add_views),
                            TRUE
                        );
                    END IF;
                END IF;
            END LOOP;
        END IF;

        INSERT INTO public.tenant_daily_activity (
            business_id,
            user_id,
            activity_date,
            user_role,
            active_seconds,
            session_count,
            page_views,
            feature_breakdown,
            first_seen_at,
            last_seen_at,
            last_path,
            device_type
        ) VALUES (
            p_business_id,
            v_uid,
            COALESCE(p_activity_date, CURRENT_DATE),
            v_user_role,
            v_clamped_seconds,
            1,
            v_clamped_views,
            v_merged_breakdown,
            v_now,
            v_now,
            v_clean_path,
            v_clean_device
        );
    ELSE
        -- Increment session count if explicitly a new session or idle gap > 30 minutes
        IF COALESCE(p_is_new_session, FALSE) OR v_existing_last_seen < (v_now - INTERVAL '30 minutes') THEN
            v_session_inc := 1;
        END IF;

        v_merged_breakdown := COALESCE(v_existing_breakdown, '{}'::jsonb);
        IF p_feature_deltas IS NOT NULL AND pg_catalog.jsonb_typeof(p_feature_deltas) = 'object' THEN
            FOR v_key, v_val IN SELECT key, value FROM pg_catalog.jsonb_each(p_feature_deltas)
            LOOP
                IF pg_catalog.char_length(v_key) <= 40 AND pg_catalog.jsonb_typeof(v_val) = 'object' THEN
                    v_add_sec := GREATEST(0, LEAST(COALESCE((v_val->>'seconds')::INTEGER, 0), 90));
                    v_add_views := GREATEST(0, LEAST(COALESCE((v_val->>'views')::INTEGER, 0), 30));
                    IF v_add_sec > 0 OR v_add_views > 0 THEN
                        v_cur_sec := COALESCE((v_merged_breakdown->v_key->>'seconds')::INTEGER, 0);
                        v_cur_views := COALESCE((v_merged_breakdown->v_key->>'views')::INTEGER, 0);
                        v_merged_breakdown := pg_catalog.jsonb_set(
                            v_merged_breakdown,
                            ARRAY[v_key],
                            pg_catalog.jsonb_build_object(
                                'seconds', LEAST(86400, v_cur_sec + v_add_sec),
                                'views', v_cur_views + v_add_views
                            ),
                            TRUE
                        );
                    END IF;
                END IF;
            END LOOP;
        END IF;

        UPDATE public.tenant_daily_activity
        SET
            user_role = v_user_role,
            active_seconds = LEAST(86400, active_seconds + v_clamped_seconds),
            session_count = session_count + v_session_inc,
            page_views = page_views + v_clamped_views,
            feature_breakdown = v_merged_breakdown,
            last_seen_at = v_now,
            last_path = COALESCE(v_clean_path, last_path),
            device_type = COALESCE(v_clean_device, device_type)
        WHERE business_id = p_business_id
          AND user_id = v_uid
          AND activity_date = COALESCE(p_activity_date, CURRENT_DATE);
    END IF;

    RETURN pg_catalog.jsonb_build_object('ok', true, 'skipped', false);
END;
$$;

REVOKE ALL ON FUNCTION public.record_tenant_activity_heartbeat(UUID, DATE, INTEGER, INTEGER, JSONB, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_tenant_activity_heartbeat(UUID, DATE, INTEGER, INTEGER, JSONB, TEXT, TEXT, BOOLEAN) TO authenticated;

COMMIT;
