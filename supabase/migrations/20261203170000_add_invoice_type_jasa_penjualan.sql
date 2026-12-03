-- Migration: Add invoice_type enum ('jasa', 'penjualan') to finance_invoices
-- Date: 2026-12-03

DO $$
BEGIN
  CREATE TYPE public.finance_invoice_type AS ENUM ('jasa', 'penjualan');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS invoice_type public.finance_invoice_type NOT NULL DEFAULT 'penjualan';

-- Backfill existing rows based on linked service tickets or quotation prefixes
UPDATE public.finance_invoices
SET invoice_type = 'jasa'
WHERE ticket_id IS NOT NULL
   OR (ticket_number IS NOT NULL AND btrim(ticket_number) <> '')
   OR (quotation_number IS NOT NULL AND quotation_number ILIKE 'ZS/OFF-SVC/%')
   OR COALESCE(notes, '') ~* 'Tiket Servis\s+#|ZS/OFF-SVC/';

CREATE INDEX IF NOT EXISTS idx_finance_invoices_invoice_type
  ON public.finance_invoices(invoice_type);
