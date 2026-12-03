-- Migration: Customer Self-Approval Flow via Unique Token & WhatsApp Verification Link
-- Date: 2026-12-03

-- 1. Extend service_orders with lock/popup flags (idempotent) + customer approval token & status tracking
ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_acc_popup BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS approval_token TEXT,
  ADD COLUMN IF NOT EXISTS approval_token_created_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approval_status TEXT DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS approval_decided_at TIMESTAMPTZ;

-- Backfill is_locked for any active pending quotation if 20261203180000 was not run separately
UPDATE public.service_orders
SET is_locked = true
WHERE is_locked = false
  AND COALESCE(unit_checks->'_latest_quotation'->>'status', '') IN ('sent', 'draft');

CREATE UNIQUE INDEX IF NOT EXISTS idx_service_orders_approval_token
  ON public.service_orders(approval_token)
  WHERE approval_token IS NOT NULL;

-- 2. Auto-generate unique approval token whenever a ticket enters 'Menunggu Persetujuan Pelanggan'
CREATE OR REPLACE FUNCTION public.generate_ticket_approval_token()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
$function$;

DROP TRIGGER IF EXISTS trg_generate_ticket_approval_token ON public.service_orders;

CREATE TRIGGER trg_generate_ticket_approval_token
  BEFORE INSERT OR UPDATE OF status ON public.service_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.generate_ticket_approval_token();

-- Backfill any active tickets currently waiting for customer approval without a token
UPDATE public.service_orders
SET approval_token = 'tok_srv_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
    approval_token_created_at = COALESCE(approval_token_created_at, NOW()),
    approval_status = COALESCE(approval_status, 'pending')
WHERE status = 'Menunggu Persetujuan Pelanggan'
  AND (approval_token IS NULL OR btrim(approval_token) = '');

-- 3. Strip any private _approval_token key from public tracking read RPC
-- Drop first in case the live function signature has additional warranty columns or service_status enum type
DROP FUNCTION IF EXISTS public.get_public_order_by_ticket(text);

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
         (COALESCE(so.unit_checks, '{}'::jsonb) - '_approval_token') AS unit_checks,
         so.created_at,
         so.invoice_items,
         so.final_cost,
         so.warranty_duration,
         so.warranty_unit,
         so.warranty_expiry,
         so.warranty_notes
  FROM public.service_orders so
  WHERE so.ticket_number = upper(trim(_ticket))
    AND so.deleted_at IS NULL
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_order_by_ticket(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_order_by_ticket(text) TO anon, authenticated;

-- 4. RPC: Verify approval token for a ticket without exposing raw tokens in public GET calls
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
  v_quote_total numeric := NULL;
  v_quote_number text := NULL;
  v_part jsonb;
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

  IF v_order.approval_token IS NULL OR v_order.approval_token <> btrim(_token) THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'invalid_token',
      'ticket_status', v_order.status,
      'approval_status', COALESCE(v_order.approval_status, 'pending'),
      'message', 'Token verifikasi tidak valid atau sudah kedaluwarsa.'
    );
  END IF;

  IF v_order.status <> 'Menunggu Persetujuan Pelanggan' OR COALESCE(v_order.approval_status, 'pending') <> 'pending' THEN
    RETURN jsonb_build_object(
      'valid', false,
      'reason_code', 'already_decided',
      'ticket_status', v_order.status,
      'approval_status', COALESCE(v_order.approval_status, 'pending'),
      'message', format('Konfirmasi sudah diproses sebelumnya (Status tiket saat ini: %s).', v_order.status)
    );
  END IF;

  v_checks := COALESCE(v_order.unit_checks, '{}'::jsonb);
  v_parts := COALESCE(v_checks->'_used_spareparts', '[]'::jsonb);

  IF jsonb_typeof(v_parts) = 'array' THEN
    FOR v_part IN SELECT * FROM jsonb_array_elements(v_parts)
    LOOP
      v_parts_total := v_parts_total + COALESCE((v_part->>'selling_price')::numeric, 0) * GREATEST(COALESCE((v_part->>'quantity')::numeric, 1), 1);
    END LOOP;
  END IF;

  v_labor_cost := COALESCE(
    NULLIF(v_checks->>'_service_labor_cost', '')::numeric,
    v_order.estimated_cost,
    0
  );

  SELECT fq.grand_total, fq.quotation_number
  INTO v_quote_total, v_quote_number
  FROM public.finance_quotations fq
  WHERE fq.ticket_id = v_order.id
    AND fq.status IN ('sent', 'draft')
  ORDER BY fq.created_at DESC
  LIMIT 1;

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
    'quotation_number', v_quote_number
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.verify_customer_approval_token(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_customer_approval_token(text, text) TO anon, authenticated;

-- 5. RPC: Customer submits independent approval ('approved') or cancellation ('cancelled') with valid token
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
  v_actor_id uuid;
  v_clean_reason text := NULLIF(trim(COALESCE(_reason, '')), '');
  v_update_desc text;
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

  -- Find active linked quotation (if any)
  SELECT id, quotation_number, grand_total
  INTO v_quote
  FROM public.finance_quotations
  WHERE ticket_id = v_order.id
    AND status IN ('sent', 'draft')
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_decision = 'approved' THEN
    IF v_quote.id IS NOT NULL THEN
      UPDATE public.finance_quotations
      SET status = 'approved',
          approved_at = NOW(),
          updated_at = NOW()
      WHERE id = v_quote.id;

      v_next_checks := jsonb_set(
        v_next_checks,
        '{_latest_quotation}',
        COALESCE(v_next_checks->'_latest_quotation', '{}'::jsonb) || jsonb_build_object(
          'id', v_quote.id,
          'quotation_number', v_quote.quotation_number,
          'grand_total', v_quote.grand_total,
          'status', 'approved'
        ),
        true
      );
      v_next_checks := v_next_checks || jsonb_build_object(
        '_acc_popup_quotation_number', v_quote.quotation_number,
        '_acc_popup_quotation_id', v_quote.id
      );
    ELSIF jsonb_typeof(v_next_checks->'_latest_quotation') = 'object' THEN
      v_next_checks := jsonb_set(v_next_checks, '{_latest_quotation,status}', '"approved"'::jsonb, true);
    END IF;

    v_next_checks := v_next_checks || jsonb_build_object(
      '_is_quotation_locked', false,
      '_show_acc_popup', true,
      '_approval_status', 'approved',
      '_approval_decided_at', NOW()
    );

    UPDATE public.service_orders
    SET status = 'Perbaikan',
        approval_status = 'approved',
        approval_decided_at = NOW(),
        is_locked = false,
        show_acc_popup = true,
        unit_checks = v_next_checks
    WHERE id = v_order.id;

    v_update_desc := '[PERSETUJUAN MANDIRI PELANGGAN] Pelanggan menyetujui estimasi perbaikan melalui tautan verifikasi resmi WhatsApp. Pengerjaan unit dilanjutkan ke tahap Perbaikan.';
    IF v_actor_id IS NOT NULL THEN
      INSERT INTO public.service_updates (order_id, status, description, updated_by)
      VALUES (v_order.id, 'Perbaikan', v_update_desc, v_actor_id);
    END IF;

    RETURN jsonb_build_object(
      'success', true,
      'new_status', 'Perbaikan',
      'approval_status', 'approved',
      'message', 'Terima kasih! Persetujuan Anda berhasil dicatat dan unit segera dilanjutkan ke tahap Perbaikan.'
    );
  ELSE
    -- Cancel decision
    IF v_quote.id IS NOT NULL THEN
      UPDATE public.finance_quotations
      SET status = 'rejected',
          updated_at = NOW()
      WHERE id = v_quote.id;

      v_next_checks := jsonb_set(
        v_next_checks,
        '{_latest_quotation}',
        COALESCE(v_next_checks->'_latest_quotation', '{}'::jsonb) || jsonb_build_object(
          'id', v_quote.id,
          'quotation_number', v_quote.quotation_number,
          'grand_total', v_quote.grand_total,
          'status', 'rejected'
        ),
        true
      );
    ELSIF jsonb_typeof(v_next_checks->'_latest_quotation') = 'object' THEN
      v_next_checks := jsonb_set(v_next_checks, '{_latest_quotation,status}', '"rejected"'::jsonb, true);
    END IF;

    -- Restore any reserved spareparts on the ticket back to inventory
    v_parts := COALESCE(v_checks->'_used_spareparts', '[]'::jsonb);
    IF jsonb_typeof(v_parts) = 'array' THEN
      FOR v_part IN SELECT * FROM jsonb_array_elements(v_parts)
      LOOP
        BEGIN
          v_prod_id := NULLIF(v_part->>'product_id', '')::uuid;
          v_qty := GREATEST(COALESCE((v_part->>'quantity')::int, 0), 0);
          IF v_prod_id IS NOT NULL AND v_qty > 0 THEN
            UPDATE public.finance_products
            SET stock = stock + v_qty,
                updated_at = NOW()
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
          -- Never abort customer cancellation if optional stock log fails
          NULL;
        END;
      END LOOP;
    END IF;

    v_next_checks := v_next_checks || jsonb_build_object(
      '_used_spareparts', '[]'::jsonb,
      '_is_quotation_locked', false,
      '_show_acc_popup', false,
      '_approval_status', 'cancelled',
      '_approval_decided_at', NOW()
    );

    UPDATE public.service_orders
    SET status = 'Cancelled',
        approval_status = 'cancelled',
        approval_decided_at = NOW(),
        is_locked = false,
        show_acc_popup = false,
        unit_checks = v_next_checks
    WHERE id = v_order.id;

    v_update_desc := '[PEMBATALAN MANDIRI PELANGGAN] Pelanggan memilih membatalkan servis melalui tautan verifikasi resmi WhatsApp.';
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
      'message', 'Konfirmasi pembatalan servis telah dicatat. Silakan hubungi admin kami untuk pengambilan unit kembali.'
    );
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_customer_ticket_decision(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_customer_ticket_decision(text, text, text, text) TO anon, authenticated;
