-- Migration: Fix Inventory RLS for All Approved Staff (Teknisi/Admin/Finance/Owner) & Ensure Warranty Sync Columns
-- Date: 2026-12-26

-- 1. Ensure helper functions exist and cover all approved staff roles
CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = _user_id
      AND ur.role IN (
        'owner'::public.app_role,
        'admin'::public.app_role,
        'technician'::public.app_role,
        'finance'::public.app_role
      )
      AND p.is_approved = true
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_finance_or_owner(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = _user_id
      AND ur.role IN ('owner'::public.app_role, 'finance'::public.app_role)
      AND p.is_approved = true
  )
$function$;

-- 2. Ensure required inventory & warranty columns exist
ALTER TABLE public.finance_products
  ADD COLUMN IF NOT EXISTS is_service BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT 'Pcs',
  ADD COLUMN IF NOT EXISTS min_stock INTEGER NOT NULL DEFAULT 0;

UPDATE public.finance_products
SET is_service = true
WHERE lower(btrim(COALESCE(category, ''))) = 'jasa'
  AND is_service = false;

ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS warranty_duration INTEGER,
  ADD COLUMN IF NOT EXISTS warranty_start_date TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS warranty_end_date TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS warranty_notes TEXT;

-- 3. Fix RLS on finance_products so Teknisi/Admin/Finance/Owner can read & create/update master stok & jasa items
ALTER TABLE public.finance_products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow finance and owner to manage finance_products" ON public.finance_products;
DROP POLICY IF EXISTS "Allow staff to read finance_products" ON public.finance_products;
DROP POLICY IF EXISTS "Staff can read finance_products" ON public.finance_products;
DROP POLICY IF EXISTS "Staff can insert finance_products" ON public.finance_products;
DROP POLICY IF EXISTS "Staff can update finance_products" ON public.finance_products;
DROP POLICY IF EXISTS "Finance and owner can delete finance_products" ON public.finance_products;

CREATE POLICY "Staff can read finance_products"
  ON public.finance_products
  FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "Staff can insert finance_products"
  ON public.finance_products
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff(auth.uid()));

CREATE POLICY "Staff can update finance_products"
  ON public.finance_products
  FOR UPDATE
  TO authenticated
  USING (public.is_staff(auth.uid()))
  WITH CHECK (public.is_staff(auth.uid()));

CREATE POLICY "Finance and owner can delete finance_products"
  ON public.finance_products
  FOR DELETE
  TO authenticated
  USING (public.is_finance_or_owner(auth.uid()));

-- 4. Fix RLS on finance_stock_logs so all approved staff can read & record stock movements
ALTER TABLE public.finance_stock_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow finance and owner to manage finance_stock_logs" ON public.finance_stock_logs;
DROP POLICY IF EXISTS "Allow staff to read finance_stock_logs" ON public.finance_stock_logs;
DROP POLICY IF EXISTS "Staff can read finance_stock_logs" ON public.finance_stock_logs;
DROP POLICY IF EXISTS "Staff can insert finance_stock_logs" ON public.finance_stock_logs;
DROP POLICY IF EXISTS "Finance and owner can update finance_stock_logs" ON public.finance_stock_logs;
DROP POLICY IF EXISTS "Finance and owner can delete finance_stock_logs" ON public.finance_stock_logs;

CREATE POLICY "Staff can read finance_stock_logs"
  ON public.finance_stock_logs
  FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "Staff can insert finance_stock_logs"
  ON public.finance_stock_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff(auth.uid()));

CREATE POLICY "Finance and owner can update finance_stock_logs"
  ON public.finance_stock_logs
  FOR UPDATE
  TO authenticated
  USING (public.is_finance_or_owner(auth.uid()))
  WITH CHECK (public.is_finance_or_owner(auth.uid()));

CREATE POLICY "Finance and owner can delete finance_stock_logs"
  ON public.finance_stock_logs
  FOR DELETE
  TO authenticated
  USING (public.is_finance_or_owner(auth.uid()));

-- 5. Ensure Realtime publication & replica identity for cross-device instant sync
ALTER TABLE public.finance_products REPLICA IDENTITY FULL;
ALTER TABLE public.finance_stock_logs REPLICA IDENTITY FULL;
ALTER TABLE public.finance_invoices REPLICA IDENTITY FULL;

DO $$
DECLARE
  t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['finance_products', 'finance_stock_logs', 'finance_invoices', 'service_orders']
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = t
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;
