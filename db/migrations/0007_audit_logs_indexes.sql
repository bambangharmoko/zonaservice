-- Align audit list/retention indexes with query patterns (method/status + occurred_at ordering,
-- deterministic id tie-breaker) and add optional trigram search indexes when pg_trgm is available.

DROP INDEX IF EXISTS public.idx_audit_logs_method_path_occurred;
DROP INDEX IF EXISTS public.idx_audit_logs_status;
DROP INDEX IF EXISTS public.idx_audit_logs_occurred_at;
DROP INDEX IF EXISTS public.idx_audit_logs_user_occurred;
DROP INDEX IF EXISTS public.idx_audit_logs_spam_occurred;

CREATE INDEX IF NOT EXISTS idx_audit_logs_occurred_at
  ON public.audit_logs (occurred_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_occurred
  ON public.audit_logs (user_id, occurred_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_method_occurred
  ON public.audit_logs (method, occurred_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_status_occurred
  ON public.audit_logs (status_code, occurred_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_spam_occurred
  ON public.audit_logs (occurred_at DESC, id DESC)
  WHERE spam = TRUE;

DO $$
BEGIN
  BEGIN
    EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_trgm';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_audit_logs_path_trgm ON public.audit_logs USING gin (path gin_trgm_ops)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_audit_logs_action_trgm ON public.audit_logs USING gin (action gin_trgm_ops)';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm audit search indexes skipped: %', SQLERRM;
  END;
END $$;
