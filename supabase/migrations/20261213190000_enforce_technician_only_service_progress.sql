-- Migration: Strict RBAC Enforcement — Only 'technician' may update technical repair progress & notes
-- Date: 2026-12-13

-- Remove legacy narrow Diterima->Diagnosa-only trigger (superseded by comprehensive RBAC trigger below)
DROP TRIGGER IF EXISTS trg_check_diterima_diagnosa_transition ON public.service_orders;

-- 1. Enforce strict RBAC on service_orders UPDATE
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
BEGIN
  -- Allow trusted SECURITY DEFINER RPCs (e.g., submit_customer_ticket_decision, update_closed_ticket_warranty)
  -- and service_role Edge Functions where current_user is not 'authenticated'/'anon'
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

  -- Strict Technician path
  IF v_is_tech AND NOT v_is_admin AND NOT v_is_owner AND NOT v_is_finance THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'Close' THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Finance atau Owner yang diizinkan menutup (Close) tiket servis.'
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

  -- Non-Technician (Admin / Finance / Owner) strict block on technical status transitions
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_old_latest_quote_status := COALESCE(v_old_checks->'_latest_quotation'->>'status', '');
    v_new_latest_quote_status := COALESCE(v_new_checks->'_latest_quotation'->>'status', '');

    -- Allowed 1: Finance or Owner closing ticket
    IF NEW.status = 'Close' AND (v_is_finance OR v_is_owner) THEN
      NULL;
    -- Allowed 2: Finance or Owner voiding invoice (Close -> Siap diAmbil with _invoice_status = 'unbilled')
    ELSIF OLD.status = 'Close'
          AND NEW.status = 'Siap diAmbil'
          AND (v_is_finance OR v_is_owner)
          AND COALESCE(v_new_checks->>'_invoice_status', '') = 'unbilled' THEN
      NULL;
    -- Allowed 3: Finance or Owner processing official quotation approval/rejection
    ELSIF (v_is_finance OR v_is_owner)
          AND v_new_latest_quote_status IN ('approved', 'rejected')
          AND v_new_latest_quote_status IS DISTINCT FROM v_old_latest_quote_status
          AND (
            (OLD.status = 'Menunggu Persetujuan Pelanggan' AND NEW.status = 'Disetujui Pelanggan' AND v_new_latest_quote_status = 'approved')
            OR (NEW.status = 'Cancelled' AND v_new_latest_quote_status = 'rejected')
          ) THEN
      NULL;
    -- Allowed 4: Owner reactivating a Cancelled ticket to Diterima or cancelling non-Closed ticket
    ELSIF v_is_owner AND (
            (OLD.status = 'Cancelled' AND NEW.status = 'Diterima')
            OR (OLD.status <> 'Close' AND NEW.status = 'Cancelled')
          ) THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui progres pengerjaan tiket servis.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Block technical notes, labor estimates, pure service flags, & timestamps for ALL non-technicians
  FOREACH v_k IN ARRAY v_tech_keys LOOP
    IF (v_new_checks->v_k) IS DISTINCT FROM (v_old_checks->v_k) THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui catatan teknis dan progres pengerjaan.'
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  -- Block QC checklist edits for non-technicians
  IF EXISTS (
    SELECT 1
    FROM (
      SELECT key FROM jsonb_object_keys(v_old_checks) AS key WHERE key LIKE 'qc\_%'
      UNION
      SELECT key FROM jsonb_object_keys(v_new_checks) AS key WHERE key LIKE 'qc\_%'
    ) qk
    WHERE (v_new_checks->qk.key) IS DISTINCT FROM (v_old_checks->qk.key)
  ) THEN
    RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui hasil Quality Control (QC) unit.'
      USING ERRCODE = '42501';
  END IF;

  -- Block sparepart usage & estimated_cost modifications for non-technicians (except Finance quotation partial-cancel/rejection)
  IF (v_new_checks->'_used_spareparts') IS DISTINCT FROM (v_old_checks->'_used_spareparts') AND NOT v_is_finance THEN
    RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui pemakaian sparepart pengerjaan.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.estimated_cost IS DISTINCT FROM OLD.estimated_cost AND NOT v_is_finance THEN
    RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui estimasi biaya pengerjaan.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.invoice_items IS DISTINCT FROM OLD.invoice_items THEN
    RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui rincian teknis servis.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_service_order_progress_rbac ON public.service_orders;
CREATE TRIGGER trg_enforce_service_order_progress_rbac
  BEFORE UPDATE ON public.service_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_service_order_progress_rbac();

-- 2. Enforce strict RBAC on service_updates INSERT
CREATE OR REPLACE FUNCTION public.enforce_service_updates_insert_rbac()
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
  v_desc TEXT := COALESCE(NEW.description, '');
BEGIN
  IF v_db_role NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF v_uid IS NULL OR v_db_role = 'anon' OR NOT public.is_approved(v_uid) THEN
    RAISE EXCEPTION 'Akses Ditolak: Sesi autentikasi tidak valid.'
      USING ERRCODE = '42501';
  END IF;

  v_is_tech := public.has_role(v_uid, 'technician'::public.app_role);
  v_is_admin := public.has_role(v_uid, 'admin'::public.app_role);
  v_is_finance := public.has_role(v_uid, 'finance'::public.app_role);
  v_is_owner := public.has_role(v_uid, 'owner'::public.app_role);

  IF v_is_tech AND NOT v_is_admin AND NOT v_is_owner AND NOT v_is_finance THEN
    IF NEW.status = 'Close' THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Finance atau Owner yang diizinkan menutup (Close) tiket.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- Permitted non-technical audit logs for Finance / Owner
  IF (v_is_finance OR v_is_owner) AND (
    NEW.status = 'Close'
    OR (NEW.status = 'Disetujui Pelanggan' AND v_desc LIKE '[PENAWARAN DISETUJUI]%')
    OR (NEW.status = 'Cancelled' AND v_desc LIKE '[PENAWARAN DITOLAK]%')
    OR (NEW.status = 'Siap diAmbil' AND v_desc LIKE 'Nota pembayaran %')
    OR (v_is_owner AND (v_desc LIKE '[REVISI GARANSI OWNER]%' OR NEW.status = 'Cancelled'))
  ) THEN
    RETURN NEW;
  END IF;

  -- Permitted administrative audit logs for Admin / Owner / Finance
  IF (v_is_admin OR v_is_owner) AND (
    v_desc LIKE '[EDIT DATA]%'
    OR v_desc LIKE '[PENUGASAN TEKNISI]%'
    OR v_desc LIKE '[REASSIGN TEKNISI]%'
    OR (v_is_owner AND v_desc LIKE '[REAKTIVASI oleh Owner]%')
  ) THEN
    RETURN NEW;
  END IF;

  IF (v_is_admin OR v_is_finance OR v_is_owner) AND v_desc LIKE '[SURAT PENAWARAN RESMI]%' THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan mencatat pembaruan progres pengerjaan tiket servis.'
    USING ERRCODE = '42501';
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_service_updates_insert_rbac ON public.service_updates;
CREATE TRIGGER trg_enforce_service_updates_insert_rbac
  BEFORE INSERT ON public.service_updates
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_service_updates_insert_rbac();
