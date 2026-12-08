-- Migration: Add Customer Address on Invoices & Finance Delivery Orders (Surat Jalan A4)
-- Date: 2026-12-08

-- 1. Extend finance_invoices & finance_invoice_items for Invoice A4 & Surat Jalan metadata
ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS customer_address TEXT;

ALTER TABLE public.finance_invoice_items
  ADD COLUMN IF NOT EXISTS sku TEXT,
  ADD COLUMN IF NOT EXISTS unit TEXT,
  ADD COLUMN IF NOT EXISTS serial_number TEXT;

-- 2. Create finance_delivery_orders table (Surat Jalan / Delivery Order) linked to finance_invoices
CREATE TABLE IF NOT EXISTS public.finance_delivery_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_number TEXT NOT NULL UNIQUE,
  invoice_id UUID REFERENCES public.finance_invoices(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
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

CREATE INDEX IF NOT EXISTS idx_finance_delivery_orders_invoice_id
  ON public.finance_delivery_orders(invoice_id);

CREATE INDEX IF NOT EXISTS idx_finance_delivery_orders_invoice_number
  ON public.finance_delivery_orders(invoice_number);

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
