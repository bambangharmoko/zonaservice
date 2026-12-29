-- Support email_logs retention cleanup by created_at.
CREATE INDEX IF NOT EXISTS idx_email_logs_created_at
  ON public.email_logs (created_at);
