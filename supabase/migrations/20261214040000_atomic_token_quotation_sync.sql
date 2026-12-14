-- Migration: Atomic Synchronization of service_orders and finance_quotations on Customer Link Token Decision
-- Date: 2026-12-14

-- 1. Extend finance_quotations & service_orders cleanly (idempotent)
ALTER TABLE public.finance_quotations
  ADD COLUMN IF NOT EXISTS is_invoiced BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_converted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS approval_source TEXT,
  ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;

ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS update_delay_reason TEXT;

-- 2. Allow approved Technicians to READ finance_quotations & finance_quotation_items
--    (so OrderDetail.tsx and Realtime subscriptions see live quotation status without RLS blocking)
DROP POLICY IF EXISTS "Allow technicians to view finance_quotations" ON public.finance_quotations;
CREATE POLICY "Allow technicians to view finance_quotations"
  ON public.finance_quotations FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND ur.role = 'technician'::public.app_role
        AND p.is_approved = true
    )
  );

DROP POLICY IF EXISTS "Allow technicians to view finance_quotation_items" ON public.finance_quotation_items;
CREATE POLICY "Allow technicians to view finance_quotation_items"
  ON public.finance_quotation_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND ur.role = 'technician'::public.app_role
        AND p.is_approved = true
    )
  );

-- 3. Refine quotation lock trigger to check authoritative finance_quotations by ticket_id, ticket_number, or _latest_quotation.id
--    and prevent stale cached _latest_quotation from re-locking after approval/rejection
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
    AND fq.status IN ('sent', 'draft')
    AND COALESCE(fq.is_invoiced, false) = false
    AND COALESCE(fq.is_converted, false) = false
    AND (fq.valid_until IS NULL OR fq.valid_until >= CURRENT_DATE)
  ORDER BY fq.created_at DESC
  LIMIT 1;

  -- Check if any authoritative quotation row is already resolved (approved/rejected/invoiced/expired)
  SELECT EXISTS (
    SELECT 1
    FROM public.finance_quotations fq
    WHERE (
      fq.ticket_id = OLD.id
      OR upper(btrim(COALESCE(fq.ticket_number, ''))) = upper(btrim(OLD.ticket_number))
      OR (v_old_quote_id IS NOT NULL AND fq.id = v_old_quote_id)
    )
      AND (fq.status IN ('approved', 'rejected', 'invoiced', 'expired') OR COALESCE(fq.is_invoiced, false) = true)
  ) INTO v_has_resolved_quote;

  -- Fallback check against cached _latest_quotation inside OLD.unit_checks only if no authoritative resolved row exists
  IF v_pending_quote_number IS NULL
     AND NOT v_has_resolved_quote
     AND v_old_latest_status IN ('sent', 'draft') THEN
    v_pending_quote_number := COALESCE(
      OLD.unit_checks->'_latest_quotation'->>'quotation_number',
      'ZS/OFF-SVC'
    );
  END IF;

  IF v_pending_quote_number IS NOT NULL THEN
    RAISE EXCEPTION '[QUOTATION_LOCK:%] Status tiket servis ini tidak dapat diubah karena sedang dalam tahap Pending Penawaran Resmi (%). Pelanggan dapat menyetujui/membatalkan lewat Link Token atau Finance memproses via Sub-Dashboard Finance.',
      v_pending_quote_number,
      v_pending_quote_number
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$function$;

-- 4. Update get_public_order_by_ticket so public Track.tsx always sees synced _latest_quotation status
--    (keeps exact same RETURNS TABLE column list)
CREATE OR REPLACE FUNCTION public.get_public_order_by_ticket(_ticket text)
RETURNS TABLE (
  id uuid,
  ticket_number text,
  customer_name text,
  device_type text,
  device_brand text,
  device_model text,
  service_type text,
  unit_condition text,
  status public.service_status,
  notes text,
  unit_checks jsonb,
  created_at timestamptz,
  invoice_items jsonb,
  final_cost numeric,
  warranty_duration integer,
  warranty_unit text,
  warranty_expiry timestamptz,
  warranty_notes text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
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

-- 5. Update verify_customer_approval_token to include linked quotation details in both 'ok' and 'already_decided' states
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
        v_parts_total := v_parts_total + COALESCE((v_part->>'selling_price')::numeric, 0) * GREATEST(COALESCE((v_part->>'quantity')::numeric, 1), 1);
      END IF;
    END LOOP;
  END IF;

  v_labor_cost := COALESCE(
    NULLIF(v_checks->>'_service_labor_cost', '')::numeric,
    v_order.estimated_cost,
    0
  );

  RETURN jsonb_build_object(
    'valid', true,
    'reason_code', 'ok',
    'ticket_number', v_order.ticket_number,
    'ticket_status', v_order.status,
    'approval_status', COALESCE(v_order.approval_status, 'pending'),
    'customer_name', v_order.customer_name,
    'action_note', COALESCE(NULLIF(v_checks->>'_technician_action_note', ''), v_order.notes, ''),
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

-- 6. Update submit_customer_ticket_decision for 100% atomic sync of service_orders & ALL matching finance_quotations
CREATE OR REPLACE FUNCTION public.submit_customer_ticket_decision(
  _ticket text,
  _token text,
  _decision text,
  _reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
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
$function$;

REVOKE ALL ON FUNCTION public.submit_customer_ticket_decision(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_customer_ticket_decision(text, text, text, text) TO anon, authenticated;
