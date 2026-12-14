-- Migration: Mandatory Post-Diagnosis Estimation Guard
-- Enforces that exiting status 'Diagnosa' into:
--   1. 'Menunggu Persetujuan Pelanggan'
--   2. 'Menunggu Sparepart'
--   3. 'Perbaikan'
-- requires either:
--   Option 1: At least 1 active valid item in unit_checks->_used_spareparts
--   Option 2: Pure service mode (_is_pure_service = true) with non-empty _technician_action_note and _service_labor_cost > 0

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
  v_has_valid_spareparts BOOLEAN := false;
  v_parts_total NUMERIC := 0;
  v_is_pure_service BOOLEAN := COALESCE((v_checks->>'_is_pure_service')::boolean, false);
  v_action_note TEXT := btrim(COALESCE(v_checks->>'_technician_action_note', NEW.notes, ''));
  v_labor_cost NUMERIC := COALESCE(NULLIF(v_checks->>'_service_labor_cost', '')::numeric, NEW.estimated_cost, 0);
BEGIN
  IF OLD.status = 'Diagnosa'
     AND NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status IN ('Menunggu Persetujuan Pelanggan', 'Menunggu Sparepart', 'Perbaikan') THEN

    SELECT
      COALESCE(COUNT(*) > 0, false),
      COALESCE(SUM(COALESCE((elem->>'quantity')::numeric, 0) * COALESCE((elem->>'selling_price')::numeric, 0)), 0)
    INTO v_has_valid_spareparts, v_parts_total
    FROM jsonb_array_elements(v_parts) AS elem
    WHERE COALESCE(elem->>'status', 'approved') <> 'cancelled'
      AND length(btrim(COALESCE(elem->>'product_name', ''))) > 0
      AND COALESCE((elem->>'quantity')::numeric, 0) > 0
      AND COALESCE((elem->>'selling_price')::numeric, 0) >= 0;

    IF NOT v_has_valid_spareparts
       AND NOT (v_is_pure_service AND length(v_action_note) > 0 AND v_labor_cost > 0) THEN
      RAISE EXCEPTION 'Validasi Gagal: Sebelum keluar dari status Diagnosa ke %, wajib mengisi Estimasi Pengerjaan & Pemakaian Sparepart (minimal 1 item sparepart aktif atau kategori Jasa Murni dengan keterangan tindakan dan biaya jasa > Rp 0).', NEW.status
        USING ERRCODE = '22023';
    END IF;

    IF NEW.status = 'Menunggu Persetujuan Pelanggan'
       AND (v_parts_total + COALESCE(v_labor_cost, 0)) <= 0 THEN
      RAISE EXCEPTION 'Validasi Gagal: Total estimasi biaya (Sparepart + Jasa) harus lebih dari Rp 0 sebelum dikirim ke status Menunggu Persetujuan Pelanggan.'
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
