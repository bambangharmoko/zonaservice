-- Migration: Exclusive Struk vs Invoice Separation (document_category), Quotation Conversion Flag (is_converted), & 8-Code Document Prefix Generator
-- Date: 2026-12-09

-- 1. Enforce explicit document_category ('struk' | 'invoice') on finance_invoices
ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS document_format TEXT NOT NULL DEFAULT 'struk_a6',
  ADD COLUMN IF NOT EXISTS document_category TEXT NOT NULL DEFAULT 'struk';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'finance_invoices_document_category_check'
  ) THEN
    ALTER TABLE public.finance_invoices
      ADD CONSTRAINT finance_invoices_document_category_check
      CHECK (document_category IN ('struk', 'invoice'));
  END IF;
END $$;

-- Idempotent backfill for existing finance_invoices rows
UPDATE public.finance_invoices
SET
  document_category = CASE
    WHEN invoice_number ILIKE 'ZS/STR%' THEN 'struk'
    WHEN invoice_number ILIKE 'ZS/INV-SVC%' OR invoice_number ILIKE 'ZS/INV-BRG%' THEN 'invoice'
    WHEN document_format = 'invoice_a4'
      OR (customer_company IS NOT NULL AND btrim(customer_company) <> '')
      OR (customer_address IS NOT NULL AND btrim(customer_address) <> '')
      OR quotation_id IS NOT NULL
      OR COALESCE(is_tax_active, false) = true
    THEN 'invoice'
    ELSE 'struk'
  END,
  document_format = CASE
    WHEN invoice_number ILIKE 'ZS/STR%' THEN 'struk_a6'
    WHEN invoice_number ILIKE 'ZS/INV-SVC%' OR invoice_number ILIKE 'ZS/INV-BRG%' THEN 'invoice_a4'
    WHEN document_format = 'invoice_a4'
      OR (customer_company IS NOT NULL AND btrim(customer_company) <> '')
      OR (customer_address IS NOT NULL AND btrim(customer_address) <> '')
      OR quotation_id IS NOT NULL
      OR COALESCE(is_tax_active, false) = true
    THEN 'invoice_a4'
    ELSE 'struk_a6'
  END;

CREATE INDEX IF NOT EXISTS idx_finance_invoices_document_category
  ON public.finance_invoices(document_category, created_at DESC);

-- 2. Add explicit is_converted flag on finance_quotations to prevent double-billing across Struk & Invoice
ALTER TABLE public.finance_quotations
  ADD COLUMN IF NOT EXISTS is_converted BOOLEAN NOT NULL DEFAULT false;

UPDATE public.finance_quotations
SET is_converted = true
WHERE status = 'invoiced'
   OR COALESCE(is_invoiced, false) = true
   OR invoice_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_finance_quotations_status_converted
  ON public.finance_quotations(status, is_converted);

-- 3. Add optional delivery_category metadata on finance_delivery_orders ('jasa' | 'penjualan')
ALTER TABLE public.finance_delivery_orders
  ADD COLUMN IF NOT EXISTS delivery_category TEXT DEFAULT 'penjualan';

UPDATE public.finance_delivery_orders
SET delivery_category = CASE
  WHEN delivery_number ILIKE 'ZS/SJ-SVC/%'
    OR COALESCE(source_number, '') ~* '-(SVC)/|OFF-SVC/'
    OR COALESCE(quotation_number, '') ILIKE 'ZS/OFF-SVC/%'
  THEN 'jasa'
  ELSE 'penjualan'
END;

-- 4. Standardized 8-Code Document Number Generator RPC:
--    p_doc_type: 'STR' | 'INV' | 'SJ' | 'OFF'
--    p_category: 'SVC' | 'BRG' (also accepts 'jasa'|'service' -> 'SVC', 'penjualan'|'goods' -> 'BRG')
CREATE OR REPLACE FUNCTION public.generate_finance_document_number(
  p_doc_type TEXT,
  p_category TEXT,
  p_ref_date DATE DEFAULT CURRENT_DATE
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

GRANT EXECUTE ON FUNCTION public.generate_finance_document_number(TEXT, TEXT, DATE) TO authenticated;
