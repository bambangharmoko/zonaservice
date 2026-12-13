-- Migration: Owner-Only Edit Warranty on Closed ('Close') Service Tickets + Invoice Sync + Audit Columns
-- Date: 2026-12-13

-- 1. Add audit columns on service_orders
ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS warranty_updated_by UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS warranty_updated_at TIMESTAMPTZ;

-- 2. Ensure service_orders & finance_invoices & public_service_updates are in supabase_realtime publication
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['service_orders', 'service_updates', 'public_service_updates', 'finance_invoices']
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- 3. Strict Owner-Only RPC to update warranty duration & recalculate expiry based on closed_at
CREATE OR REPLACE FUNCTION public.update_closed_ticket_warranty(
  _order_id UUID,
  _warranty_days INTEGER,
  _reason TEXT DEFAULT NULL,
  _warranty_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid UUID := auth.uid();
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
$function$;

REVOKE ALL ON FUNCTION public.update_closed_ticket_warranty(UUID, INTEGER, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_closed_ticket_warranty(UUID, INTEGER, TEXT, TEXT) TO authenticated;
