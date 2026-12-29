-- Customer ticket-progress email notifications: trigger enqueues on every service_orders
-- status change; API worker sends via SMTP/Resend and logs result for retry from order detail.

CREATE TABLE IF NOT EXISTS public.email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES public.service_orders(id) ON DELETE SET NULL,
  ticket_number TEXT NOT NULL DEFAULT '',
  recipient TEXT,
  email_type TEXT NOT NULL DEFAULT 'ticket_status',
  status_key TEXT,
  subject TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  provider TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_logs_order_created
  ON public.email_logs (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_logs_pending
  ON public.email_logs (created_at ASC)
  WHERE status = 'pending';

CREATE OR REPLACE FUNCTION public.enqueue_ticket_status_email()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_recipient TEXT := NULLIF(btrim(COALESCE(NEW.customer_email, '')), '');
  v_subject TEXT := 'Update Progres Servis ' || NEW.ticket_number || ' - Zona Service';
  v_payload JSONB;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
      RETURN NEW;
    END IF;
    IF NEW.deleted_at IS NOT NULL THEN
      RETURN NEW;
    END IF;
  END IF;

  v_payload := jsonb_build_object(
    'ticket_number', NEW.ticket_number,
    'customer_name', NEW.customer_name,
    'customer_email', NEW.customer_email,
    'device_type', NEW.device_type,
    'device_brand', NEW.device_brand,
    'device_model', NEW.device_model,
    'service_type', NEW.service_type,
    'status', NEW.status::text,
    'created_at', NEW.created_at,
    'estimated_cost', NEW.estimated_cost,
    'final_cost', NEW.final_cost,
    'warranty_duration', NEW.warranty_duration,
    'warranty_unit', NEW.warranty_unit,
    'warranty_expiry', NEW.warranty_expiry,
    'approval_token', NEW.approval_token,
    'unit_checks', COALESCE(NEW.unit_checks, '{}'::jsonb)
  );

  INSERT INTO public.email_logs (
    order_id, ticket_number, recipient, email_type, status_key, subject,
    payload, status, last_error
  ) VALUES (
    NEW.id,
    NEW.ticket_number,
    v_recipient,
    'ticket_status',
    NEW.status::text,
    v_subject,
    v_payload,
    CASE WHEN v_recipient IS NULL THEN 'skipped' ELSE 'pending' END,
    CASE WHEN v_recipient IS NULL THEN 'Email pelanggan belum diisi' ELSE NULL END
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enqueue_ticket_status_email ON public.service_orders;
CREATE TRIGGER trg_enqueue_ticket_status_email
  AFTER INSERT OR UPDATE OF status ON public.service_orders
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_ticket_status_email();
