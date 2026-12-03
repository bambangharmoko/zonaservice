-- Migration: Link Finance Quotations <-> Finance Invoices (Conversion Flow)
-- Date: 2026-12-03

-- 1. Extend finance_invoices with quotation relation, ticket reference, company, warranty, tax, and author metadata
ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS quotation_id UUID REFERENCES public.finance_quotations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS quotation_number TEXT,
  ADD COLUMN IF NOT EXISTS ticket_id UUID REFERENCES public.service_orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ticket_number TEXT,
  ADD COLUMN IF NOT EXISTS device_info TEXT,
  ADD COLUMN IF NOT EXISTS customer_company TEXT,
  ADD COLUMN IF NOT EXISTS warranty_duration INT,
  ADD COLUMN IF NOT EXISTS warranty_start_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS warranty_end_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS warranty_notes TEXT,
  ADD COLUMN IF NOT EXISTS is_tax_active BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tax_type TEXT,
  ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(6,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(15,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_operation TEXT DEFAULT 'add',
  ADD COLUMN IF NOT EXISTS author_name TEXT;

CREATE INDEX IF NOT EXISTS idx_finance_invoices_quotation_id
  ON public.finance_invoices(quotation_id);

-- 2. Extend finance_quotations with invoiced status tracking & invoice relation
ALTER TABLE public.finance_quotations
  ADD COLUMN IF NOT EXISTS is_invoiced BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS invoice_id UUID REFERENCES public.finance_invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS invoice_number TEXT,
  ADD COLUMN IF NOT EXISTS invoiced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS tax_operation TEXT DEFAULT 'add';

CREATE INDEX IF NOT EXISTS idx_finance_quotations_invoice_id
  ON public.finance_quotations(invoice_id);
