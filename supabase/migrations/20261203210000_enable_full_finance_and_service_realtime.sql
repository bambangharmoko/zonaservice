-- Migration: Enable Full WebSockets / Supabase Realtime across all Service & Finance tables
-- Date: 2026-12-03

DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY[
    'service_orders',
    'service_updates',
    'public_service_updates',
    'internal_notes',
    'service_photos',
    'notifications',
    'saved_customers',
    'profiles',
    'user_roles',
    'finance_quotations',
    'finance_quotation_items',
    'finance_invoices',
    'finance_invoice_items',
    'finance_products',
    'finance_stock_logs',
    'finance_expenses',
    'finance_settings'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables
  LOOP
    -- Check table actually exists in public schema before altering
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = v_table
    ) THEN
      -- Ensure full row payload (old + new) is emitted on UPDATE/DELETE
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', v_table);

      -- Add table to supabase_realtime publication idempotently
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END IF;
  END LOOP;
END $$;
