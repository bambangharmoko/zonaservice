-- Migration: Updated RBAC Matrix — Owner Full Status Override (when technician assigned) & Non-Technician Cancel Rights
-- Date: 2026-12-13

-- 1. Update service_orders RBAC trigger function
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
  v_is_owner_override_with_tech BOOLEAN := false;
  v_is_cancel_stock_cleanup BOOLEAN := false;
BEGIN
  -- Allow trusted SECURITY DEFINER RPCs and service_role Edge Functions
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

  -- 1. Strict Technician path (No Change to linear workflow; cannot Close or Cancel)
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

  -- Owner has Full Status Override whenever a technician is already assigned
  v_is_owner_override_with_tech := v_is_owner AND (OLD.assigned_technician IS NOT NULL);
  v_is_cancel_stock_cleanup :=
    (NEW.status = 'Cancelled' OR OLD.status = 'Cancelled')
    AND COALESCE(v_new_checks->'_used_spareparts', '[]'::jsonb) = '[]'::jsonb;

  -- 2. Status Transition Authorization for Non-Technicians (Admin / Finance / Owner)
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_old_latest_quote_status := COALESCE(v_old_checks->'_latest_quotation'->>'status', '');
    v_new_latest_quote_status := COALESCE(v_new_checks->'_latest_quotation'->>'status', '');

    -- Allowed A: Owner Full Status Override when technician is already assigned
    IF v_is_owner_override_with_tech THEN
      NULL;
    -- Allowed B: Admin, Finance, & Owner may Cancel any non-Closed ticket (assigned or unassigned)
    ELSIF NEW.status = 'Cancelled' AND OLD.status <> 'Close' AND (v_is_admin OR v_is_finance OR v_is_owner) THEN
      NULL;
    -- Allowed C: Finance or Owner closing ticket
    ELSIF NEW.status = 'Close' AND (v_is_finance OR v_is_owner) THEN
      NULL;
    -- Allowed D: Finance or Owner voiding invoice (Close -> Siap diAmbil)
    ELSIF OLD.status = 'Close'
          AND NEW.status = 'Siap diAmbil'
          AND (v_is_finance OR v_is_owner)
          AND COALESCE(v_new_checks->>'_invoice_status', '') = 'unbilled' THEN
      NULL;
    -- Allowed E: Finance or Owner processing official quotation approval/rejection
    ELSIF (v_is_finance OR v_is_owner)
          AND v_new_latest_quote_status IN ('approved', 'rejected')
          AND v_new_latest_quote_status IS DISTINCT FROM v_old_latest_quote_status
          AND (
            (OLD.status = 'Menunggu Persetujuan Pelanggan' AND NEW.status = 'Disetujui Pelanggan' AND v_new_latest_quote_status = 'approved')
            OR (NEW.status = 'Cancelled' AND v_new_latest_quote_status = 'rejected')
          ) THEN
      NULL;
    -- Allowed F: Owner reactivating a Cancelled ticket back to Diterima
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

  -- QC checklist keys: blocked for Admin/Finance; Owner may clear keys only during backward override
  IF EXISTS (
    SELECT 1
    FROM (
      SELECT key FROM jsonb_object_keys(v_old_checks) AS key WHERE key LIKE 'qc\_%'
      UNION
      SELECT key FROM jsonb_object_keys(v_new_checks) AS key WHERE key LIKE 'qc\_%'
    ) qk
    WHERE (v_new_checks->qk.key) IS DISTINCT FROM (v_old_checks->qk.key)
  ) THEN
    IF NOT (v_is_owner_override_with_tech AND NOT EXISTS (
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

  -- invoice_items: blocked for Admin/Finance; Owner may reset to NULL during backward override
  IF NEW.invoice_items IS DISTINCT FROM OLD.invoice_items THEN
    IF NOT (v_is_owner_override_with_tech AND NEW.invoice_items IS NULL) THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi yang diizinkan memperbarui rincian teknis servis.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- 2. Update service_updates INSERT RBAC trigger function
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
  v_assigned_tech UUID;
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
    IF NEW.status IN ('Close', 'Cancelled') THEN
      RAISE EXCEPTION 'Akses Ditolak: Role Teknisi tidak diizinkan membatalkan atau menutup tiket servis.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- Owner Full Override: permit audit logs when ticket already has a technician assigned
  IF v_is_owner THEN
    SELECT assigned_technician INTO v_assigned_tech
    FROM public.service_orders
    WHERE id = NEW.order_id;

    IF v_assigned_tech IS NOT NULL THEN
      RETURN NEW;
    END IF;
  END IF;

  -- All non-technicians (Admin, Finance, Owner) may log Cancelled with mandatory reason
  IF (v_is_admin OR v_is_finance OR v_is_owner) AND NEW.status = 'Cancelled' THEN
    IF NULLIF(btrim(v_desc), '') IS NULL THEN
      RAISE EXCEPTION 'Alasan pembatalan wajib diisi.'
        USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;

  -- Permitted non-technical audit logs for Finance / Owner
  IF (v_is_finance OR v_is_owner) AND (
    NEW.status = 'Close'
    OR (NEW.status = 'Disetujui Pelanggan' AND v_desc LIKE '[PENAWARAN DISETUJUI]%')
    OR (NEW.status = 'Siap diAmbil' AND v_desc LIKE 'Nota pembayaran %')
    OR (v_is_owner AND v_desc LIKE '[REVISI GARANSI OWNER]%')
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

  RAISE EXCEPTION 'Akses Ditolak: Anda tidak memiliki wewenang untuk mencatat pembaruan status ini.'
    USING ERRCODE = '42501';
END;
$function$;
