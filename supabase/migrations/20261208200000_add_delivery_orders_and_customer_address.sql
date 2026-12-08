-- Migration: Customer Address, Document Format ('struk_a6' | 'invoice_a4'), & Delivery Orders (Surat Jalan A4)
-- Date: 2026-12-08

-- 1. Extend finance_invoices & finance_invoice_items
ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS customer_address TEXT,
  ADD COLUMN IF NOT EXISTS document_format TEXT NOT NULL DEFAULT 'struk_a6';

ALTER TABLE public.finance_invoice_items
  ADD COLUMN IF NOT EXISTS sku TEXT,
  ADD COLUMN IF NOT EXISTS unit TEXT,
  ADD COLUMN IF NOT EXISTS serial_number TEXT;

-- 2. Create finance_delivery_orders table (Surat Jalan / Delivery Order) linked to Invoice or Quotation
CREATE TABLE IF NOT EXISTS public.finance_delivery_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_number TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL DEFAULT 'invoice', -- 'struk' | 'invoice' | 'quotation'
  invoice_id UUID REFERENCES public.finance_invoices(id) ON DELETE CASCADE,
  invoice_number TEXT,
  quotation_id UUID REFERENCES public.finance_quotations(id) ON DELETE SET NULL,
  quotation_number TEXT,
  source_number TEXT NOT NULL,
  delivery_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  recipient_name TEXT NOT NULL,
  recipient_company TEXT,
  delivery_address TEXT,
  contact_person TEXT,
  contact_phone TEXT,
  courier_name TEXT,
  notes TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES auth.users(id),
  author_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Idempotently ensure new columns exist if table was already created earlier
ALTER TABLE public.finance_delivery_orders
  ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'invoice',
  ADD COLUMN IF NOT EXISTS quotation_id UUID REFERENCES public.finance_quotations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS quotation_number TEXT,
  ADD COLUMN IF NOT EXISTS source_number TEXT;

ALTER TABLE public.finance_delivery_orders
  ALTER COLUMN invoice_number DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_finance_delivery_orders_invoice_id
  ON public.finance_delivery_orders(invoice_id);

CREATE INDEX IF NOT EXISTS idx_finance_delivery_orders_quotation_id
  ON public.finance_delivery_orders(quotation_id);

CREATE INDEX IF NOT EXISTS idx_finance_delivery_orders_source_number
  ON public.finance_delivery_orders(source_number);

ALTER TABLE public.finance_delivery_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow staff to manage finance_delivery_orders" ON public.finance_delivery_orders;
CREATE POLICY "Allow staff to manage finance_delivery_orders"
  ON public.finance_delivery_orders FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND ur.role IN ('owner'::app_role, 'admin'::app_role, 'finance'::app_role)
        AND p.is_approved = true
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND ur.role IN ('owner'::app_role, 'admin'::app_role, 'finance'::app_role)
        AND p.is_approved = true
    )
  );

-- 3. Enable Realtime publication for finance_delivery_orders
ALTER TABLE public.finance_delivery_orders REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'finance_delivery_orders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.finance_delivery_orders;
  END IF;
END $$;
