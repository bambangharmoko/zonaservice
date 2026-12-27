-- Migration: Enable Action Cancel for Role Teknisi (except Siap diAmbil & Close) + Owner Cancel Override (except Close)
-- Date: 2026-12-27

-- 1. Update BEFORE UPDATE RBAC trigger on public.service_orders
CREATE OR REPLACE FUNCTION public.enforce_service_order_progress_rbac()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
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
  v_is_cancel_cleanup BOOLEAN := false;
BEGIN
  -- Allow SECURITY DEFINER RPCs and service_role Edge Functions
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

  -- 1. Strict Technician path (can Cancel on Diterima..Selesai; blocked on Siap diAmbil & Close)
  IF v_is_tech AND NOT v_is_admin AND NOT v_is_owner AND NOT v_is_finance THEN
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'Close' THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Finance atau Owner yang diizinkan menutup (Close) tiket servis.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'Cancelled' THEN
      IF OLD.status IN ('Siap diAmbil', 'Siap Diambil', 'siap_diambil', 'Close', 'Closed', 'Diambil', 'Cancelled', 'Cancel', 'Dibatalkan') THEN
        RAISE EXCEPTION 'Akses Ditolak: Role Teknisi tidak diizinkan membatalkan tiket pada status Siap Diambil atau Close.'
          USING ERRCODE = '42501';
      END IF;

      IF OLD.assigned_technician IS NOT NULL AND OLD.assigned_technician <> v_uid THEN
        RAISE EXCEPTION 'Akses Ditolak: Anda bukan teknisi yang ditugaskan pada tiket ini.'
          USING ERRCODE = '42501';
      END IF;

      RETURN NEW;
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

  -- Owner & Non-Technician staff (Admin / Finance / Owner)
  v_is_owner_override := v_is_owner;
  v_is_cancel_cleanup :=
    NEW.status = 'Cancelled'
    AND COALESCE(v_new_checks->'_used_spareparts', '[]'::jsonb) = '[]'::jsonb;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_old_latest_quote_status := COALESCE(v_old_checks->'_latest_quotation'->>'status', '');
    v_new_latest_quote_status := COALESCE(v_new_checks->'_latest_quotation'->>'status', '');

    IF NEW.status = 'Cancelled' THEN
      IF OLD.status IN ('Close', 'Closed', 'Diambil', 'Cancelled', 'Cancel', 'Dibatalkan') THEN
        RAISE EXCEPTION 'Akses Ditolak: Tiket yang sudah berstatus Close atau Cancelled tidak dapat dibatalkan.'
          USING ERRCODE = '42501';
      END IF;

      IF NOT v_is_owner AND OLD.status IN ('Siap diAmbil', 'Siap Diambil', 'siap_diambil') THEN
        RAISE EXCEPTION 'Akses Ditolak: Hanya role Owner yang diizinkan membatalkan tiket pada status Siap Diambil.'
          USING ERRCODE = '42501';
      END IF;
    ELSIF v_is_owner_override THEN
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
    ELSE
      RAISE EXCEPTION 'Akses Ditolak: Anda tidak memiliki wewenang untuk melakukan perubahan status ini.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Block technical notes & timestamps for non-technicians
  FOREACH v_k IN ARRAY v_tech_keys LOOP
    IF (v_new_checks->v_k) IS DISTINCT FROM (v_old_checks->v_k) THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui catatan teknis dan progres pengerjaan.'
        USING ERRCODE = '42501';
    END IF;
  END LOOP;

  -- QC checklist keys: blocked for Admin/Finance; Owner may clear keys during rollback/cancel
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
     AND NOT v_is_cancel_cleanup THEN
    RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui pemakaian sparepart pengerjaan.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.estimated_cost IS DISTINCT FROM OLD.estimated_cost
     AND NOT v_is_finance
     AND NOT v_is_cancel_cleanup THEN
    RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui estimasi biaya pengerjaan.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.invoice_items IS DISTINCT FROM OLD.invoice_items THEN
    IF NOT ((v_is_owner_override OR v_is_cancel_cleanup) AND NEW.invoice_items IS NULL) THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui rincian teknis servis.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_service_order_progress_rbac ON public.service_orders;
CREATE TRIGGER trg_enforce_service_order_progress_rbac
  BEFORE UPDATE ON public.service_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_service_order_progress_rbac();

-- 2. Update BEFORE INSERT RBAC trigger on public.service_updates so Admin/Finance/Owner/Teknisi can log Cancelled
CREATE OR REPLACE FUNCTION public.enforce_service_updates_insert_rbac()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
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

  -- Permitted non-technical audit logs for Admin / Finance / Owner
  IF (v_is_admin OR v_is_finance OR v_is_owner) AND NEW.status = 'Cancelled' THEN
    RETURN NEW;
  END IF;

  IF (v_is_finance OR v_is_owner) AND (
    NEW.status = 'Close'
    OR (NEW.status = 'Disetujui Pelanggan' AND v_desc LIKE '[PENAWARAN DISETUJUI]%')
    OR (NEW.status = 'Siap diAmbil' AND v_desc LIKE 'Nota pembayaran %')
    OR (v_is_owner AND (
      v_desc LIKE '[REVISI GARANSI OWNER]%'
      OR v_desc LIKE '[OVERRIDE oleh Owner]%'
      OR v_desc LIKE '[ROLLBACK oleh Owner]%'
      OR v_desc LIKE '[REAKTIVASI oleh Owner]%'
    ))
  ) THEN
    RETURN NEW;
  END IF;

  IF (v_is_admin OR v_is_owner) AND (
    v_desc LIKE '[EDIT DATA]%'
    OR v_desc LIKE '[PENUGASAN TEKNISI]%'
    OR v_desc LIKE '[REASSIGN TEKNISI]%'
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
