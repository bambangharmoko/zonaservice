-- Generic LISTEN/NOTIFY trigger for realtime invalidation.
CREATE OR REPLACE FUNCTION public.notify_table_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_id text;
  v_user_id text;
BEGIN
  IF (TG_OP = 'DELETE') THEN
    v_id := (to_jsonb(OLD) ->> 'id');
    v_user_id := (to_jsonb(OLD) ->> 'user_id');
  ELSE
    v_id := (to_jsonb(NEW) ->> 'id');
    v_user_id := (to_jsonb(NEW) ->> 'user_id');
  END IF;
  PERFORM pg_notify('zontra_events', json_build_object(
    'table', TG_TABLE_NAME,
    'eventType', TG_OP,
    'id', v_id,
    'user_id', v_user_id
  )::text);
  RETURN COALESCE(NEW, OLD);
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'service_orders','service_updates','service_photos','internal_notes','notifications',
    'public_service_updates','public_ads','saved_customers','profiles','user_roles',
    'finance_quotations','finance_quotation_items','finance_invoices','finance_invoice_items',
    'finance_products','finance_stock_logs','finance_expenses','finance_employees',
    'finance_payroll_entries','finance_settings','finance_delivery_orders'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_notify_%I ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_notify_%I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.notify_table_change()', t, t);
  END LOOP;
END $$;
