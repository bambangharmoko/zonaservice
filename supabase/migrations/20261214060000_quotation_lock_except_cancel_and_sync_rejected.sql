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

-- 3. Allow Owner full status transition anytime via enforce_service_order_progress_rbac
--    (while trg_enforce_quotation_lock_on_service_orders strictly blocks non-Cancelled changes during active Quotation)
CREATE OR REPLACE FUNCTION public.enforce_service_order_progress_rbac()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_db_role TEXT := current_user;
  v_is_tech BOOLEAN := false;
  v_is_admin BOOLEAN := false;
  v_is_finance BOOLEAN := false;
  v_is_owner BOOLEAN := false;
  v_old_checks JSONB := COALESCE(OLD.unit_checks, '{}'::jsonb);
  v_new_checks JSONB := COALESCE(NEW.unit_checks, '{}'::jsonb);
  v_tech_keys TEXT[] := ARRAY[
    '_technician_action_note',
    '_service_labor_cost',
    '_is_pure_service',
    '_repair_started_at',
    '_ready_at'
  ];
  v_k TEXT;
  v_old_latest_quote_status TEXT;
  v_new_latest_quote_status TEXT;
  v_is_owner_override BOOLEAN := false;
  v_is_cancel_stock_cleanup BOOLEAN := false;
BEGIN
  IF v_db_role NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF v_uid IS NULL OR v_db_role = 'anon' THEN
    RAISE EXCEPTION 'Akses Ditolak: Sesi autentikasi tidak valid.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_approved(v_uid) THEN
    RAISE EXCEPTION 'Akses Ditolak: Akun belum disetujui.'
      USING ERRCODE = '42501';
  END IF;

  v_is_tech := public.has_role(v_uid, 'technician'::public.app_role);
  v_is_admin := public.has_role(v_uid, 'admin'::public.app_role);
  v_is_finance := public.has_role(v_uid, 'finance'::public.app_role);
  v_is_owner := public.has_role(v_uid, 'owner'::public.app_role);

  -- 1. Strict Technician path (linear workflow; cannot Close or Cancel)
  IF v_is_tech AND NOT v_is_admin AND NOT v_is_owner AND NOT v_is_finance THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('Close', 'Cancelled') THEN
      RAISE EXCEPTION 'Akses Ditolak: Role Teknisi tidak diizinkan membatalkan atau menutup tiket servis.'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.assigned_technician IS NOT NULL AND OLD.assigned_technician <> v_uid THEN
      RAISE EXCEPTION 'Akses Ditolak: Anda bukan teknisi yang ditugaskan pada tiket ini.'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.assigned_technician IS NULL AND NEW.assigned_technician IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'Akses Ditolak: Ambil tiket terlebih dahulu sebelum memperbarui progres pengerjaan.'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
  END IF;

  -- Owner can transition status anywhere (blocked during active Quotation by trg_enforce_quotation_lock_on_service_orders)
  v_is_owner_override := v_is_owner;
  v_is_cancel_stock_cleanup :=
    (NEW.status = 'Cancelled' OR OLD.status = 'Cancelled')
    AND COALESCE(v_new_checks->'_used_spareparts', '[]'::jsonb) = '[]'::jsonb;

  -- 2. Status Transition Authorization for Non-Technicians (Admin / Finance / Owner)
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_old_latest_quote_status := COALESCE(v_old_checks->'_latest_quotation'->>'status', '');
    v_new_latest_quote_status := COALESCE(v_new_checks->'_latest_quotation'->>'status', '');

    IF v_is_owner_override THEN
      NULL;
    ELSIF NEW.status = 'Cancelled' AND OLD.status <> 'Close' AND (v_is_admin OR v_is_finance OR v_is_owner) THEN
      NULL;
    ELSIF NEW.status = 'Close' AND (v_is_finance OR v_is_owner) THEN
      NULL;
    ELSIF OLD.status = 'Close'
          AND NEW.status = 'Siap diAmbil'
          AND (v_is_finance OR v_is_owner)
          AND COALESCE(v_new_checks->>'_invoice_status', '') = 'unbilled' THEN
      NULL;
    ELSIF (v_is_finance OR v_is_owner)
          AND v_new_latest_quote_status IN ('approved', 'rejected')
          AND v_new_latest_quote_status IS DISTINCT FROM v_old_latest_quote_status
          AND (
            (OLD.status = 'Menunggu Persetujuan Pelanggan' AND NEW.status = 'Disetujui Pelanggan' AND v_new_latest_quote_status = 'approved')
            OR (NEW.status = 'Cancelled' AND v_new_latest_quote_status = 'rejected')
          ) THEN
      NULL;
    ELSIF v_is_owner AND OLD.status = 'Cancelled' AND NEW.status = 'Diterima' THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Akses Ditolak: Anda tidak memiliki wewenang untuk melakukan perubahan status ini.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- 3. Technical Notes & Labor Estimate Fields Guard
  FOREACH v_k IN ARRAY v_tech_keys LOOP
    IF (v_new_checks->v_k) IS DISTINCT FROM (v_old_checks->v_k) THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui catatan teknis dan progres pengerjaan.'
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  -- QC checklist keys: blocked for Admin/Finance; Owner may clear keys during rollback
  IF EXISTS (
    SELECT 1
    FROM (
      SELECT key FROM jsonb_object_keys(v_old_checks) AS key WHERE key LIKE 'qc\_%'
      UNION
      SELECT key FROM jsonb_object_keys(v_new_checks) AS key WHERE key LIKE 'qc\_%'
    ) qk
    WHERE (v_new_checks->qk.key) IS DISTINCT FROM (v_old_checks->qk.key)
  ) THEN
    IF NOT (v_is_owner_override AND NOT EXISTS (
      SELECT 1 FROM jsonb_object_keys(v_new_checks) AS key
      WHERE key LIKE 'qc\_%' AND (v_new_checks->key) IS DISTINCT FROM (v_old_checks->key)
    )) THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui hasil Quality Control (QC) unit.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Spareparts cleanup allowed during Cancel stock return or Finance quotation partial-cancel
  IF (v_new_checks->'_used_spareparts') IS DISTINCT FROM (v_old_checks->'_used_spareparts')
     AND NOT v_is_finance
     AND NOT v_is_cancel_stock_cleanup THEN
    RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui pemakaian sparepart pengerjaan.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.estimated_cost IS DISTINCT FROM OLD.estimated_cost AND NOT v_is_finance THEN
    RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui estimasi biaya pengerjaan.'
      USING ERRCODE = '42501';
  END IF;

  -- invoice_items: blocked for Admin/Finance; Owner may reset to NULL during rollback
  IF NEW.invoice_items IS DISTINCT FROM OLD.invoice_items THEN
    IF NOT (v_is_owner_override AND NEW.invoice_items IS NULL) THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui rincian teknis servis.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
