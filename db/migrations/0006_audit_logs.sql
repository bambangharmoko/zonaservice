-- Audit trail for user actions (non-GET always; GET only when spam > 5 requests / 10 seconds).
-- Request bodies/queries are sanitized before insert (passwords, tokens, OTP, secrets, etc. redacted).

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  actor_email TEXT,
  actor_name TEXT,
  actor_roles TEXT[] NOT NULL DEFAULT '{}'::text[],
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  route_pattern TEXT,
  action TEXT NOT NULL,
  status_code INTEGER,
  duration_ms INTEGER,
  ip_address TEXT,
  user_agent TEXT,
  query JSONB NOT NULL DEFAULT '{}'::jsonb,
  params JSONB NOT NULL DEFAULT '{}'::jsonb,
  request_body JSONB,
  spam BOOLEAN NOT NULL DEFAULT FALSE,
  request_count INTEGER,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_occurred_at
  ON public.audit_logs (occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_user_occurred
  ON public.audit_logs (user_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_method_path_occurred
  ON public.audit_logs (method, path, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_spam_occurred
  ON public.audit_logs (occurred_at DESC)
  WHERE spam = TRUE;

CREATE INDEX IF NOT EXISTS idx_audit_logs_status
  ON public.audit_logs (status_code);
