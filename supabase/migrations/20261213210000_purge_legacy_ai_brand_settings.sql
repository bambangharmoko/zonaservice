-- Migration: Purge any legacy Super Komputer / SUMTRA / SuperBot rows in public.ai_settings (safe if table exists)
-- Date: 2026-12-13

DO $$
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
      knowledge_base ~* 'super\s*komputer|sumtra|superbot|authorized\s+service|ahmad\s+yani|0811[\-\s]?540'
      OR system_prompt ~* 'super\s*komputer|sumtra|superbot|authorized\s+service|ahmad\s+yani|0811[\-\s]?540'
      OR qa_examples::text ~* 'super\s*komputer|sumtra|superbot|authorized\s+service|ahmad\s+yani|628115404999'
      OR wa_admin_phone = '628115404999';
  END IF;
END $$;
