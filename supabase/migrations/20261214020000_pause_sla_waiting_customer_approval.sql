-- Migration: Pause SLA / Overdue Timer during 'Menunggu Persetujuan Pelanggan' & Reset SLA Baseline on Exit
-- Date: 2026-12-14

-- Reset updated_at and clear update_delay_reason whenever a ticket transitions OUT of
-- 'Menunggu Persetujuan Pelanggan', ensuring customer wait time never counts as staff delay.
CREATE OR REPLACE FUNCTION public.reset_sla_on_exit_customer_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  IF OLD.status = 'Menunggu Persetujuan Pelanggan'
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.updated_at := NOW();
    NEW.update_delay_reason := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_reset_sla_on_exit_customer_approval ON public.service_orders;
CREATE TRIGGER trg_reset_sla_on_exit_customer_approval
  BEFORE UPDATE ON public.service_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.reset_sla_on_exit_customer_approval();

REVOKE ALL ON FUNCTION public.reset_sla_on_exit_customer_approval() FROM PUBLIC, anon, authenticated;
