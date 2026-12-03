-- Migration: Enforce Absolute Status Lock on service_orders when a Quotation (ZS/OFF-SVC) is Pending
-- Date: 2026-12-03

CREATE OR REPLACE FUNCTION public.enforce_quotation_lock_on_service_orders()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_pending_quote_number TEXT;
  v_old_latest_status TEXT;
  v_new_latest_status TEXT;
BEGIN
  -- Only enforce when status column is changing
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  v_old_latest_status := COALESCE(OLD.unit_checks->'_latest_quotation'->>'status', '');
  v_new_latest_status := COALESCE(NEW.unit_checks->'_latest_quotation'->>'status', '');

  -- Allow transition if Finance quotation approval/rejection explicitly transitions _latest_quotation status
  IF v_new_latest_status IN ('approved', 'rejected', 'invoiced', 'expired')
     AND v_new_latest_status IS DISTINCT FROM v_old_latest_status THEN
    RETURN NEW;
  END IF;

  -- Check authoritative finance_quotations table for active pending quotation linked to this ticket
  SELECT fq.quotation_number
  INTO v_pending_quote_number
  FROM public.finance_quotations fq
  WHERE fq.ticket_id = OLD.id
    AND fq.status IN ('sent', 'draft')
    AND COALESCE(fq.is_invoiced, false) = false
    AND (fq.valid_until IS NULL OR fq.valid_until >= CURRENT_DATE)
  ORDER BY fq.created_at DESC
  LIMIT 1;

  -- Fallback check against cached _latest_quotation inside OLD.unit_checks
  IF v_pending_quote_number IS NULL AND v_old_latest_status IN ('sent', 'draft') THEN
    v_pending_quote_number := COALESCE(
      OLD.unit_checks->'_latest_quotation'->>'quotation_number',
      'ZS/OFF-SVC'
    );
  END IF;

  IF v_pending_quote_number IS NOT NULL THEN
    RAISE EXCEPTION '[QUOTATION_LOCK:%] Status tiket servis ini tidak dapat diubah ke alur mana pun (termasuk pembatalan/cancel) karena sedang dalam tahap Pending Penawaran Resmi (%). Seluruh persetujuan maupun pembatalan tiket hanya dapat diproses melalui Sub-Dashboard Finance.',
      v_pending_quote_number,
      v_pending_quote_number
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_quotation_lock_on_service_orders ON public.service_orders;

CREATE TRIGGER trg_enforce_quotation_lock_on_service_orders
  BEFORE UPDATE OF status ON public.service_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_quotation_lock_on_service_orders();
