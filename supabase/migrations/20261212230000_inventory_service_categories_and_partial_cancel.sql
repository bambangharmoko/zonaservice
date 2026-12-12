-- Migration: Inventory Service Flag & Custom Categories + Partial Item Cancellation + Updated Token Verification
-- Date: 2026-12-12

-- 1. Extend finance_products with is_service flag & description
ALTER TABLE public.finance_products
  ADD COLUMN IF NOT EXISTS is_service BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS description TEXT;

UPDATE public.finance_products
SET is_service = true
WHERE lower(btrim(COALESCE(category, ''))) = 'jasa';

CREATE INDEX IF NOT EXISTS idx_finance_products_category
  ON public.finance_products (category);

-- 2. Extend finance_quotation_items with status ('approved' | 'cancelled') & stock_deducted flag
ALTER TABLE public.finance_quotation_items
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'finance_quotation_items_status_check'
  ) THEN
    ALTER TABLE public.finance_quotation_items
      ADD CONSTRAINT finance_quotation_items_status_check
      CHECK (status IN ('approved', 'cancelled'));
  END IF;
END $$;

-- 3. Update verify_customer_approval_token to exclude cancelled items from total_estimate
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

GRANT EXECUTE ON FUNCTION public.verify_customer_approval_token(text, text) TO anon, authenticated;

-- 4. Ensure Realtime publication for finance_products, finance_stock_logs, and finance_quotation_items
ALTER TABLE public.finance_products REPLICA IDENTITY FULL;
ALTER TABLE public.finance_quotation_items REPLICA IDENTITY FULL;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['finance_products', 'finance_stock_logs', 'finance_quotation_items']
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
