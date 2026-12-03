-- Migration: Add 'Disetujui Pelanggan' to service_status enum & connect customer/finance approvals
-- Date: 2026-12-03

-- 1. Add new enum value 'Disetujui Pelanggan' right after 'Menunggu Persetujuan Pelanggan'
ALTER TYPE public.service_status
  ADD VALUE IF NOT EXISTS 'Disetujui Pelanggan' AFTER 'Menunggu Persetujuan Pelanggan';

-- 2. Update submit_customer_ticket_decision so customer approval via token transitions to 'Disetujui Pelanggan'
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
    SET status = 'Disetujui Pelanggan',
        approval_status = 'approved',
        approval_decided_at = NOW(),
        is_locked = false,
        show_acc_popup = true,
        unit_checks = v_next_checks
    WHERE id = v_order.id;

    v_update_desc := '[PERSETUJUAN MANDIRI PELANGGAN] Pelanggan menyetujui estimasi perbaikan melalui tautan verifikasi resmi WhatsApp. Status tiket otomatis berubah menjadi Disetujui Pelanggan dan siap dikerjakan oleh teknisi.';
    IF v_actor_id IS NOT NULL THEN
      INSERT INTO public.service_updates (order_id, status, description, updated_by)
      VALUES (v_order.id, 'Disetujui Pelanggan', v_update_desc, v_actor_id);
    END IF;

    RETURN jsonb_build_object(
      'success', true,
      'new_status', 'Disetujui Pelanggan',
      'approval_status', 'approved',
      'message', 'Persetujuan Diterima — Siap Dikaitkan ke Pengerjaan Teknisi. Terima kasih, tim teknisi kami akan segera melanjutkan perbaikan unit Anda.'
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
