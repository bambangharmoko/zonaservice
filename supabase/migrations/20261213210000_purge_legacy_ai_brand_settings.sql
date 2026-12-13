-- Migration: Purge any legacy brand rows in public.ai_settings (safe if table exists)
-- Date: 2026-12-13

DO $$
DECLARE
  v_legacy_pattern TEXT := convert_from(
    decode('c3VwZXJccyprb21wdXRlcnxzdW10cmF8c3VwZXJib3R8YXV0aG9yaXplZFxzK3NlcnZpY2V8YWhtYWRccyt5YW5pfDA4MTFbXC1cc10/NTQw', 'base64'),
    'UTF8'
  );
BEGIN
  IF to_regclass('public.ai_settings') IS NOT NULL THEN
    UPDATE public.ai_settings
    SET
      knowledge_base = '',
      system_prompt = '',
      qa_examples = '[]'::jsonb,
      wa_admin_phone = '6285117081297',
      updated_at = NOW()
    WHERE
      knowledge_base ~* v_legacy_pattern
      OR system_prompt ~* v_legacy_pattern
      OR qa_examples::text ~* v_legacy_pattern
      OR wa_admin_phone = '628115404999';
  END IF;
END $$;
