-- ZONTRA baseline schema (plain PostgreSQL, no Supabase schemas/RLS)
-- Generated from final Supabase schema, adapted for self-hosted PostgreSQL.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

--
-- PostgreSQL database dump
--


-- Dumped from database version 18.4 (Homebrew)
-- Dumped by pg_dump version 18.4 (Homebrew)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: pg_database_owner
--




--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: pg_database_owner
--



--
-- Name: app_role; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.app_role AS ENUM (
    'owner',
    'admin',
    'technician',
    'finance',
    'pending',
    'customer'
);



--
-- Name: finance_invoice_type; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.finance_invoice_type AS ENUM (
    'jasa',
    'penjualan'
);



--
-- Name: service_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.service_status AS ENUM (
    'Diterima',
    'Diagnosa',
    'Menunggu Persetujuan Pelanggan',
    'Disetujui Pelanggan',
    'Menunggu Sparepart',
    'Perbaikan',
    'Selesai',
    'Siap diAmbil',
    'Close',
    'Cancelled'
);



--
-- Name: cleanup_expired_otps(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.cleanup_expired_otps() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  DELETE FROM public.otp_verifications
  WHERE expires_at < now() - interval '1 hour'
     OR created_at < now() - interval '1 day';
  RETURN NEW;
END;
$$;



--
-- Name: enforce_post_diagnosis_estimation(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.enforce_post_diagnosis_estimation() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_checks JSONB := COALESCE(NEW.unit_checks, '{}'::jsonb);
  v_parts JSONB := CASE
    WHEN jsonb_typeof(COALESCE(v_checks->'_used_spareparts', '[]'::jsonb)) = 'array'
      THEN COALESCE(v_checks->'_used_spareparts', '[]'::jsonb)
    ELSE '[]'::jsonb
  END;
  v_has_valid_items BOOLEAN := false;
BEGIN
  IF OLD.status = 'Diagnosa'
     AND NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status IN ('Menunggu Persetujuan Pelanggan', 'Menunggu Sparepart', 'Perbaikan') THEN

    SELECT COALESCE(COUNT(*) > 0, false)
    INTO v_has_valid_items
    FROM jsonb_array_elements(v_parts) AS elem
    WHERE COALESCE(elem->>'status', 'approved') <> 'cancelled'
      AND length(btrim(COALESCE(elem->>'product_name', ''))) > 0
      AND COALESCE((elem->>'quantity')::numeric, 0) > 0
      AND COALESCE((elem->>'selling_price')::numeric, 0) >= 0;

    IF NOT v_has_valid_items THEN
      RAISE EXCEPTION 'Validasi Gagal: Wajib mengisi minimal 1 item melalui "Pilih dari Stok" atau "+ Input Barang / Jasa Baru" sebelum keluar dari status Diagnosa ke %.', NEW.status
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;



--
-- Name: enforce_quotation_lock_on_service_orders(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.enforce_quotation_lock_on_service_orders() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
$$;



--
-- Name: enforce_service_order_progress_rbac(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.enforce_service_order_progress_rbac() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid UUID := public.current_user_id();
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

  -- Owner has full permission on active (non-Close, non-Cancelled) tickets to manage
  -- spareparts, actions, costs, items, and warranty without technician lock
  IF v_is_owner_override
     AND OLD.status NOT IN ('Close', 'Closed', 'Diambil', 'Cancelled', 'Cancel', 'Dibatalkan') THEN
    RETURN NEW;
  END IF;

  -- Block technical notes & timestamps for Admin / Finance (and Owner on terminal statuses)
  FOREACH v_k IN ARRAY v_tech_keys LOOP
    IF (v_new_checks->v_k) IS DISTINCT FROM (v_old_checks->v_k) THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi atau Owner yang diizinkan memperbarui catatan teknis dan progres pengerjaan.'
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
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi atau Owner yang diizinkan memperbarui hasil Quality Control (QC) unit.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Spareparts cleanup allowed during Cancel stock return or Finance quotation partial-cancel
  IF (v_new_checks->'_used_spareparts') IS DISTINCT FROM (v_old_checks->'_used_spareparts')
     AND NOT v_is_finance
     AND NOT v_is_cancel_cleanup THEN
    RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi atau Owner yang diizinkan memperbarui pemakaian sparepart pengerjaan.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.estimated_cost IS DISTINCT FROM OLD.estimated_cost
     AND NOT v_is_finance
     AND NOT v_is_cancel_cleanup THEN
    RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi atau Owner yang diizinkan memperbarui estimasi biaya pengerjaan.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.invoice_items IS DISTINCT FROM OLD.invoice_items THEN
    IF NOT ((v_is_owner_override OR v_is_cancel_cleanup) AND NEW.invoice_items IS NULL) THEN
      RAISE EXCEPTION 'Akses Ditolak: Hanya role Teknisi atau Owner yang diizinkan memperbarui rincian teknis servis.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;



--
-- Name: enforce_service_updates_insert_rbac(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.enforce_service_updates_insert_rbac() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid UUID := public.current_user_id();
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
$$;



--
-- Name: generate_finance_document_number(text, text, date); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.generate_finance_document_number(p_doc_type text, p_category text, p_ref_date date DEFAULT CURRENT_DATE) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_doc TEXT;
  v_cat TEXT;
  v_date_code TEXT;
  v_prefix TEXT;
  v_max_seq INT := 0;
  v_code TEXT;
BEGIN
  v_doc := upper(btrim(COALESCE(p_doc_type, 'STR')));
  IF v_doc NOT IN ('STR', 'INV', 'SJ', 'OFF') THEN
    IF v_doc IN ('STRUK', 'STRUK_A6') THEN
      v_doc := 'STR';
    ELSIF v_doc IN ('INVOICE', 'INVOICE_A4') THEN
      v_doc := 'INV';
    ELSIF v_doc IN ('SURAT_JALAN', 'DELIVERY_ORDER') THEN
      v_doc := 'SJ';
    ELSIF v_doc IN ('QUOTATION', 'PENAWARAN') THEN
      v_doc := 'OFF';
    ELSE
      v_doc := 'STR';
    END IF;
  END IF;

  v_cat := upper(btrim(COALESCE(p_category, 'BRG')));
  IF v_cat IN ('SVC', 'JASA', 'SERVICE') THEN
    v_cat := 'SVC';
  ELSE
    v_cat := 'BRG';
  END IF;

  v_date_code := to_char(COALESCE(p_ref_date, CURRENT_DATE), 'DDMMYYYY');
  v_prefix := format('ZS/%s-%s/%s/', v_doc, v_cat, v_date_code);

  IF v_doc IN ('STR', 'INV') THEN
    SELECT COALESCE(MAX(NULLIF(regexp_replace(substring(invoice_number from length(v_prefix) + 1), '[^0-9]', '', 'g'), '')::INT), 0)
      INTO v_max_seq
    FROM public.finance_invoices
    WHERE invoice_number LIKE v_prefix || '%';
  ELSIF v_doc = 'SJ' THEN
    SELECT COALESCE(MAX(NULLIF(regexp_replace(substring(delivery_number from length(v_prefix) + 1), '[^0-9]', '', 'g'), '')::INT), 0)
      INTO v_max_seq
    FROM public.finance_delivery_orders
    WHERE delivery_number LIKE v_prefix || '%';
  ELSE
    SELECT COALESCE(MAX(NULLIF(regexp_replace(substring(quotation_number from length(v_prefix) + 1), '[^0-9]', '', 'g'), '')::INT), 0)
      INTO v_max_seq
    FROM public.finance_quotations
    WHERE quotation_number LIKE v_prefix || '%';
  END IF;

  v_code := v_prefix || lpad((COALESCE(v_max_seq, 0) + 1)::TEXT, 4, '0');
  RETURN v_code;
END;
$$;



--
-- Name: generate_next_employee_code(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.generate_next_employee_code() RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v_max_num INT := 0;
  v_candidate TEXT;
BEGIN
  SELECT COALESCE(
    MAX(
      CASE
        WHEN kode_karyawan ~* '^EMP[-_]?[0-9]+$'
          THEN NULLIF(regexp_replace(kode_karyawan, '[^0-9]', '', 'g'), '')::INT
        ELSE 0
      END
    ),
    0
  )
  INTO v_max_num
  FROM public.finance_employees;

  LOOP
    v_max_num := v_max_num + 1;
    v_candidate := 'EMP-' || lpad(v_max_num::TEXT, 3, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.finance_employees WHERE lower(kode_karyawan) = lower(v_candidate)
    );
  END LOOP;

  RETURN v_candidate;
END;
$_$;



--
-- Name: generate_next_sku_for_category(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.generate_next_sku_for_category(p_category text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v_cat TEXT := COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), 'Sparepart');
  v_norm_cat TEXT := lower(v_cat);
  v_base_prefix TEXT := public.get_category_sku_prefix(v_cat);
  v_prefix TEXT := v_base_prefix;
  v_attempt INT := 1;
  v_max BIGINT := 0;
  v_next BIGINT := 1;
  v_candidate TEXT;
BEGIN
  -- Ensure prefix isn't already used by a different category
  WHILE EXISTS (
    SELECT 1
    FROM public.finance_products fp
    WHERE btrim(COALESCE(fp.category, '')) <> ''
      AND lower(btrim(fp.category)) <> v_norm_cat
      AND upper(btrim(COALESCE(fp.sku, ''))) LIKE (v_prefix || '-%')
  ) LOOP
    v_attempt := v_attempt + 1;
    EXIT WHEN v_attempt > 99;
    v_prefix := substr(v_base_prefix, 1, 2) || v_attempt::text;
  END LOOP;

  SELECT COALESCE(
    MAX((regexp_match(upper(btrim(fp.sku)), '^' || v_prefix || '-([0-9]+)$'))[1]::bigint),
    0
  )
  INTO v_max
  FROM public.finance_products fp
  WHERE upper(btrim(COALESCE(fp.sku, ''))) ~ ('^' || v_prefix || '-[0-9]+$');

  v_next := v_max + 1;
  LOOP
    v_candidate := v_prefix || '-' || CASE
      WHEN v_next >= 10000 THEN v_next::text
      ELSE lpad(v_next::text, 4, '0')
    END;
    EXIT WHEN NOT EXISTS (
      SELECT 1
      FROM public.finance_products fp
      WHERE upper(btrim(COALESCE(fp.sku, ''))) = upper(v_candidate)
    );
    v_next := v_next + 1;
  END LOOP;

  RETURN v_candidate;
END;
$_$;



--
-- Name: generate_ticket_approval_token(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.generate_ticket_approval_token() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NEW.status = 'Menunggu Persetujuan Pelanggan' THEN
    IF TG_OP = 'INSERT'
       OR OLD.status IS DISTINCT FROM NEW.status
       OR NEW.approval_token IS NULL
       OR btrim(NEW.approval_token) = '' THEN
      NEW.approval_token := 'tok_srv_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
      NEW.approval_token_created_at := NOW();
      NEW.approval_status := 'pending';
      NEW.approval_decided_at := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;



--
-- Name: generate_ticket_number(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.generate_ticket_number() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $_$
DECLARE
  month_letter CHAR(1);
  year_digits CHAR(2);
  next_num INTEGER;
  current_month INTEGER;
  current_year INTEGER;
  prefix TEXT;
BEGIN
  IF NEW.ticket_number IS NOT NULL AND NEW.ticket_number <> '' THEN
    RETURN NEW;
  END IF;

  current_month := EXTRACT(MONTH FROM now())::INTEGER;
  current_year := EXTRACT(YEAR FROM now())::INTEGER;
  month_letter := CHR(64 + current_month);
  year_digits := LPAD((current_year % 100)::TEXT, 2, '0');
  prefix := month_letter || year_digits;

  SELECT COALESCE(MAX(CAST(SUBSTRING(ticket_number FROM 4) AS INTEGER)), 0) + 1
  INTO next_num
  FROM public.service_orders
  WHERE ticket_number LIKE prefix || '%'
    AND ticket_number ~ ('^' || prefix || '[0-9]{3,}$');

  NEW.ticket_number := prefix || LPAD(next_num::TEXT, 3, '0');
  RETURN NEW;
END;
$_$;



--
-- Name: get_category_sku_prefix(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_category_sku_prefix(p_category text) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    AS $$
DECLARE
  v_clean TEXT := btrim(COALESCE(p_category, ''));
  v_lower TEXT := lower(v_clean);
  v_words TEXT[];
  v_code TEXT := '';
  v_reserved TEXT[] := ARRAY['SRP', 'AKS', 'JSA', 'LCS', 'BHP', 'KSM', 'PRD', 'BRG'];
BEGIN
  IF v_lower = '' THEN
    RETURN 'BRG';
  END IF;

  CASE v_lower
    WHEN 'sparepart' THEN RETURN 'SRP';
    WHEN 'aksesoris' THEN RETURN 'AKS';
    WHEN 'jasa' THEN RETURN 'JSA';
    WHEN 'licensi' THEN RETURN 'LCS';
    WHEN 'lisensi' THEN RETURN 'LCS';
    WHEN 'barang habis pakai' THEN RETURN 'BHP';
    WHEN 'konsumabel' THEN RETURN 'KSM';
    WHEN 'produk' THEN RETURN 'PRD';
    WHEN 'unit' THEN RETURN 'PRD';
    ELSE
      v_words := regexp_split_to_array(
        btrim(regexp_replace(upper(v_clean), '[^A-Z0-9\s]+', ' ', 'g')),
        '\s+'
      );
      v_words := array_remove(v_words, '');

      IF array_length(v_words, 1) IS NULL THEN
        v_code := 'BRG';
      ELSIF array_length(v_words, 1) >= 3 THEN
        v_code := substr(v_words[1], 1, 1) || substr(v_words[2], 1, 1) || substr(v_words[3], 1, 1);
      ELSIF array_length(v_words, 1) = 2 THEN
        IF length(v_words[1]) >= 2 THEN
          v_code := substr(v_words[1], 1, 2) || substr(v_words[2], 1, 1);
        ELSE
          v_code := substr(v_words[1], 1, 1) || substr(v_words[2], 1, 2);
        END IF;
      ELSE
        v_code := substr(v_words[1], 1, 3);
      END IF;

      v_code := substr(rpad(v_code, 3, 'X'), 1, 3);
      IF v_code = ANY(v_reserved) THEN
        v_code := 'K' || substr(v_code, 1, 2);
      END IF;

      RETURN v_code;
  END CASE;
END;
$$;



--
-- Name: get_public_order_by_ticket(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_public_order_by_ticket(_ticket text) RETURNS TABLE(id uuid, ticket_number text, customer_name text, device_type text, device_brand text, device_model text, service_type text, unit_condition text, status public.service_status, notes text, unit_checks jsonb, created_at timestamp with time zone, invoice_items jsonb, final_cost numeric, warranty_duration integer, warranty_unit text, warranty_expiry timestamp with time zone, warranty_notes text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT so.id,
         so.ticket_number,
         so.customer_name,
         so.device_type,
         so.device_brand,
         so.device_model,
         so.service_type,
         so.unit_condition,
         so.status,
         so.notes,
         CASE
           WHEN q.id IS NOT NULL THEN
             jsonb_set(
               (COALESCE(so.unit_checks, '{}'::jsonb) - '_approval_token'),
               '{_latest_quotation}',
               COALESCE(so.unit_checks->'_latest_quotation', '{}'::jsonb) || jsonb_build_object(
                 'id', q.id,
                 'quotation_number', q.quotation_number,
                 'grand_total', q.grand_total,
                 'valid_until', q.valid_until,
                 'status', CASE WHEN COALESCE(q.is_invoiced, false) OR COALESCE(q.is_converted, false) THEN 'invoiced' ELSE q.status END,
                 'approved_at', q.approved_at,
                 'approval_source', q.approval_source
               ),
               true
             )
           ELSE
             (COALESCE(so.unit_checks, '{}'::jsonb) - '_approval_token')
         END AS unit_checks,
         so.created_at,
         so.invoice_items,
         so.final_cost,
         so.warranty_duration,
         so.warranty_unit,
         so.warranty_expiry,
         so.warranty_notes
  FROM public.service_orders so
  LEFT JOIN LATERAL (
    SELECT fq.id, fq.quotation_number, fq.grand_total, fq.valid_until, fq.status, fq.is_invoiced, fq.is_converted, fq.approved_at, fq.approval_source
    FROM public.finance_quotations fq
    WHERE fq.ticket_id = so.id
       OR upper(btrim(COALESCE(fq.ticket_number, ''))) = upper(btrim(so.ticket_number))
    ORDER BY
      CASE WHEN fq.status IN ('sent', 'draft') THEN 0 ELSE 1 END,
      fq.created_at DESC
    LIMIT 1
  ) q ON true
  WHERE so.ticket_number = upper(trim(_ticket))
    AND so.deleted_at IS NULL
  LIMIT 1;
$$;



--
-- Name: get_public_orders_by_phone(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_public_orders_by_phone(_phone text) RETURNS TABLE(id uuid, ticket_number text, customer_name text, device_type text, device_brand text, device_model text, service_type text, status text, created_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  _clean_phone text;
  _local_phone text;
BEGIN
  -- Clean input to digits only
  _clean_phone := regexp_replace(_phone, '\D', '', 'g');
  
  IF _clean_phone IS NULL OR length(_clean_phone) < 5 THEN
    RETURN;
  END IF;

  -- Extract local number (remove leading 0 or 62)
  _local_phone := _clean_phone;
  IF _clean_phone LIKE '0%' THEN
    _local_phone := substring(_clean_phone from 2);
  ELSIF _clean_phone LIKE '62%' THEN
    _local_phone := substring(_clean_phone from 3);
  END IF;

  RETURN QUERY
  SELECT so.id, so.ticket_number, so.customer_name, so.device_type, so.device_brand,
         so.device_model, so.service_type, so.status::text, so.created_at
  FROM public.service_orders so
  WHERE 
    CASE 
      WHEN regexp_replace(so.customer_phone, '\D', '', 'g') LIKE '0%' THEN substring(regexp_replace(so.customer_phone, '\D', '', 'g') from 2)
      WHEN regexp_replace(so.customer_phone, '\D', '', 'g') LIKE '62%' THEN substring(regexp_replace(so.customer_phone, '\D', '', 'g') from 3)
      ELSE regexp_replace(so.customer_phone, '\D', '', 'g')
    END = _local_phone;
END;
$$;



--
-- Name: get_public_photos_by_ticket(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_public_photos_by_ticket(_ticket text) RETURNS TABLE(photo_url text, label text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT sp.photo_url, sp.label
  FROM public.service_photos sp
  JOIN public.service_orders so ON so.id = sp.order_id
  WHERE so.ticket_number = upper(trim(_ticket));
$$;



--
-- Name: get_public_updates_by_ticket(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_public_updates_by_ticket(_ticket text) RETURNS TABLE(status text, description text, created_at timestamp with time zone, cancel_type text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT su.status, su.description, su.created_at, su.cancel_type
  FROM public.service_updates su
  JOIN public.service_orders so ON so.id = su.order_id
  WHERE so.ticket_number = upper(trim(_ticket))
  ORDER BY su.created_at ASC;
$$;



--
-- Name: get_staff_identities(uuid[]); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_staff_identities(_user_ids uuid[]) RETURNS TABLE(user_id uuid, full_name text, username text, role public.app_role)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NOT public.is_staff(public.current_user_id()) OR NOT public.is_approved(public.current_user_id()) THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  RETURN QUERY
  SELECT p.id, p.full_name, p.username, ur.role
  FROM public.profiles p
  JOIN public.user_roles ur ON ur.user_id = p.id
  WHERE p.id = ANY(COALESCE(_user_ids, ARRAY[]::uuid[]));
END;
$$;



--
--




--
-- Name: has_role(uuid, public.app_role); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = _user_id
      AND ur.role = _role
      AND p.is_approved = TRUE
  )
$$;



--
-- Name: FUNCTION has_role(_user_id uuid, _role public.app_role); Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON FUNCTION public.has_role(_user_id uuid, _role public.app_role) IS 'Central role check for RLS; returns true only when the user has the requested role and the profile is approved.';


--
-- Name: hash_otp(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.hash_otp(_code text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  SELECT md5('super-computer-otp:' || _code)
$$;



--
-- Name: increment_public_ad_metric(uuid, text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.increment_public_ad_metric(_ad_id uuid, _metric text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF _metric = 'view' THEN
    UPDATE public.public_ads
    SET view_count = COALESCE(view_count, 0) + 1
    WHERE id = _ad_id
      AND is_active = true;
  ELSIF _metric = 'click' THEN
    UPDATE public.public_ads
    SET click_count = COALESCE(click_count, 0) + 1
    WHERE id = _ad_id
      AND is_active = true;
  END IF;
END;
$$;



--
-- Name: is_approved(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_approved(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = _user_id AND is_approved = TRUE
  )
$$;



--
-- Name: is_finance_or_owner(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_finance_or_owner(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = _user_id
      AND ur.role IN ('owner'::public.app_role, 'finance'::public.app_role)
      AND p.is_approved = true
  )
$$;



--
-- Name: is_staff(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_staff(_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = _user_id
      AND ur.role IN (
        'owner'::public.app_role,
        'admin'::public.app_role,
        'technician'::public.app_role,
        'finance'::public.app_role
      )
      AND p.is_approved = true
  )
$$;



--
-- Name: FUNCTION is_staff(_user_id uuid); Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON FUNCTION public.is_staff(_user_id uuid) IS 'Central staff check for RLS; returns true only for owner/admin/technician roles with approved profiles.';


--
-- Name: lookup_login_email(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.lookup_login_email(_identifier text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT email
  FROM public.profiles
  WHERE _identifier IS NOT NULL
    AND length(trim(_identifier)) > 0
    AND (
      lower(email) = lower(trim(_identifier))
      OR lower(username) = lower(trim(_identifier))
    )
  LIMIT 1;
$$;



--
-- Name: map_role_to_payroll_position(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.map_role_to_payroll_position(p_role text) RETURNS text
    LANGUAGE plpgsql IMMUTABLE
    AS $$
BEGIN
  CASE lower(COALESCE(trim(p_role), ''))
    WHEN 'owner' THEN RETURN 'Owner';
    WHEN 'finance' THEN RETURN 'Finance';
    WHEN 'admin' THEN RETURN 'Admin';
    WHEN 'technician' THEN RETURN 'Teknisi';
    ELSE RETURN 'Staf';
  END CASE;
END;
$$;



--
-- Name: owner_promote_user_role(uuid, public.app_role, boolean); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.owner_promote_user_role(_target_user_id uuid, _new_role public.app_role, _approve boolean DEFAULT true) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid UUID := public.current_user_id();
  v_owner_count INTEGER;
  v_target_was_owner BOOLEAN := false;
BEGIN
  IF v_uid IS NULL
     OR NOT public.has_role(v_uid, 'owner'::public.app_role)
     OR NOT public.is_approved(v_uid) THEN
    RAISE EXCEPTION 'Akses ditolak: Hanya Owner terverifikasi yang dapat mengubah role pengguna.'
      USING ERRCODE = '42501';
  END IF;

  IF _target_user_id IS NULL THEN
    RAISE EXCEPTION 'Target user ID tidak valid.' USING ERRCODE = '22023';
  END IF;

  IF _new_role NOT IN (
    'owner'::public.app_role,
    'admin'::public.app_role,
    'technician'::public.app_role,
    'finance'::public.app_role,
    'pending'::public.app_role
  ) THEN
    RAISE EXCEPTION 'Role tujuan tidak valid untuk akun internal.' USING ERRCODE = '22023';
  END IF;

  IF _target_user_id = v_uid AND (_approve = false OR _new_role <> 'owner'::public.app_role) THEN
    RAISE EXCEPTION 'Owner tidak dapat mencabut hak akses akun sendiri.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _target_user_id AND role = 'owner'::public.app_role
  ) INTO v_target_was_owner;

  IF v_target_was_owner AND (_new_role <> 'owner'::public.app_role OR _approve = false) THEN
    SELECT COUNT(*) INTO v_owner_count
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.role = 'owner'::public.app_role AND p.is_approved = true;

    IF v_owner_count <= 1 THEN
      RAISE EXCEPTION 'Tidak dapat menurunkan atau mencabut Owner terakhir di sistem.' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.profiles
  SET
    is_approved = _approve,
    requested_role = _new_role,
    updated_at = NOW()
  WHERE id = _target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil pengguna tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.user_roles WHERE user_id = _target_user_id;

  IF _approve THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (_target_user_id, _new_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  ELSE
    INSERT INTO public.user_roles (user_id, role)
    VALUES (_target_user_id, 'pending'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', _target_user_id,
    'role', _new_role,
    'is_approved', _approve
  );
END;
$$;



--
--




--
--




--
--




--
-- Name: reset_sla_on_exit_customer_approval(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.reset_sla_on_exit_customer_approval() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF OLD.status = 'Menunggu Persetujuan Pelanggan'
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.updated_at := NOW();
    NEW.update_delay_reason := NULL;
  END IF;

  RETURN NEW;
END;
$$;





--
-- Name: saved_customers; Type: TABLE; Schema: public; Owner: postgres
--


-- App auth tables (replace Supabase auth.users)
CREATE TABLE public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  username TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  email_confirmed_at TIMESTAMPTZ,
  raw_user_meta_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_users_email_lower ON public.users (lower(email));
CREATE UNIQUE INDEX idx_users_username_lower ON public.users (lower(username)) WHERE username IS NOT NULL;

CREATE TABLE public.refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_refresh_tokens_user ON public.refresh_tokens (user_id);

CREATE OR REPLACE FUNCTION public.current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE TABLE public.saved_customers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_name text NOT NULL,
    customer_phone text NOT NULL,
    customer_email text,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    nama_perusahaan text,
    customer_address text
);

ALTER TABLE ONLY public.saved_customers REPLICA IDENTITY FULL;



--
-- Name: search_customers(text, integer); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.search_customers(p_query text, p_limit integer DEFAULT 15) RETURNS SETOF public.saved_customers
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_q TEXT := btrim(COALESCE(p_query, ''));
  v_digits TEXT := regexp_replace(v_q, '[^0-9]', '', 'g');
  v_norm_digits TEXT;
BEGIN
  IF length(v_q) < 2 THEN
    RETURN;
  END IF;

  IF v_digits LIKE '62%' AND length(v_digits) > 2 THEN
    v_norm_digits := '0' || substring(v_digits from 3);
  ELSE
    v_norm_digits := v_digits;
  END IF;

  RETURN QUERY
  SELECT sc.*
  FROM public.saved_customers sc
  WHERE sc.customer_name ILIKE '%' || v_q || '%'
     OR COALESCE(sc.nama_perusahaan, '') ILIKE '%' || v_q || '%'
     OR sc.customer_phone ILIKE '%' || v_q || '%'
     OR (
       length(v_norm_digits) >= 3 AND (
         regexp_replace(sc.customer_phone, '[^0-9]', '', 'g') LIKE '%' || v_digits || '%'
         OR regexp_replace(sc.customer_phone, '[^0-9]', '', 'g') LIKE '%' || v_norm_digits || '%'
       )
     )
  ORDER BY sc.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 15), 50));
END;
$$;



--
-- Name: set_public_ads_updated_at(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.set_public_ads_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;



--
-- Name: submit_customer_ticket_decision(text, text, text, text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.submit_customer_ticket_decision(_ticket text, _token text, _decision text, _reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_order public.service_orders%ROWTYPE;
  v_decision text := lower(trim(COALESCE(_decision, '')));
  v_checks jsonb;
  v_next_checks jsonb;
  v_parts jsonb;
  v_part jsonb;
  v_prod_stock int;
  v_prod_id uuid;
  v_qty int;
  v_quote RECORD;
  v_cached_quote_id uuid := NULL;
  v_cached_quote_number text := NULL;
  v_resolved_quote_id uuid := NULL;
  v_resolved_quote_number text := NULL;
  v_resolved_quote_status text := NULL;
  v_actor_id uuid;
  v_clean_reason text := NULLIF(trim(COALESCE(_reason, '')), '');
  v_update_desc text;
  v_now TIMESTAMPTZ := NOW();
  v_ts_label TEXT := to_char(NOW() AT TIME ZONE 'Asia/Makassar', 'DD/MM/YYYY HH24:MI');
BEGIN
  IF v_decision NOT IN ('approved', 'cancelled') THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Pilihan keputusan tidak valid.'
    );
  END IF;

  IF _ticket IS NULL OR btrim(_ticket) = '' OR _token IS NULL OR btrim(_token) = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Nomor tiket dan token verifikasi wajib disertakan.'
    );
  END IF;

  SELECT *
  INTO v_order
  FROM public.service_orders
  WHERE ticket_number = upper(trim(_ticket))
    AND deleted_at IS NULL
  FOR UPDATE;

  IF v_order.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Tiket servis tidak ditemukan.');
  END IF;

  IF v_order.approval_token IS NULL OR v_order.approval_token <> btrim(_token) THEN
    RETURN jsonb_build_object('success', false, 'message', 'Token verifikasi tidak valid atau tidak cocok.');
  END IF;

  IF v_order.status <> 'Menunggu Persetujuan Pelanggan' OR COALESCE(v_order.approval_status, 'pending') <> 'pending' THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', format('Konfirmasi untuk tiket ini sudah diproses sebelumnya (%s).', v_order.status)
    );
  END IF;

  v_checks := COALESCE(v_order.unit_checks, '{}'::jsonb);
  v_next_checks := v_checks;
  v_actor_id := COALESCE(v_order.assigned_technician, v_order.created_by);

  BEGIN
    v_cached_quote_id := NULLIF(v_checks->'_latest_quotation'->>'id', '')::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_cached_quote_id := NULL;
  END;
  v_cached_quote_number := NULLIF(v_checks->'_latest_quotation'->>'quotation_number', '');

  -- Find primary linked quotation (prefer active sent/draft, matched by ticket_id, ticket_number, or _latest_quotation)
  SELECT fq.id, fq.quotation_number, fq.grand_total, fq.valid_until, fq.status
  INTO v_quote
  FROM public.finance_quotations fq
  WHERE fq.ticket_id = v_order.id
     OR upper(btrim(COALESCE(fq.ticket_number, ''))) = upper(btrim(v_order.ticket_number))
     OR (v_cached_quote_id IS NOT NULL AND fq.id = v_cached_quote_id)
     OR (v_cached_quote_number IS NOT NULL AND fq.quotation_number = v_cached_quote_number)
  ORDER BY
    CASE WHEN fq.status IN ('sent', 'draft') THEN 0 ELSE 1 END,
    fq.created_at DESC
  LIMIT 1;

  IF v_decision = 'approved' THEN
    -- Update ALL pending linked quotations atomically to 'approved'
    UPDATE public.finance_quotations fq
    SET status = 'approved',
        approved_at = COALESCE(fq.approved_at, v_now),
        approval_source = 'customer_token',
        ticket_id = COALESCE(fq.ticket_id, v_order.id),
        updated_at = v_now,
        notes = CASE
          WHEN COALESCE(fq.notes, '') ILIKE '%Disetujui Pelanggan via Link Token%' THEN fq.notes
          WHEN NULLIF(btrim(COALESCE(fq.notes, '')), '') IS NULL
            THEN format('[Disetujui Pelanggan via Link Token %s]', v_ts_label)
          ELSE fq.notes || format(' | [Disetujui Pelanggan via Link Token %s]', v_ts_label)
        END
    WHERE (
      fq.ticket_id = v_order.id
      OR upper(btrim(COALESCE(fq.ticket_number, ''))) = upper(btrim(v_order.ticket_number))
      OR (v_cached_quote_id IS NOT NULL AND fq.id = v_cached_quote_id)
      OR (v_cached_quote_number IS NOT NULL AND fq.quotation_number = v_cached_quote_number)
    )
      AND fq.status IN ('sent', 'draft');

    IF v_quote.id IS NOT NULL THEN
      v_resolved_quote_id := v_quote.id;
      v_resolved_quote_number := v_quote.quotation_number;
      v_resolved_quote_status := 'approved';

      v_next_checks := jsonb_set(
        v_next_checks,
        '{_latest_quotation}',
        COALESCE(v_next_checks->'_latest_quotation', '{}'::jsonb) || jsonb_build_object(
          'id', v_quote.id,
          'quotation_number', v_quote.quotation_number,
          'grand_total', v_quote.grand_total,
          'valid_until', v_quote.valid_until,
          'status', 'approved',
          'approved_at', v_now,
          'approval_source', 'customer_token'
        ),
        true
      );
      v_next_checks := v_next_checks || jsonb_build_object(
        '_acc_popup_quotation_number', v_quote.quotation_number,
        '_acc_popup_quotation_id', v_quote.id
      );
    ELSIF jsonb_typeof(v_next_checks->'_latest_quotation') = 'object' THEN
      v_resolved_quote_id := v_cached_quote_id;
      v_resolved_quote_number := v_cached_quote_number;
      v_resolved_quote_status := 'approved';
      v_next_checks := jsonb_set(
        v_next_checks,
        '{_latest_quotation}',
        (v_next_checks->'_latest_quotation') || jsonb_build_object(
          'status', 'approved',
          'approved_at', v_now,
          'approval_source', 'customer_token'
        ),
        true
      );
    END IF;

    v_next_checks := v_next_checks || jsonb_build_object(
      '_is_quotation_locked', false,
      '_show_acc_popup', true,
      '_approval_status', 'approved',
      '_approval_decided_at', v_now
    );

    UPDATE public.service_orders
    SET status = 'Disetujui Pelanggan',
        approval_status = 'approved',
        approval_decided_at = v_now,
        is_locked = false,
        show_acc_popup = true,
        update_delay_reason = NULL,
        updated_at = v_now,
        unit_checks = v_next_checks
    WHERE id = v_order.id;

    v_update_desc := CASE
      WHEN v_resolved_quote_number IS NOT NULL THEN
        format('[PERSETUJUAN MANDIRI PELANGGAN] Pelanggan menyetujui estimasi & Surat Penawaran %s melalui tautan verifikasi resmi WhatsApp. Status tiket otomatis berubah menjadi Disetujui Pelanggan dan kunci penawaran dibuka untuk teknisi.', v_resolved_quote_number)
      ELSE
        '[PERSETUJUAN MANDIRI PELANGGAN] Pelanggan menyetujui estimasi perbaikan melalui tautan verifikasi resmi WhatsApp. Status tiket otomatis berubah menjadi Disetujui Pelanggan dan siap dikerjakan oleh teknisi.'
    END;

    IF v_actor_id IS NOT NULL THEN
      INSERT INTO public.service_updates (order_id, status, description, updated_by)
      VALUES (v_order.id, 'Disetujui Pelanggan', v_update_desc, v_actor_id);
    END IF;

    RETURN jsonb_build_object(
      'success', true,
      'new_status', 'Disetujui Pelanggan',
      'approval_status', 'approved',
      'quotation_id', v_resolved_quote_id,
      'quotation_number', v_resolved_quote_number,
      'quotation_status', v_resolved_quote_status,
      'message', 'Persetujuan Diterima — Siap Dikaitkan ke Pengerjaan Teknisi. Terima kasih, tim teknisi kami akan segera melanjutkan perbaikan unit Anda.'
    );
  ELSE
    -- Cancel / Reject decision: update ALL pending linked quotations atomically to 'rejected'
    UPDATE public.finance_quotations fq
    SET status = 'rejected',
        rejected_at = COALESCE(fq.rejected_at, v_now),
        approval_source = 'customer_token',
        ticket_id = COALESCE(fq.ticket_id, v_order.id),
        updated_at = v_now,
        notes = CASE
          WHEN COALESCE(fq.notes, '') ILIKE '%Dibatalkan Pelanggan via Link Token%' THEN fq.notes
          WHEN NULLIF(btrim(COALESCE(fq.notes, '')), '') IS NULL
            THEN format('[Dibatalkan Pelanggan via Link Token %s%s]', v_ts_label, CASE WHEN v_clean_reason IS NOT NULL THEN ': ' || v_clean_reason ELSE '' END)
          ELSE fq.notes || format(' | [Dibatalkan Pelanggan via Link Token %s%s]', v_ts_label, CASE WHEN v_clean_reason IS NOT NULL THEN ': ' || v_clean_reason ELSE '' END)
        END
    WHERE (
      fq.ticket_id = v_order.id
      OR upper(btrim(COALESCE(fq.ticket_number, ''))) = upper(btrim(v_order.ticket_number))
      OR (v_cached_quote_id IS NOT NULL AND fq.id = v_cached_quote_id)
      OR (v_cached_quote_number IS NOT NULL AND fq.quotation_number = v_cached_quote_number)
    )
      AND fq.status IN ('sent', 'draft');

    IF v_quote.id IS NOT NULL THEN
      v_resolved_quote_id := v_quote.id;
      v_resolved_quote_number := v_quote.quotation_number;
      v_resolved_quote_status := 'rejected';

      v_next_checks := jsonb_set(
        v_next_checks,
        '{_latest_quotation}',
        COALESCE(v_next_checks->'_latest_quotation', '{}'::jsonb) || jsonb_build_object(
          'id', v_quote.id,
          'quotation_number', v_quote.quotation_number,
          'grand_total', v_quote.grand_total,
          'valid_until', v_quote.valid_until,
          'status', 'rejected',
          'rejected_at', v_now,
          'approval_source', 'customer_token'
        ),
        true
      );
    ELSIF jsonb_typeof(v_next_checks->'_latest_quotation') = 'object' THEN
      v_resolved_quote_id := v_cached_quote_id;
      v_resolved_quote_number := v_cached_quote_number;
      v_resolved_quote_status := 'rejected';
      v_next_checks := jsonb_set(
        v_next_checks,
        '{_latest_quotation}',
        (v_next_checks->'_latest_quotation') || jsonb_build_object(
          'status', 'rejected',
          'rejected_at', v_now,
          'approval_source', 'customer_token'
        ),
        true
      );
    END IF;

    -- Restore any active reserved spareparts on the ticket back to inventory
    v_parts := COALESCE(v_checks->'_used_spareparts', '[]'::jsonb);
    IF jsonb_typeof(v_parts) = 'array' THEN
      FOR v_part IN SELECT * FROM jsonb_array_elements(v_parts)
      LOOP
        BEGIN
          IF COALESCE(v_part->>'status', 'approved') = 'cancelled' THEN
            CONTINUE;
          END IF;

          v_prod_id := NULLIF(v_part->>'product_id', '')::uuid;
          v_qty := CASE
            WHEN v_part ? 'stock_deducted_qty' THEN GREATEST(COALESCE((v_part->>'stock_deducted_qty')::int, 0), 0)
            WHEN (v_part->>'stock_deducted') = 'false' OR (v_part->>'is_service') = 'true' THEN 0
            ELSE GREATEST(COALESCE((v_part->>'quantity')::int, 0), 0)
          END;

          IF v_prod_id IS NOT NULL AND v_qty > 0 THEN
            UPDATE public.finance_products
            SET stock = stock + v_qty,
                updated_at = v_now
            WHERE id = v_prod_id
            RETURNING stock INTO v_prod_stock;

            IF v_prod_stock IS NOT NULL THEN
              INSERT INTO public.finance_stock_logs (product_id, type, quantity, current_stock, notes, created_by)
              VALUES (
                v_prod_id,
                'in',
                v_qty,
                v_prod_stock,
                format('Pengembalian stok pembatalan mandiri pelanggan pada tiket #%s (%s %s)', v_order.ticket_number, v_qty, COALESCE(v_part->>'product_name', 'Sparepart')),
                v_actor_id
              );
            END IF;
          END IF;
        EXCEPTION WHEN OTHERS THEN
          NULL;
        END;
      END LOOP;
    END IF;

    v_next_checks := v_next_checks || jsonb_build_object(
      '_used_spareparts', '[]'::jsonb,
      '_is_quotation_locked', false,
      '_show_acc_popup', false,
      '_approval_status', 'cancelled',
      '_approval_decided_at', v_now
    );

    UPDATE public.service_orders
    SET status = 'Cancelled',
        approval_status = 'cancelled',
        approval_decided_at = v_now,
        is_locked = false,
        show_acc_popup = false,
        update_delay_reason = NULL,
        updated_at = v_now,
        unit_checks = v_next_checks
    WHERE id = v_order.id;

    v_update_desc := CASE
      WHEN v_resolved_quote_number IS NOT NULL THEN
        format('[PEMBATALAN MANDIRI PELANGGAN] Pelanggan membatalkan servis dan Surat Penawaran %s melalui tautan verifikasi resmi WhatsApp.', v_resolved_quote_number)
      ELSE
        '[PEMBATALAN MANDIRI PELANGGAN] Pelanggan memilih membatalkan servis melalui tautan verifikasi resmi WhatsApp.'
    END;
    IF v_clean_reason IS NOT NULL THEN
      v_update_desc := v_update_desc || ' Alasan: ' || v_clean_reason;
    END IF;

    IF v_actor_id IS NOT NULL THEN
      INSERT INTO public.service_updates (order_id, status, cancel_type, description, updated_by)
      VALUES (v_order.id, 'Cancelled', 'Cancel by Customer', v_update_desc, v_actor_id);
    END IF;

    RETURN jsonb_build_object(
      'success', true,
      'new_status', 'Cancelled',
      'approval_status', 'cancelled',
      'quotation_id', v_resolved_quote_id,
      'quotation_number', v_resolved_quote_number,
      'quotation_status', v_resolved_quote_status,
      'message', 'Konfirmasi pembatalan servis telah dicatat. Silakan hubungi admin kami untuk pengambilan unit kembali.'
    );
  END IF;
END;
$$;



--
-- Name: finance_employees; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_employees (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kode_karyawan text NOT NULL,
    nama text NOT NULL,
    posisi text DEFAULT 'Staf'::text NOT NULL,
    gaji_pokok numeric(15,2) DEFAULT 0 NOT NULL,
    tarif_lembur_per_jam numeric(15,2) DEFAULT 0 NOT NULL,
    potongan_izin_per_hari numeric(15,2) DEFAULT 0 NOT NULL,
    potongan_mangkir_per_hari numeric(15,2) DEFAULT 0 NOT NULL,
    metode_pembayaran text DEFAULT 'Transfer Bank'::text NOT NULL,
    info_rekening text,
    is_active boolean DEFAULT true NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    user_id uuid,
    email text,
    ikut_penggajian boolean DEFAULT true NOT NULL,
    salary_configured boolean DEFAULT false NOT NULL
);

ALTER TABLE ONLY public.finance_employees REPLICA IDENTITY FULL;



--
-- Name: sync_and_list_finance_employees(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sync_and_list_finance_employees() RETURNS SETOF public.finance_employees
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  r RECORD;
BEGIN
  IF NOT public.is_finance_or_owner(public.current_user_id()) THEN
    RAISE EXCEPTION 'Akses ditolak: Hanya role Owner atau Finance yang terverifikasi.'
      USING ERRCODE = '42501';
  END IF;

  FOR r IN
    SELECT p.id
    FROM public.profiles p
    LEFT JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE COALESCE(p.is_approved, false) = true
      AND lower(COALESCE(ur.role::TEXT, p.requested_role::TEXT, 'pending'))
          IN ('owner', 'admin', 'finance', 'technician')
    ORDER BY p.created_at ASC
  LOOP
    PERFORM public.sync_staff_account_to_payroll(r.id);
  END LOOP;

  RETURN QUERY
    SELECT *
    FROM public.finance_employees
    ORDER BY kode_karyawan ASC;
END;
$$;



--
-- Name: sync_public_service_updates(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sync_public_service_updates() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
BEGIN
    INSERT INTO public.public_service_updates (order_id, status, updated_at)
    VALUES (NEW.id, NEW.status, NOW())
    ON CONFLICT (order_id)
    DO UPDATE SET 
        status = EXCLUDED.status,
        updated_at = NOW();
    RETURN NEW;
END;
$$;



--
-- Name: sync_rejected_quotations_on_ticket_cancel(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sync_rejected_quotations_on_ticket_cancel() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
$$;



--
-- Name: sync_staff_account_to_payroll(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sync_staff_account_to_payroll(p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_full_name TEXT;
  v_email TEXT;
  v_is_approved BOOLEAN;
  v_role TEXT;
  v_posisi TEXT;
  v_new_code TEXT;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  SELECT
    p.full_name,
    p.email,
    COALESCE(p.is_approved, false),
    COALESCE(ur.role::TEXT, p.requested_role::TEXT, 'pending')
  INTO v_full_name, v_email, v_is_approved, v_role
  FROM public.profiles p
  LEFT JOIN public.user_roles ur ON ur.user_id = p.id
  WHERE p.id = p_user_id
  LIMIT 1;

  -- Account was deleted or does not exist anymore -> deactivate linked employee without deleting payroll history
  IF NOT FOUND THEN
    UPDATE public.finance_employees
    SET is_active = false,
        updated_at = now()
    WHERE user_id = p_user_id;
    RETURN;
  END IF;

  IF v_is_approved = true AND lower(v_role) IN ('owner', 'admin', 'finance', 'technician') THEN
    v_posisi := public.map_role_to_payroll_position(v_role);

    IF EXISTS (SELECT 1 FROM public.finance_employees WHERE user_id = p_user_id) THEN
      UPDATE public.finance_employees
      SET nama = COALESCE(NULLIF(trim(v_full_name), ''), email, 'Staf ZONTRA'),
          email = v_email,
          posisi = v_posisi,
          is_active = true,
          updated_at = now()
      WHERE user_id = p_user_id;
    ELSE
      v_new_code := public.generate_next_employee_code();
      INSERT INTO public.finance_employees (
        user_id,
        kode_karyawan,
        nama,
        email,
        posisi,
        gaji_pokok,
        tarif_lembur_per_jam,
        potongan_izin_per_hari,
        potongan_mangkir_per_hari,
        metode_pembayaran,
        ikut_penggajian,
        salary_configured,
        is_active
      )
      VALUES (
        p_user_id,
        v_new_code,
        COALESCE(NULLIF(trim(v_full_name), ''), v_email, 'Staf ZONTRA'),
        v_email,
        v_posisi,
        0,
        0,
        0,
        0,
        'Transfer Bank',
        true,
        false,
        true
      )
      ON CONFLICT (user_id) DO UPDATE
      SET nama = EXCLUDED.nama,
          email = EXCLUDED.email,
          posisi = EXCLUDED.posisi,
          is_active = true,
          updated_at = now();
    END IF;
  ELSE
    -- Unapproved or pending account: deactivate if previously linked
    UPDATE public.finance_employees
    SET is_active = false,
        updated_at = now()
    WHERE user_id = p_user_id;
  END IF;
END;
$$;



--
-- Name: trg_assign_sequential_sku_finance_products(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.trg_assign_sequential_sku_finance_products() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.category := COALESCE(
    NULLIF(btrim(COALESCE(NEW.category, '')), ''),
    CASE WHEN COALESCE(NEW.is_service, false) THEN 'Jasa' ELSE 'Sparepart' END
  );

  IF lower(NEW.category) = 'jasa' THEN
    NEW.is_service := true;
  END IF;

  -- Serialize concurrent inserts per category so MAX+1 never collides
  PERFORM pg_advisory_xact_lock(hashtext('finance_products_sku_' || lower(NEW.category)));

  IF NEW.sku IS NULL OR btrim(NEW.sku) = '' THEN
    NEW.sku := public.generate_next_sku_for_category(NEW.category);
  ELSE
    NEW.sku := btrim(NEW.sku);
  END IF;

  RETURN NEW;
END;
$$;



--
-- Name: trg_sync_profile_to_payroll(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.trg_sync_profile_to_payroll() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.finance_employees
    SET is_active = false,
        updated_at = now()
    WHERE user_id = OLD.id;
    RETURN OLD;
  END IF;

  PERFORM public.sync_staff_account_to_payroll(NEW.id);
  RETURN NEW;
END;
$$;



--
-- Name: trg_sync_role_to_payroll(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.trg_sync_role_to_payroll() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  PERFORM public.sync_staff_account_to_payroll(COALESCE(NEW.user_id, OLD.user_id));
  RETURN COALESCE(NEW, OLD);
END;
$$;



--
--




--
-- Name: update_closed_ticket_warranty(uuid, integer, text, text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.update_closed_ticket_warranty(_order_id uuid, _warranty_days integer, _reason text DEFAULT NULL::text, _warranty_notes text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid UUID := public.current_user_id();
  v_order public.service_orders%ROWTYPE;
  v_checks JSONB;
  v_next_checks JSONB;
  v_close_update_at TIMESTAMPTZ;
  v_closed_at TIMESTAMPTZ;
  v_new_start TIMESTAMPTZ;
  v_new_expiry TIMESTAMPTZ;
  v_resolved_notes TEXT;
  v_clean_reason TEXT := NULLIF(btrim(COALESCE(_reason, '')), '');
  v_prev_days INTEGER;
  v_now TIMESTAMPTZ := NOW();
  v_desc TEXT;
  v_invoice_uuid UUID;
BEGIN
  -- Strict RBAC: ONLY active approved Owner is allowed
  IF v_uid IS NULL
     OR NOT public.has_role(v_uid, 'owner'::public.app_role)
     OR NOT public.is_approved(v_uid) THEN
    RAISE EXCEPTION 'Akses ditolak: Hanya pengguna dengan role Owner yang diizinkan mengedit masa garansi tiket Close.';
  END IF;

  IF _warranty_days IS NULL OR _warranty_days < 0 THEN
    RAISE EXCEPTION 'Durasi masa garansi harus bernilai 0 hari atau lebih.';
  END IF;

  SELECT *
  INTO v_order
  FROM public.service_orders
  WHERE id = _order_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Tiket servis tidak ditemukan.';
  END IF;

  IF v_order.status <> 'Close' THEN
    RAISE EXCEPTION 'Fitur ini hanya berlaku untuk tiket servis yang sudah berstatus Close.';
  END IF;

  v_checks := COALESCE(v_order.unit_checks, '{}'::jsonb);
  v_prev_days := COALESCE(
    v_order.warranty_duration,
    NULLIF(v_checks->>'_warranty_duration', '')::INTEGER,
    0
  );

  -- Resolve the ticket Close timestamp deterministically
  SELECT su.created_at
  INTO v_close_update_at
  FROM public.service_updates su
  WHERE su.order_id = _order_id
    AND su.status = 'Close'
  ORDER BY su.created_at DESC
  LIMIT 1;

  BEGIN
    v_closed_at := NULLIF(btrim(COALESCE(v_checks->>'_warranty_start_date', '')), '')::TIMESTAMPTZ;
  EXCEPTION WHEN OTHERS THEN
    v_closed_at := NULL;
  END;

  IF v_closed_at IS NULL THEN
    BEGIN
      v_closed_at := NULLIF(btrim(COALESCE(v_checks->>'_invoiced_at', '')), '')::TIMESTAMPTZ;
    EXCEPTION WHEN OTHERS THEN
      v_closed_at := NULL;
    END;
  END IF;

  v_closed_at := COALESCE(v_closed_at, v_close_update_at, v_order.updated_at, v_now);

  IF _warranty_days > 0 THEN
    v_new_start := v_closed_at;
    v_new_expiry := v_closed_at + (_warranty_days || ' days')::INTERVAL;
  ELSE
    v_new_start := NULL;
    v_new_expiry := NULL;
  END IF;

  IF _warranty_notes IS NOT NULL THEN
    v_resolved_notes := NULLIF(btrim(_warranty_notes), '');
  ELSE
    v_resolved_notes := CASE WHEN _warranty_days = 0 THEN NULL ELSE v_order.warranty_notes END;
  END IF;

  v_next_checks := v_checks || jsonb_build_object(
    '_warranty_duration', _warranty_days,
    '_warranty_unit', 'hari',
    '_warranty_start_date', v_new_start,
    '_warranty_expiry', v_new_expiry,
    '_warranty_notes', v_resolved_notes,
    '_warranty_updated_by', v_uid,
    '_warranty_updated_at', v_now,
    '_warranty_revision_reason', v_clean_reason
  );

  -- 1. Permanently update service_orders
  UPDATE public.service_orders
  SET warranty_duration = _warranty_days,
      warranty_unit = 'hari',
      warranty_expiry = v_new_expiry,
      warranty_notes = v_resolved_notes,
      warranty_updated_by = v_uid,
      warranty_updated_at = v_now,
      unit_checks = v_next_checks
  WHERE id = _order_id;

  -- 2. Synchronize related Struk / Invoice (if any active non-void invoice exists for this ticket)
  BEGIN
    v_invoice_uuid := NULLIF(btrim(COALESCE(v_checks->>'_invoice_id', '')), '')::UUID;
  EXCEPTION WHEN OTHERS THEN
    v_invoice_uuid := NULL;
  END;

  UPDATE public.finance_invoices
  SET warranty_duration = _warranty_days,
      warranty_start_date = v_new_start,
      warranty_end_date = v_new_expiry,
      warranty_notes = v_resolved_notes,
      updated_at = v_now
  WHERE (ticket_id = _order_id OR (v_invoice_uuid IS NOT NULL AND id = v_invoice_uuid))
    AND status <> 'void';

  -- 3. Record audit trail in service_updates (also triggers public_service_updates Realtime for Track.tsx)
  v_desc := format(
    '[REVISI GARANSI OWNER] Masa garansi diperbarui dari %s hari menjadi %s%s.%s',
    v_prev_days,
    CASE WHEN _warranty_days > 0 THEN format('%s hari', _warranty_days) ELSE 'Tanpa Garansi (0 hari)' END,
    CASE WHEN v_new_expiry IS NOT NULL THEN format(' (Berlaku s/d %s)', to_char(v_new_expiry AT TIME ZONE 'Asia/Makassar', 'DD Mon YYYY')) ELSE '' END,
    CASE WHEN v_clean_reason IS NOT NULL THEN format(' Alasan: %s', v_clean_reason) ELSE '' END
  );

  INSERT INTO public.service_updates (order_id, status, description, updated_by)
  VALUES (_order_id, 'Close', v_desc, v_uid);

  RETURN jsonb_build_object(
    'id', _order_id,
    'ticket_number', v_order.ticket_number,
    'warranty_duration', _warranty_days,
    'warranty_unit', 'hari',
    'warranty_start_date', v_new_start,
    'warranty_expiry', v_new_expiry,
    'warranty_notes', v_resolved_notes,
    'warranty_updated_by', v_uid,
    'warranty_updated_at', v_now,
    'closed_at', v_closed_at,
    'revision_reason', v_clean_reason,
    'unit_checks', v_next_checks
  );
END;
$$;



--
-- Name: update_updated_at_column(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.update_updated_at_column() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;



--
-- Name: upsert_saved_customer(text, text, text, text, text, uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.upsert_saved_customer(p_customer_name text, p_customer_phone text, p_nama_perusahaan text DEFAULT NULL::text, p_customer_address text DEFAULT NULL::text, p_customer_email text DEFAULT NULL::text, p_created_by uuid DEFAULT NULL::uuid) RETURNS public.saved_customers
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_name TEXT := btrim(COALESCE(p_customer_name, ''));
  v_phone TEXT := btrim(COALESCE(p_customer_phone, ''));
  v_company TEXT := NULLIF(btrim(COALESCE(p_nama_perusahaan, '')), '');
  v_address TEXT := NULLIF(btrim(COALESCE(p_customer_address, '')), '');
  v_email TEXT := NULLIF(btrim(COALESCE(p_customer_email, '')), '');
  v_digits TEXT := regexp_replace(v_phone, '[^0-9]', '', 'g');
  v_norm_digits TEXT;
  v_existing public.saved_customers%ROWTYPE;
  v_actor UUID := COALESCE(p_created_by, public.current_user_id());
BEGIN
  -- Walk-in exclusion: require phone and non-anonymous identity
  IF v_phone = '' OR length(v_digits) < 4 THEN
    RETURN NULL;
  END IF;

  IF lower(v_name) IN ('', 'umum', 'pelanggan umum', 'pelanggan tunai', 'walk-in', 'cash') AND v_company IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_digits LIKE '62%' AND length(v_digits) > 2 THEN
    v_norm_digits := '0' || substring(v_digits from 3);
  ELSE
    v_norm_digits := v_digits;
  END IF;

  SELECT * INTO v_existing
  FROM public.saved_customers sc
  WHERE regexp_replace(sc.customer_phone, '[^0-9]', '', 'g') = v_digits
     OR (
       CASE
         WHEN regexp_replace(sc.customer_phone, '[^0-9]', '', 'g') LIKE '62%'
         THEN '0' || substring(regexp_replace(sc.customer_phone, '[^0-9]', '', 'g') from 3)
         ELSE regexp_replace(sc.customer_phone, '[^0-9]', '', 'g')
       END
     ) = v_norm_digits
  ORDER BY sc.created_at ASC
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.saved_customers
    SET
      customer_address = COALESCE(NULLIF(btrim(COALESCE(customer_address, '')), ''), v_address),
      nama_perusahaan = COALESCE(NULLIF(btrim(COALESCE(nama_perusahaan, '')), ''), v_company),
      customer_email = COALESCE(NULLIF(btrim(COALESCE(customer_email, '')), ''), v_email)
    WHERE id = v_existing.id
    RETURNING * INTO v_existing;
    RETURN v_existing;
  END IF;

  INSERT INTO public.saved_customers (
    customer_name,
    customer_phone,
    nama_perusahaan,
    customer_address,
    customer_email,
    created_by
  )
  VALUES (
    CASE WHEN v_name = '' THEN COALESCE(v_company, 'Pelanggan') ELSE v_name END,
    v_phone,
    v_company,
    v_address,
    v_email,
    v_actor
  )
  RETURNING * INTO v_existing;

  RETURN v_existing;
END;
$$;



--
-- Name: verify_customer_approval_token(text, text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.verify_customer_approval_token(_ticket text, _token text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_order public.service_orders%ROWTYPE;
  v_checks jsonb;
  v_parts jsonb;
  v_parts_total numeric := 0;
  v_has_active_parts boolean := false;
  v_labor_cost numeric := 0;
  v_quote_id uuid := NULL;
  v_quote_total numeric := NULL;
  v_quote_number text := NULL;
  v_quote_status text := NULL;
  v_part jsonb;
  v_cached_quote_id uuid := NULL;
  v_cached_quote_number text := NULL;
BEGIN
  IF _ticket IS NULL OR btrim(_ticket) = '' OR _token IS NULL OR btrim(_token) = '' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'missing_token',
      'message', 'Token verifikasi tidak ditemukan pada tautan.'
    );
  END IF;

  SELECT *
  INTO v_order
  FROM public.service_orders
  WHERE ticket_number = upper(trim(_ticket))
    AND deleted_at IS NULL
  LIMIT 1;

  IF v_order.id IS NULL THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'not_found',
      'message', 'Tiket servis tidak ditemukan.'
    );
  END IF;

  v_checks := COALESCE(v_order.unit_checks, '{}'::jsonb);

  BEGIN
    v_cached_quote_id := NULLIF(v_checks->'_latest_quotation'->>'id', '')::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_cached_quote_id := NULL;
  END;
  v_cached_quote_number := NULLIF(v_checks->'_latest_quotation'->>'quotation_number', '');

  SELECT
    fq.id,
    fq.grand_total,
    fq.quotation_number,
    CASE WHEN COALESCE(fq.is_invoiced, false) OR COALESCE(fq.is_converted, false) THEN 'invoiced' ELSE fq.status END
  INTO v_quote_id, v_quote_total, v_quote_number, v_quote_status
  FROM public.finance_quotations fq
  WHERE fq.ticket_id = v_order.id
     OR upper(btrim(COALESCE(fq.ticket_number, ''))) = upper(btrim(v_order.ticket_number))
     OR (v_cached_quote_id IS NOT NULL AND fq.id = v_cached_quote_id)
     OR (v_cached_quote_number IS NOT NULL AND fq.quotation_number = v_cached_quote_number)
  ORDER BY
    CASE WHEN fq.status IN ('sent', 'draft') THEN 0 ELSE 1 END,
    fq.created_at DESC
  LIMIT 1;

  IF v_quote_number IS NULL AND v_cached_quote_number IS NOT NULL THEN
    v_quote_id := v_cached_quote_id;
    v_quote_number := v_cached_quote_number;
    v_quote_status := NULLIF(v_checks->'_latest_quotation'->>'status', '');
    v_quote_total := NULLIF(v_checks->'_latest_quotation'->>'grand_total', '')::numeric;
  END IF;

  IF v_order.approval_token IS NULL OR v_order.approval_token <> btrim(_token) THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'invalid_token',
      'ticket_status', v_order.status,
      'approval_status', COALESCE(v_order.approval_status, 'pending'),
      'quotation_id', v_quote_id,
      'quotation_number', v_quote_number,
      'quotation_status', v_quote_status,
      'message', 'Token verifikasi tidak valid atau sudah kedaluwarsa.'
    );
  END IF;

  IF v_order.status <> 'Menunggu Persetujuan Pelanggan' OR COALESCE(v_order.approval_status, 'pending') <> 'pending' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'already_decided',
      'ticket_status', v_order.status,
      'approval_status', COALESCE(v_order.approval_status, 'pending'),
      'quotation_id', v_quote_id,
      'quotation_number', v_quote_number,
      'quotation_status', v_quote_status,
      'message', format('Konfirmasi sudah diproses sebelumnya (Status tiket saat ini: %s).', v_order.status)
    );
  END IF;

  v_parts := COALESCE(v_checks->'_used_spareparts', '[]'::jsonb);

  IF jsonb_typeof(v_parts) = 'array' THEN
    FOR v_part IN SELECT * FROM jsonb_array_elements(v_parts)
    LOOP
      IF COALESCE(v_part->>'status', 'approved') <> 'cancelled' THEN
        v_has_active_parts := true;
        v_parts_total := v_parts_total + COALESCE((v_part->>'selling_price')::numeric, 0) * GREATEST(COALESCE((v_part->>'quantity')::numeric, 1), 1);
      END IF;
    END LOOP;
  END IF;

  -- Only fall back to v_order.estimated_cost if ticket has zero active items in _used_spareparts
  IF v_has_active_parts THEN
    v_labor_cost := COALESCE(NULLIF(v_checks->>'_service_labor_cost', '')::numeric, 0);
  ELSE
    v_labor_cost := COALESCE(
      NULLIF(v_checks->>'_service_labor_cost', '')::numeric,
      v_order.estimated_cost,
      0
    );
  END IF;

  RETURN jsonb_build_object(
    'valid', true,
    'reason_code', 'ok',
    'ticket_number', v_order.ticket_number,
    'ticket_status', v_order.status,
    'approval_status', COALESCE(v_order.approval_status, 'pending'),
    'customer_name', v_order.customer_name,
    'action_note', COALESCE(NULLIF(v_checks->>'_technician_action_note', ''), NULLIF(v_order.notes, ''), ''),
    'spareparts', v_parts,
    'labor_cost', v_labor_cost,
    'total_estimate', COALESCE(v_quote_total, v_parts_total + v_labor_cost),
    'quotation_id', v_quote_id,
    'quotation_number', v_quote_number,
    'quotation_status', v_quote_status
  );
END;
$$;



--
-- Name: ai_settings; Type: TABLE; Schema: public; Owner: postgres
--




--
-- Name: customer_push_tokens; Type: TABLE; Schema: public; Owner: postgres
--




--
-- Name: finance_delivery_orders; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_delivery_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    delivery_number text NOT NULL,
    source_type text DEFAULT 'invoice'::text NOT NULL,
    invoice_id uuid,
    invoice_number text,
    quotation_id uuid,
    quotation_number text,
    source_number text NOT NULL,
    delivery_date timestamp with time zone DEFAULT now() NOT NULL,
    recipient_name text NOT NULL,
    recipient_company text,
    delivery_address text,
    contact_person text,
    contact_phone text,
    courier_name text,
    notes text,
    items jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_by uuid,
    author_name text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    delivery_category text DEFAULT 'penjualan'::text
);

ALTER TABLE ONLY public.finance_delivery_orders REPLICA IDENTITY FULL;



--
-- Name: finance_expenses; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_expenses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    date date DEFAULT CURRENT_DATE NOT NULL,
    title text NOT NULL,
    category text DEFAULT 'Operasional'::text NOT NULL,
    amount numeric(15,2) DEFAULT 0 NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    source_type text DEFAULT 'manual'::text NOT NULL,
    source_ref_key text
);

ALTER TABLE ONLY public.finance_expenses REPLICA IDENTITY FULL;



--
-- Name: finance_invoice_items; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_invoice_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    invoice_id uuid NOT NULL,
    product_id uuid,
    product_name text NOT NULL,
    purchase_price numeric(15,2) DEFAULT 0 NOT NULL,
    selling_price numeric(15,2) DEFAULT 0 NOT NULL,
    quantity integer DEFAULT 1 NOT NULL,
    subtotal numeric(15,2) DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sku text,
    unit text,
    serial_number text
);

ALTER TABLE ONLY public.finance_invoice_items REPLICA IDENTITY FULL;



--
-- Name: finance_invoices; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    invoice_number text NOT NULL,
    date timestamp with time zone DEFAULT now() NOT NULL,
    customer_name text DEFAULT 'Umum'::text NOT NULL,
    customer_phone text,
    subtotal numeric(15,2) DEFAULT 0 NOT NULL,
    discount_type text DEFAULT 'fixed'::text NOT NULL,
    discount_value numeric(15,2) DEFAULT 0 NOT NULL,
    total_discount numeric(15,2) DEFAULT 0 NOT NULL,
    total_hpp numeric(15,2) DEFAULT 0 NOT NULL,
    grand_total numeric(15,2) DEFAULT 0 NOT NULL,
    payment_method text DEFAULT 'Tunai'::text NOT NULL,
    amount_paid numeric(15,2) DEFAULT 0 NOT NULL,
    change_amount numeric(15,2) DEFAULT 0 NOT NULL,
    status text DEFAULT 'paid'::text NOT NULL,
    void_reason text,
    void_at timestamp with time zone,
    void_by uuid,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    quotation_id uuid,
    quotation_number text,
    ticket_id uuid,
    ticket_number text,
    device_info text,
    customer_company text,
    warranty_duration integer,
    warranty_start_date timestamp with time zone,
    warranty_end_date timestamp with time zone,
    warranty_notes text,
    is_tax_active boolean DEFAULT false NOT NULL,
    tax_type text,
    tax_rate numeric(6,2) DEFAULT 0,
    tax_amount numeric(15,2) DEFAULT 0,
    tax_operation text DEFAULT 'add'::text,
    author_name text,
    invoice_type public.finance_invoice_type DEFAULT 'penjualan'::public.finance_invoice_type NOT NULL,
    customer_address text,
    document_format text DEFAULT 'struk_a6'::text NOT NULL,
    document_category text DEFAULT 'struk'::text NOT NULL,
    customer_id uuid,
    source_type text DEFAULT 'pos'::text NOT NULL,
    source_ref_key text,
    CONSTRAINT finance_invoices_document_category_check CHECK ((document_category = ANY (ARRAY['struk'::text, 'invoice'::text])))
);

ALTER TABLE ONLY public.finance_invoices REPLICA IDENTITY FULL;



--
-- Name: finance_payroll_entries; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_payroll_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    employee_id uuid NOT NULL,
    kode_karyawan text NOT NULL,
    nama_karyawan text NOT NULL,
    posisi text DEFAULT 'Staf'::text NOT NULL,
    periode_bulan text NOT NULL,
    gaji_pokok numeric(15,2) DEFAULT 0 NOT NULL,
    jam_lembur numeric(10,2) DEFAULT 0 NOT NULL,
    tarif_lembur_per_jam numeric(15,2) DEFAULT 0 NOT NULL,
    total_lembur numeric(15,2) DEFAULT 0 NOT NULL,
    tunjangan_bonus numeric(15,2) DEFAULT 0 NOT NULL,
    hari_izin numeric(10,2) DEFAULT 0 NOT NULL,
    tarif_potongan_izin numeric(15,2) DEFAULT 0 NOT NULL,
    total_potongan_izin numeric(15,2) DEFAULT 0 NOT NULL,
    hari_mangkir numeric(10,2) DEFAULT 0 NOT NULL,
    tarif_potongan_mangkir numeric(15,2) DEFAULT 0 NOT NULL,
    total_potongan_mangkir numeric(15,2) DEFAULT 0 NOT NULL,
    potongan_lainnya numeric(15,2) DEFAULT 0 NOT NULL,
    total_penerimaan numeric(15,2) DEFAULT 0 NOT NULL,
    total_potongan numeric(15,2) DEFAULT 0 NOT NULL,
    total_gaji_bersih numeric(15,2) DEFAULT 0 NOT NULL,
    metode_pembayaran text DEFAULT 'Transfer Bank'::text NOT NULL,
    info_rekening text,
    status text DEFAULT 'Draft'::text NOT NULL,
    tanggal_bayar date,
    import_scenario text DEFAULT 'manual'::text,
    catatan text,
    has_discrepancy boolean DEFAULT false NOT NULL,
    discrepancy_note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    expense_id uuid,
    CONSTRAINT finance_payroll_entries_periode_bulan_check CHECK ((periode_bulan ~ '^\d{4}-(0[1-9]|1[0-2])$'::text)),
    CONSTRAINT finance_payroll_entries_status_check CHECK ((status = ANY (ARRAY['Draft'::text, 'Final'::text, 'Dibayar'::text])))
);

ALTER TABLE ONLY public.finance_payroll_entries REPLICA IDENTITY FULL;



--
-- Name: finance_products; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_products (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sku text,
    name text NOT NULL,
    category text DEFAULT 'Umum'::text NOT NULL,
    purchase_price numeric(15,2) DEFAULT 0 NOT NULL,
    selling_price numeric(15,2) DEFAULT 0 NOT NULL,
    stock integer DEFAULT 0 NOT NULL,
    min_stock integer DEFAULT 5 NOT NULL,
    unit text DEFAULT 'pcs'::text NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    is_service boolean DEFAULT false NOT NULL
);

ALTER TABLE ONLY public.finance_products REPLICA IDENTITY FULL;



--
-- Name: finance_quotation_items; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_quotation_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    quotation_id uuid NOT NULL,
    description text NOT NULL,
    quantity integer DEFAULT 1 NOT NULL,
    unit_price numeric(15,2) DEFAULT 0 NOT NULL,
    subtotal numeric(15,2) DEFAULT 0 NOT NULL,
    is_sparepart boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    product_id uuid,
    unit text DEFAULT 'Pcs'::text NOT NULL,
    item_discount numeric(15,2) DEFAULT 0 NOT NULL,
    status text DEFAULT 'approved'::text NOT NULL,
    stock_deducted boolean DEFAULT false NOT NULL,
    CONSTRAINT finance_quotation_items_status_check CHECK ((status = ANY (ARRAY['approved'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY public.finance_quotation_items REPLICA IDENTITY FULL;



--
-- Name: finance_quotations; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_quotations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    quotation_number text NOT NULL,
    ticket_id uuid,
    ticket_number text,
    date date DEFAULT CURRENT_DATE NOT NULL,
    valid_until date NOT NULL,
    customer_name text NOT NULL,
    customer_company text,
    customer_phone text,
    customer_email text,
    device_info text,
    serial_number text,
    accessories text,
    damage_description text,
    technician_diagnosis text,
    subtotal numeric(15,2) DEFAULT 0 NOT NULL,
    discount_type text DEFAULT 'fixed'::text NOT NULL,
    discount_value numeric(15,2) DEFAULT 0 NOT NULL,
    total_discount numeric(15,2) DEFAULT 0 NOT NULL,
    grand_total numeric(15,2) DEFAULT 0 NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    approved_at timestamp with time zone,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid,
    quotation_type text DEFAULT 'service'::text NOT NULL,
    digital_signature_url text,
    signer_name text,
    is_tax_active boolean DEFAULT false NOT NULL,
    tax_type text,
    tax_rate numeric(6,2) DEFAULT 0,
    tax_amount numeric(15,2) DEFAULT 0,
    is_invoiced boolean DEFAULT false NOT NULL,
    invoice_id uuid,
    invoice_number text,
    invoiced_at timestamp with time zone,
    tax_operation text DEFAULT 'add'::text,
    is_converted boolean DEFAULT false NOT NULL,
    customer_id uuid,
    approval_source text,
    rejected_at timestamp with time zone
);

ALTER TABLE ONLY public.finance_quotations REPLICA IDENTITY FULL;



--
-- Name: finance_settings; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_settings (
    id text DEFAULT 'default'::text NOT NULL,
    digital_signature_url text,
    signer_name text DEFAULT 'Bambang Harmoko'::text NOT NULL,
    signer_title text DEFAULT 'Finance / Owner'::text NOT NULL,
    bank_name text DEFAULT 'Bank Mandiri'::text NOT NULL,
    bank_account_number text DEFAULT '1490013639838'::text NOT NULL,
    bank_account_holder text DEFAULT 'BAMBANG HARMOKO'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by uuid
);

ALTER TABLE ONLY public.finance_settings REPLICA IDENTITY FULL;



--
-- Name: finance_stock_logs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.finance_stock_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    product_id uuid NOT NULL,
    type text NOT NULL,
    quantity integer NOT NULL,
    current_stock integer NOT NULL,
    notes text,
    reference_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by uuid
);

ALTER TABLE ONLY public.finance_stock_logs REPLICA IDENTITY FULL;



--
-- Name: internal_notes; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.internal_notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    user_id uuid NOT NULL,
    content text NOT NULL,
    is_read_by uuid[] DEFAULT '{}'::uuid[],
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.internal_notes REPLICA IDENTITY FULL;



--
-- Name: notifications; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    title text NOT NULL,
    message text NOT NULL,
    order_id uuid,
    is_read boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    target_url text
);

ALTER TABLE ONLY public.notifications REPLICA IDENTITY FULL;



--
-- Name: otp_verifications; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.otp_verifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    purpose text NOT NULL,
    email text NOT NULL,
    target_email text DEFAULT 'bambanghrmko@gmail.com'::text NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    verified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);



--
-- Name: profiles; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    full_name text NOT NULL,
    email text NOT NULL,
    is_approved boolean DEFAULT false,
    requested_role public.app_role DEFAULT 'technician'::public.app_role NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    username text
);

ALTER TABLE ONLY public.profiles REPLICA IDENTITY FULL;



--
-- Name: public_ads; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.public_ads (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    image_url text NOT NULL,
    storage_path text DEFAULT ''::text NOT NULL,
    target_url text,
    is_active boolean DEFAULT true NOT NULL,
    start_date timestamp with time zone,
    end_date timestamp with time zone,
    view_count integer DEFAULT 0 NOT NULL,
    click_count integer DEFAULT 0 NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.public_ads REPLICA IDENTITY FULL;



--
-- Name: public_service_updates; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.public_service_updates (
    order_id uuid NOT NULL,
    status text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.public_service_updates REPLICA IDENTITY FULL;



--
-- Name: service_orders; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.service_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ticket_number text NOT NULL,
    customer_name text NOT NULL,
    customer_phone text NOT NULL,
    customer_email text,
    device_type text NOT NULL,
    device_brand text NOT NULL,
    device_model text NOT NULL,
    device_password text,
    damage_description text,
    unit_condition text NOT NULL,
    unit_accessories text,
    unit_checks jsonb DEFAULT '{}'::jsonb,
    service_type text NOT NULL,
    status public.service_status DEFAULT 'Diterima'::public.service_status NOT NULL,
    estimated_cost numeric,
    final_cost numeric,
    invoice_items jsonb,
    assigned_technician uuid,
    created_by uuid NOT NULL,
    notes text,
    edited_by text,
    edited_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    serial_number text,
    warranty_duration integer,
    warranty_unit text,
    warranty_notes text,
    warranty_expiry timestamp with time zone,
    deleted_at timestamp with time zone,
    is_picked_up boolean DEFAULT false NOT NULL,
    update_delay_reason text,
    saved_customer_id uuid,
    warranty_linked_ticket_id uuid,
    is_locked boolean DEFAULT false NOT NULL,
    show_acc_popup boolean DEFAULT false NOT NULL,
    approval_token text,
    approval_token_created_at timestamp with time zone,
    approval_status text DEFAULT 'pending'::text,
    approval_decided_at timestamp with time zone,
    warranty_updated_by uuid,
    warranty_updated_at timestamp with time zone
);

ALTER TABLE ONLY public.service_orders REPLICA IDENTITY FULL;



--
-- Name: service_photos; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.service_photos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    photo_url text NOT NULL,
    label text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.service_photos REPLICA IDENTITY FULL;



--
-- Name: service_updates; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.service_updates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    status public.service_status NOT NULL,
    description text,
    cancel_type text,
    updated_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.service_updates REPLICA IDENTITY FULL;



--
-- Name: staff_push_tokens; Type: TABLE; Schema: public; Owner: postgres
--




--
-- Name: user_roles; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.user_roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    role public.app_role NOT NULL
);

ALTER TABLE ONLY public.user_roles REPLICA IDENTITY FULL;



--
--



--
--



--
--



--
-- Name: finance_delivery_orders finance_delivery_orders_delivery_number_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_delivery_orders
    ADD CONSTRAINT finance_delivery_orders_delivery_number_key UNIQUE (delivery_number);


--
-- Name: finance_delivery_orders finance_delivery_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_delivery_orders
    ADD CONSTRAINT finance_delivery_orders_pkey PRIMARY KEY (id);


--
-- Name: finance_employees finance_employees_kode_karyawan_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_employees
    ADD CONSTRAINT finance_employees_kode_karyawan_key UNIQUE (kode_karyawan);


--
-- Name: finance_employees finance_employees_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_employees
    ADD CONSTRAINT finance_employees_pkey PRIMARY KEY (id);


--
-- Name: finance_employees finance_employees_user_id_unique; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_employees
    ADD CONSTRAINT finance_employees_user_id_unique UNIQUE (user_id);


--
-- Name: finance_expenses finance_expenses_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_expenses
    ADD CONSTRAINT finance_expenses_pkey PRIMARY KEY (id);


--
-- Name: finance_invoice_items finance_invoice_items_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_invoice_items
    ADD CONSTRAINT finance_invoice_items_pkey PRIMARY KEY (id);


--
-- Name: finance_invoices finance_invoices_invoice_number_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_invoices
    ADD CONSTRAINT finance_invoices_invoice_number_key UNIQUE (invoice_number);


--
-- Name: finance_invoices finance_invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_invoices
    ADD CONSTRAINT finance_invoices_pkey PRIMARY KEY (id);


--
-- Name: finance_payroll_entries finance_payroll_entries_employee_period_unique; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_payroll_entries
    ADD CONSTRAINT finance_payroll_entries_employee_period_unique UNIQUE (employee_id, periode_bulan);


--
-- Name: finance_payroll_entries finance_payroll_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_payroll_entries
    ADD CONSTRAINT finance_payroll_entries_pkey PRIMARY KEY (id);


--
-- Name: finance_products finance_products_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_products
    ADD CONSTRAINT finance_products_pkey PRIMARY KEY (id);


--
-- Name: finance_products finance_products_sku_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_products
    ADD CONSTRAINT finance_products_sku_key UNIQUE (sku);


--
-- Name: finance_quotation_items finance_quotation_items_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_quotation_items
    ADD CONSTRAINT finance_quotation_items_pkey PRIMARY KEY (id);


--
-- Name: finance_quotations finance_quotations_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_quotations
    ADD CONSTRAINT finance_quotations_pkey PRIMARY KEY (id);


--
-- Name: finance_quotations finance_quotations_quotation_number_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_quotations
    ADD CONSTRAINT finance_quotations_quotation_number_key UNIQUE (quotation_number);


--
-- Name: finance_settings finance_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_settings
    ADD CONSTRAINT finance_settings_pkey PRIMARY KEY (id);


--
-- Name: finance_stock_logs finance_stock_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_stock_logs
    ADD CONSTRAINT finance_stock_logs_pkey PRIMARY KEY (id);


--
-- Name: internal_notes internal_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.internal_notes
    ADD CONSTRAINT internal_notes_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: otp_verifications otp_verifications_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.otp_verifications
    ADD CONSTRAINT otp_verifications_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_username_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_username_key UNIQUE (username);


--
-- Name: public_ads public_ads_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.public_ads
    ADD CONSTRAINT public_ads_pkey PRIMARY KEY (id);


--
-- Name: public_service_updates public_service_updates_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.public_service_updates
    ADD CONSTRAINT public_service_updates_pkey PRIMARY KEY (order_id);


--
-- Name: saved_customers saved_customers_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.saved_customers
    ADD CONSTRAINT saved_customers_pkey PRIMARY KEY (id);


--
-- Name: service_orders service_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_orders
    ADD CONSTRAINT service_orders_pkey PRIMARY KEY (id);


--
-- Name: service_orders service_orders_ticket_number_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_orders
    ADD CONSTRAINT service_orders_ticket_number_key UNIQUE (ticket_number);


--
-- Name: service_photos service_photos_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_photos
    ADD CONSTRAINT service_photos_pkey PRIMARY KEY (id);


--
-- Name: service_updates service_updates_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_updates
    ADD CONSTRAINT service_updates_pkey PRIMARY KEY (id);


--
--



--
--



--
-- Name: user_roles user_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_pkey PRIMARY KEY (id);


--
-- Name: user_roles user_roles_user_id_role_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_role_key UNIQUE (user_id, role);


--
-- Name: idx_cpt_ticket; Type: INDEX; Schema: public; Owner: postgres
--



--
-- Name: idx_cpt_token; Type: INDEX; Schema: public; Owner: postgres
--



--
-- Name: idx_finance_delivery_orders_invoice_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_delivery_orders_invoice_id ON public.finance_delivery_orders USING btree (invoice_id);


--
-- Name: idx_finance_delivery_orders_quotation_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_delivery_orders_quotation_id ON public.finance_delivery_orders USING btree (quotation_id);


--
-- Name: idx_finance_delivery_orders_source_number; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_delivery_orders_source_number ON public.finance_delivery_orders USING btree (source_number);


--
-- Name: idx_finance_employees_active; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_employees_active ON public.finance_employees USING btree (is_active);


--
-- Name: idx_finance_employees_ikut_penggajian; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_employees_ikut_penggajian ON public.finance_employees USING btree (ikut_penggajian, is_active);


--
-- Name: idx_finance_employees_posisi; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_employees_posisi ON public.finance_employees USING btree (posisi);


--
-- Name: idx_finance_expenses_source_ref_unique; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX idx_finance_expenses_source_ref_unique ON public.finance_expenses USING btree (source_type, source_ref_key) WHERE (source_ref_key IS NOT NULL);


--
-- Name: idx_finance_invoices_customer_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_invoices_customer_id ON public.finance_invoices USING btree (customer_id);


--
-- Name: idx_finance_invoices_document_category; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_invoices_document_category ON public.finance_invoices USING btree (document_category, created_at DESC);


--
-- Name: idx_finance_invoices_invoice_type; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_invoices_invoice_type ON public.finance_invoices USING btree (invoice_type);


--
-- Name: idx_finance_invoices_quotation_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_invoices_quotation_id ON public.finance_invoices USING btree (quotation_id);


--
-- Name: idx_finance_invoices_source_ref_unique; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX idx_finance_invoices_source_ref_unique ON public.finance_invoices USING btree (source_type, source_ref_key) WHERE (source_ref_key IS NOT NULL);


--
-- Name: idx_finance_payroll_entries_periode; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_payroll_entries_periode ON public.finance_payroll_entries USING btree (periode_bulan);


--
-- Name: idx_finance_payroll_entries_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_payroll_entries_status ON public.finance_payroll_entries USING btree (status);


--
-- Name: idx_finance_products_category; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_products_category ON public.finance_products USING btree (category);


--
-- Name: idx_finance_quotations_customer_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_quotations_customer_id ON public.finance_quotations USING btree (customer_id);


--
-- Name: idx_finance_quotations_invoice_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_quotations_invoice_id ON public.finance_quotations USING btree (invoice_id);


--
-- Name: idx_finance_quotations_status_converted; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_finance_quotations_status_converted ON public.finance_quotations USING btree (status, is_converted);


--
-- Name: idx_internal_notes_order; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_internal_notes_order ON public.internal_notes USING btree (order_id);


--
-- Name: idx_notifications_user_unread; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_notifications_user_unread ON public.notifications USING btree (user_id, is_read) WHERE (is_read = false);


--
-- Name: idx_otp_verifications_lookup; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_otp_verifications_lookup ON public.otp_verifications USING btree (purpose, lower(email), created_at DESC) WHERE (verified_at IS NULL);


--
-- Name: idx_public_ads_active_schedule; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_public_ads_active_schedule ON public.public_ads USING btree (is_active, start_date, end_date, created_at DESC);


--
-- Name: idx_saved_customers_company_lower; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_saved_customers_company_lower ON public.saved_customers USING btree (lower(COALESCE(nama_perusahaan, ''::text)));


--
-- Name: idx_saved_customers_name_lower; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_saved_customers_name_lower ON public.saved_customers USING btree (lower(customer_name));


--
-- Name: idx_saved_customers_phone; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_saved_customers_phone ON public.saved_customers USING btree (customer_phone);


--
-- Name: idx_saved_customers_phone_digits; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_saved_customers_phone_digits ON public.saved_customers USING btree (regexp_replace(customer_phone, '[^0-9]'::text, ''::text, 'g'::text));


--
-- Name: idx_service_orders_approval_token; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX idx_service_orders_approval_token ON public.service_orders USING btree (approval_token) WHERE (approval_token IS NOT NULL);


--
-- Name: idx_service_orders_cancel_pickup; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_service_orders_cancel_pickup ON public.service_orders USING btree (status, is_picked_up) WHERE (deleted_at IS NULL);


--
-- Name: idx_service_orders_deleted_at; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_service_orders_deleted_at ON public.service_orders USING btree (deleted_at);


--
-- Name: idx_service_orders_phone; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_service_orders_phone ON public.service_orders USING btree (customer_phone);


--
-- Name: idx_service_orders_saved_customer_id; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_service_orders_saved_customer_id ON public.service_orders USING btree (saved_customer_id) WHERE (saved_customer_id IS NOT NULL);


--
-- Name: idx_service_orders_status; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_service_orders_status ON public.service_orders USING btree (status);


--
-- Name: idx_service_orders_ticket; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_service_orders_ticket ON public.service_orders USING btree (ticket_number);


--
-- Name: idx_service_orders_warranty_linked; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_service_orders_warranty_linked ON public.service_orders USING btree (warranty_linked_ticket_id) WHERE (warranty_linked_ticket_id IS NOT NULL);


--
-- Name: idx_service_photos_order; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_service_photos_order ON public.service_photos USING btree (order_id);


--
-- Name: idx_service_updates_order; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_service_updates_order ON public.service_updates USING btree (order_id);


--
--



--
--



--
-- Name: idx_user_roles_user; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_user_roles_user ON public.user_roles USING btree (user_id);


--
-- Name: service_orders auto_ticket_number; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER auto_ticket_number BEFORE INSERT ON public.service_orders FOR EACH ROW WHEN (((new.ticket_number IS NULL) OR (new.ticket_number = ''::text))) EXECUTE FUNCTION public.generate_ticket_number();


--
-- Name: otp_verifications cleanup_expired_otps_trigger; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER cleanup_expired_otps_trigger AFTER INSERT ON public.otp_verifications FOR EACH STATEMENT EXECUTE FUNCTION public.cleanup_expired_otps();


--
-- Name: service_orders on_service_order_status_change; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER on_service_order_status_change AFTER INSERT OR UPDATE OF status ON public.service_orders FOR EACH ROW EXECUTE FUNCTION public.sync_public_service_updates();


--
--



--
-- Name: service_orders trg_enforce_post_diagnosis_estimation; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_enforce_post_diagnosis_estimation BEFORE UPDATE ON public.service_orders FOR EACH ROW EXECUTE FUNCTION public.enforce_post_diagnosis_estimation();


--
-- Name: service_orders trg_enforce_quotation_lock_on_service_orders; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_enforce_quotation_lock_on_service_orders BEFORE UPDATE OF status ON public.service_orders FOR EACH ROW EXECUTE FUNCTION public.enforce_quotation_lock_on_service_orders();


--
-- Name: service_orders trg_enforce_service_order_progress_rbac; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_enforce_service_order_progress_rbac BEFORE UPDATE ON public.service_orders FOR EACH ROW EXECUTE FUNCTION public.enforce_service_order_progress_rbac();


--
-- Name: service_updates trg_enforce_service_updates_insert_rbac; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_enforce_service_updates_insert_rbac BEFORE INSERT ON public.service_updates FOR EACH ROW EXECUTE FUNCTION public.enforce_service_updates_insert_rbac();


--
-- Name: finance_products trg_finance_products_sequential_sku; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_finance_products_sequential_sku BEFORE INSERT ON public.finance_products FOR EACH ROW EXECUTE FUNCTION public.trg_assign_sequential_sku_finance_products();


--
-- Name: service_orders trg_generate_ticket_approval_token; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_generate_ticket_approval_token BEFORE INSERT OR UPDATE OF status ON public.service_orders FOR EACH ROW EXECUTE FUNCTION public.generate_ticket_approval_token();


--
-- Name: profiles trg_profiles_sync_payroll; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_profiles_sync_payroll AFTER INSERT OR DELETE OR UPDATE OF full_name, email, is_approved, requested_role ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.trg_sync_profile_to_payroll();


--
--



--
--



--
-- Name: public_ads trg_public_ads_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_public_ads_updated_at BEFORE UPDATE ON public.public_ads FOR EACH ROW EXECUTE FUNCTION public.set_public_ads_updated_at();


--
-- Name: service_orders trg_reset_sla_on_exit_customer_approval; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_reset_sla_on_exit_customer_approval BEFORE UPDATE ON public.service_orders FOR EACH ROW EXECUTE FUNCTION public.reset_sla_on_exit_customer_approval();


--
-- Name: service_orders trg_sync_rejected_quotations_on_ticket_cancel; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_sync_rejected_quotations_on_ticket_cancel AFTER UPDATE OF status ON public.service_orders FOR EACH ROW EXECUTE FUNCTION public.sync_rejected_quotations_on_ticket_cancel();


--
-- Name: user_roles trg_user_roles_sync_payroll; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER trg_user_roles_sync_payroll AFTER INSERT OR DELETE OR UPDATE OF role ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.trg_sync_role_to_payroll();


--
--



--
-- Name: internal_notes update_internal_notes_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER update_internal_notes_updated_at BEFORE UPDATE ON public.internal_notes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: profiles update_profiles_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
-- Name: service_orders update_service_orders_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER update_service_orders_updated_at BEFORE UPDATE ON public.service_orders FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();


--
--



--
--



--
-- Name: finance_delivery_orders finance_delivery_orders_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_delivery_orders
    ADD CONSTRAINT finance_delivery_orders_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: finance_delivery_orders finance_delivery_orders_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_delivery_orders
    ADD CONSTRAINT finance_delivery_orders_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.finance_invoices(id) ON DELETE CASCADE;


--
-- Name: finance_delivery_orders finance_delivery_orders_quotation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_delivery_orders
    ADD CONSTRAINT finance_delivery_orders_quotation_id_fkey FOREIGN KEY (quotation_id) REFERENCES public.finance_quotations(id) ON DELETE SET NULL;


--
-- Name: finance_employees finance_employees_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_employees
    ADD CONSTRAINT finance_employees_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: finance_employees finance_employees_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_employees
    ADD CONSTRAINT finance_employees_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: finance_expenses finance_expenses_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_expenses
    ADD CONSTRAINT finance_expenses_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: finance_invoice_items finance_invoice_items_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_invoice_items
    ADD CONSTRAINT finance_invoice_items_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.finance_invoices(id) ON DELETE CASCADE;


--
-- Name: finance_invoice_items finance_invoice_items_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_invoice_items
    ADD CONSTRAINT finance_invoice_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.finance_products(id) ON DELETE SET NULL;


--
-- Name: finance_invoices finance_invoices_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_invoices
    ADD CONSTRAINT finance_invoices_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: finance_invoices finance_invoices_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_invoices
    ADD CONSTRAINT finance_invoices_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.saved_customers(id) ON DELETE SET NULL;


--
-- Name: finance_invoices finance_invoices_quotation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_invoices
    ADD CONSTRAINT finance_invoices_quotation_id_fkey FOREIGN KEY (quotation_id) REFERENCES public.finance_quotations(id) ON DELETE SET NULL;


--
-- Name: finance_invoices finance_invoices_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_invoices
    ADD CONSTRAINT finance_invoices_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.service_orders(id) ON DELETE SET NULL;


--
-- Name: finance_invoices finance_invoices_void_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_invoices
    ADD CONSTRAINT finance_invoices_void_by_fkey FOREIGN KEY (void_by) REFERENCES public.users(id);


--
-- Name: finance_payroll_entries finance_payroll_entries_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_payroll_entries
    ADD CONSTRAINT finance_payroll_entries_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: finance_payroll_entries finance_payroll_entries_employee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_payroll_entries
    ADD CONSTRAINT finance_payroll_entries_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.finance_employees(id) ON DELETE RESTRICT;


--
-- Name: finance_payroll_entries finance_payroll_entries_expense_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_payroll_entries
    ADD CONSTRAINT finance_payroll_entries_expense_id_fkey FOREIGN KEY (expense_id) REFERENCES public.finance_expenses(id) ON DELETE SET NULL;


--
-- Name: finance_products finance_products_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_products
    ADD CONSTRAINT finance_products_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: finance_quotation_items finance_quotation_items_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_quotation_items
    ADD CONSTRAINT finance_quotation_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.finance_products(id) ON DELETE SET NULL;


--
-- Name: finance_quotation_items finance_quotation_items_quotation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_quotation_items
    ADD CONSTRAINT finance_quotation_items_quotation_id_fkey FOREIGN KEY (quotation_id) REFERENCES public.finance_quotations(id) ON DELETE CASCADE;


--
-- Name: finance_quotations finance_quotations_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_quotations
    ADD CONSTRAINT finance_quotations_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: finance_quotations finance_quotations_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_quotations
    ADD CONSTRAINT finance_quotations_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.saved_customers(id) ON DELETE SET NULL;


--
-- Name: finance_quotations finance_quotations_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_quotations
    ADD CONSTRAINT finance_quotations_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.finance_invoices(id) ON DELETE SET NULL;


--
-- Name: finance_quotations finance_quotations_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_quotations
    ADD CONSTRAINT finance_quotations_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.service_orders(id) ON DELETE SET NULL;


--
-- Name: finance_settings finance_settings_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_settings
    ADD CONSTRAINT finance_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id);


--
-- Name: finance_stock_logs finance_stock_logs_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_stock_logs
    ADD CONSTRAINT finance_stock_logs_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: finance_stock_logs finance_stock_logs_product_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.finance_stock_logs
    ADD CONSTRAINT finance_stock_logs_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.finance_products(id) ON DELETE CASCADE;


--
-- Name: internal_notes internal_notes_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.internal_notes
    ADD CONSTRAINT internal_notes_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.service_orders(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.service_orders(id) ON DELETE CASCADE;


--
-- Name: profiles profiles_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: public_ads public_ads_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.public_ads
    ADD CONSTRAINT public_ads_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: public_service_updates public_service_updates_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.public_service_updates
    ADD CONSTRAINT public_service_updates_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.service_orders(id) ON DELETE CASCADE;


--
-- Name: saved_customers saved_customers_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.saved_customers
    ADD CONSTRAINT saved_customers_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: service_orders service_orders_assigned_technician_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_orders
    ADD CONSTRAINT service_orders_assigned_technician_fkey FOREIGN KEY (assigned_technician) REFERENCES public.users(id);


--
-- Name: service_orders service_orders_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_orders
    ADD CONSTRAINT service_orders_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: service_orders service_orders_saved_customer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_orders
    ADD CONSTRAINT service_orders_saved_customer_id_fkey FOREIGN KEY (saved_customer_id) REFERENCES public.saved_customers(id) ON UPDATE CASCADE ON DELETE SET NULL;


--
-- Name: service_orders service_orders_warranty_linked_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_orders
    ADD CONSTRAINT service_orders_warranty_linked_ticket_id_fkey FOREIGN KEY (warranty_linked_ticket_id) REFERENCES public.service_orders(id) ON DELETE SET NULL;


--
-- Name: service_orders service_orders_warranty_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_orders
    ADD CONSTRAINT service_orders_warranty_updated_by_fkey FOREIGN KEY (warranty_updated_by) REFERENCES public.users(id);


--
-- Name: service_photos service_photos_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_photos
    ADD CONSTRAINT service_photos_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.service_orders(id) ON DELETE CASCADE;


--
-- Name: service_updates service_updates_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_updates
    ADD CONSTRAINT service_updates_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.service_orders(id) ON DELETE CASCADE;


--
-- Name: service_updates service_updates_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.service_updates
    ADD CONSTRAINT service_updates_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id);


--
-- Name: user_roles user_roles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--


--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
--



--
-- PostgreSQL database dump complete
--



-- Seed default finance settings row
INSERT INTO public.finance_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;
