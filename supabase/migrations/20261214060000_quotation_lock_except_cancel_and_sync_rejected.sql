-- Migration: Lock All Status Transitions During Active Quotation (Except Cancel) & Auto-Reject Quotations on Ticket Cancel
-- Date: 2026-12-14

-- Ensure columns exist cleanly (idempotent)
ALTER TABLE public.finance_quotations
  ADD COLUMN IF NOT EXISTS is_invoiced BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_converted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS approval_source TEXT,
  ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;

-- 1. BEFORE UPDATE OF status ON service_orders:
--    Block ALL status changes across ALL roles (including Owner) while linked quotation is pending ('draft', 'sent', 'pending'),
--    EXCEPT transitioning to 'Cancelled' or explicit Finance/Token resolution updates.
CREATE OR REPLACE FUNCTION public.enforce_quotation_lock_on_service_orders()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_pending_quote_number TEXT;
  v_has_resolved_quote BOOLEAN := false;
  v_old_latest_status TEXT;
  v_new_latest_status TEXT;
  v_old_quote_id UUID;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  -- Cancelling a ticket is explicitly allowed even while in Quotation
  -- (role permission for 'Cancelled' is enforced separately by enforce_service_order_progress_rbac)
  IF NEW.status = 'Cancelled' THEN
    RETURN NEW;
  END IF;

  v_old_latest_status := COALESCE(OLD.unit_checks->'_latest_quotation'->>'status', '');
  v_new_latest_status := COALESCE(NEW.unit_checks->'_latest_quotation'->>'status', '');

  -- Allow atomic transition when _latest_quotation explicitly resolves
  IF v_new_latest_status IN ('approved', 'rejected', 'invoiced', 'expired')
     AND v_new_latest_status IS DISTINCT FROM v_old_latest_status THEN
    RETURN NEW;
  END IF;

  BEGIN
    v_old_quote_id := NULLIF(OLD.unit_checks->'_latest_quotation'->>'id', '')::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_old_quote_id := NULL;
  END;

  -- Check authoritative finance_quotations table for active pending quotation linked to this ticket
  SELECT fq.quotation_number
  INTO v_pending_quote_number
  FROM public.finance_quotations fq
  WHERE (
    fq.ticket_id = OLD.id
    OR upper(btrim(COALESCE(fq.ticket_number, ''))) = upper(btrim(OLD.ticket_number))
    OR (v_old_quote_id IS NOT NULL AND fq.id = v_old_quote_id)
  )
    AND lower(btrim(COALESCE(fq.status, ''))) IN ('sent', 'draft', 'pending')
    AND COALESCE(fq.is_invoiced, false) = false
    AND COALESCE(fq.is_converted, false) = false
    AND (fq.valid_until IS NULL OR fq.valid_until >= CURRENT_DATE)
  ORDER BY fq.created_at DESC
  LIMIT 1;

  -- Check if any authoritative quotation row is already resolved
  SELECT EXISTS (
    SELECT 1
    FROM public.finance_quotations fq
    WHERE (
      fq.ticket_id = OLD.id
      OR upper(btrim(COALESCE(fq.ticket_number, ''))) = upper(btrim(OLD.ticket_number))
      OR (v_old_quote_id IS NOT NULL AND fq.id = v_old_quote_id)
    )
      AND (
        lower(btrim(COALESCE(fq.status, ''))) IN ('approved', 'rejected', 'invoiced', 'expired')
        OR COALESCE(fq.is_invoiced, false) = true
        OR COALESCE(fq.is_converted, false) = true
      )
  ) INTO v_has_resolved_quote;

  IF v_pending_quote_number IS NULL
     AND NOT v_has_resolved_quote
     AND lower(btrim(v_old_latest_status)) IN ('sent', 'draft', 'pending') THEN
    v_pending_quote_number := COALESCE(
      OLD.unit_checks->'_latest_quotation'->>'quotation_number',
      'ZS/OFF-SVC'
    );
  END IF;

  IF v_pending_quote_number IS NOT NULL THEN
    RAISE EXCEPTION '[QUOTATION_LOCK:%] Status tiket servis ini terkunci untuk semua role karena sedang dalam proses Surat Penawaran (%). Hanya aksi pembatalan (Cancel) atau persetujuan penawaran yang diizinkan.',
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

-- 2. AFTER UPDATE OF status ON service_orders:
--    Whenever a ticket transitions to 'Cancelled', automatically mark all non-final linked quotations as 'rejected'
CREATE OR REPLACE FUNCTION public.sync_rejected_quotations_on_ticket_cancel()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_cached_quote_id UUID := NULL;
BEGIN
  IF NEW.status = 'Cancelled' AND OLD.status IS DISTINCT FROM 'Cancelled' THEN
    BEGIN
      v_cached_quote_id := NULLIF(COALESCE(NEW.unit_checks, OLD.unit_checks)->'_latest_quotation'->>'id', '')::uuid;
    EXCEPTION WHEN OTHERS THEN
      v_cached_quote_id := NULL;
    END;

    UPDATE public.finance_quotations fq
    SET status = 'rejected',
        rejected_at = COALESCE(fq.rejected_at, v_now),
        approval_source = COALESCE(NULLIF(btrim(COALESCE(fq.approval_source, '')), ''), 'ticket_cancel'),
        ticket_id = COALESCE(fq.ticket_id, NEW.id),
        updated_at = v_now,
        notes = CASE
          WHEN COALESCE(fq.notes, '') ILIKE '%Ditolak otomatis karena tiket servis dibatalkan%'
            OR COALESCE(fq.notes, '') ILIKE '%Dibatalkan Pelanggan via Link Token%'
            THEN fq.notes
          WHEN NULLIF(btrim(COALESCE(fq.notes, '')), '') IS NULL
            THEN '[Ditolak otomatis karena tiket servis dibatalkan (Cancel)]'
          ELSE fq.notes || ' | [Ditolak otomatis karena tiket servis dibatalkan (Cancel)]'
        END
    WHERE (
      fq.ticket_id = NEW.id
      OR upper(btrim(COALESCE(fq.ticket_number, ''))) = upper(btrim(NEW.ticket_number))
      OR (v_cached_quote_id IS NOT NULL AND fq.id = v_cached_quote_id)
    )
      AND lower(btrim(COALESCE(fq.status, ''))) NOT IN ('rejected', 'invoiced', 'expired')
      AND COALESCE(fq.is_invoiced, false) = false
      AND COALESCE(fq.is_converted, false) = false;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_sync_rejected_quotations_on_ticket_cancel ON public.service_orders;
CREATE TRIGGER trg_sync_rejected_quotations_on_ticket_cancel
  AFTER UPDATE OF status ON public.service_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_rejected_quotations_on_ticket_cancel();
