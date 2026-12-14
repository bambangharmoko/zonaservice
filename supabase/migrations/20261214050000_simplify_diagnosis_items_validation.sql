-- Migration: Simplify Post-Diagnosis Validation (Single Source of Truth in _used_spareparts)
-- Enforces that leaving 'Diagnosa' to 'Menunggu Persetujuan Pelanggan', 'Menunggu Sparepart', or 'Perbaikan'
-- always requires at least 1 active valid item in unit_checks->_used_spareparts,
-- and prevents verify_customer_approval_token from double-counting estimated_cost when items exist.

CREATE OR REPLACE FUNCTION public.enforce_post_diagnosis_estimation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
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
$function$;

DROP TRIGGER IF EXISTS trg_enforce_post_diagnosis_estimation ON public.service_orders;
CREATE TRIGGER trg_enforce_post_diagnosis_estimation
  BEFORE UPDATE ON public.service_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_post_diagnosis_estimation();

-- Prevent double-counting estimated_cost on top of _used_spareparts in verify_customer_approval_token
CREATE OR REPLACE FUNCTION public.verify_customer_approval_token(
  _ticket text,
  _token text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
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
$function$;

GRANT EXECUTE ON FUNCTION public.verify_customer_approval_token(text, text) TO anon, authenticated;
