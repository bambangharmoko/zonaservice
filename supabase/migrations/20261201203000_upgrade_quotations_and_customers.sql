-- Migration: Upgrade Quotations (Service & Goods), Customer Company Field, & Digital Signature Settings
-- Date: 2026-12-01

-- 1. Add nama_perusahaan column to saved_customers
ALTER TABLE public.saved_customers
  ADD COLUMN IF NOT EXISTS nama_perusahaan TEXT;

-- 2. Extend finance_quotations to support both 'service' and 'goods' (retail/bulk) quotations
ALTER TABLE public.finance_quotations
  ADD COLUMN IF NOT EXISTS quotation_type TEXT NOT NULL DEFAULT 'service',
  ADD COLUMN IF NOT EXISTS digital_signature_url TEXT,
  ADD COLUMN IF NOT EXISTS signer_name TEXT;

ALTER TABLE public.finance_quotations
  ALTER COLUMN ticket_number DROP NOT NULL,
  ALTER COLUMN device_info DROP NOT NULL;

-- 3. Extend finance_quotation_items with product_id, unit, and item_discount
ALTER TABLE public.finance_quotation_items
  ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES public.finance_products(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT 'Pcs',
  ADD COLUMN IF NOT EXISTS item_discount NUMERIC(15,2) NOT NULL DEFAULT 0;

-- 4. Create finance_settings table for Digital Signature & Payment Bank Details
CREATE TABLE IF NOT EXISTS public.finance_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  digital_signature_url TEXT,
  signer_name TEXT NOT NULL DEFAULT 'Bambang Harmoko',
  signer_title TEXT NOT NULL DEFAULT 'Finance / Owner',
  bank_name TEXT NOT NULL DEFAULT 'BCA',
  bank_account_number TEXT NOT NULL DEFAULT '781-562-6567',
  bank_account_holder TEXT NOT NULL DEFAULT 'Bambang Harmoko',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id)
);

ALTER TABLE public.finance_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated to read finance_settings" ON public.finance_settings;
CREATE POLICY "Allow authenticated to read finance_settings"
  ON public.finance_settings FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow staff to manage finance_settings" ON public.finance_settings;
CREATE POLICY "Allow staff to manage finance_settings"
  ON public.finance_settings FOR ALL TO authenticated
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

INSERT INTO public.finance_settings (id, signer_name, signer_title, bank_name, bank_account_number, bank_account_holder)
VALUES ('default', 'Bambang Harmoko', 'Finance', 'BCA', '781-562-6567', 'Bambang Harmoko')
ON CONFLICT (id) DO NOTHING;
