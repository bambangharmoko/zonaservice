-- Migration: Update default WA admin phone in public.ai_settings (safe if table exists)
-- Date: 2026-12-13

DO $$
BEGIN
  IF to_regclass('public.ai_settings') IS NOT NULL THEN
    ALTER TABLE public.ai_settings
      ALTER COLUMN wa_admin_phone SET DEFAULT '6285117081297';

    UPDATE public.ai_settings
    SET wa_admin_phone = '6285117081297',
        updated_at = NOW()
    WHERE wa_admin_phone = '628115404999' OR wa_admin_phone IS NULL;
  END IF;
END $$;
