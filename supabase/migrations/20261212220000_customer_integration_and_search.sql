-- Migration: Customer Database Integration (customer_address, customer_id FK on finance_invoices/quotations, Search Indexes & Upsert RPC)
-- Date: 2026-12-12

-- 1. Ensure saved_customers has company & full address columns
ALTER TABLE public.saved_customers
  ADD COLUMN IF NOT EXISTS nama_perusahaan TEXT,
  ADD COLUMN IF NOT EXISTS customer_address TEXT;

-- Indexes for fast autocomplete search by name, company, and phone
CREATE INDEX IF NOT EXISTS idx_saved_customers_name_lower
  ON public.saved_customers (lower(customer_name));

CREATE INDEX IF NOT EXISTS idx_saved_customers_company_lower
  ON public.saved_customers (lower(COALESCE(nama_perusahaan, '')));

CREATE INDEX IF NOT EXISTS idx_saved_customers_phone
  ON public.saved_customers (customer_phone);

CREATE INDEX IF NOT EXISTS idx_saved_customers_phone_digits
  ON public.saved_customers (regexp_replace(customer_phone, '[^0-9]', '', 'g'));

-- 2. Add nullable customer_id FK to finance_invoices & finance_quotations
ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.saved_customers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_finance_invoices_customer_id
  ON public.finance_invoices (customer_id);

ALTER TABLE public.finance_quotations
  ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.saved_customers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_finance_quotations_customer_id
  ON public.finance_quotations (customer_id);

-- 3. Fast Customer Search RPC (equivalent to GET /api/customers/search?q=...)
CREATE OR REPLACE FUNCTION public.search_customers(
  p_query TEXT,
  p_limit INT DEFAULT 15
)
RETURNS SETOF public.saved_customers
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_q TEXT := btrim(COALESCE(p_query, ''));
  v_digits TEXT := regexp_replace(v_q, '[^0-9]', '', 'g');
  v_norm_digits TEXT;
BEGIN
  IF length(v_q) < 2 THEN
    RETURN;
  END IF;

  IF v_digits LIKE '62%' AND length(v_digits) > 2 THEN
    v_norm_digits := '0' || substring(v_digits from 3);
  ELSE
    v_norm_digits := v_digits;
  END IF;

  RETURN QUERY
  SELECT sc.*
  FROM public.saved_customers sc
  WHERE sc.customer_name ILIKE '%' || v_q || '%'
     OR COALESCE(sc.nama_perusahaan, '') ILIKE '%' || v_q || '%'
     OR sc.customer_phone ILIKE '%' || v_q || '%'
     OR (
       length(v_norm_digits) >= 3 AND (
         regexp_replace(sc.customer_phone, '[^0-9]', '', 'g') LIKE '%' || v_digits || '%'
         OR regexp_replace(sc.customer_phone, '[^0-9]', '', 'g') LIKE '%' || v_norm_digits || '%'
       )
     )
  ORDER BY sc.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 15), 50));
END;
$$;

GRANT EXECUTE ON FUNCTION public.search_customers(TEXT, INT) TO authenticated;

-- 4. Smart Anti-Duplicate Upsert RPC for saved_customers
CREATE OR REPLACE FUNCTION public.upsert_saved_customer(
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_nama_perusahaan TEXT DEFAULT NULL,
  p_customer_address TEXT DEFAULT NULL,
  p_customer_email TEXT DEFAULT NULL,
  p_created_by UUID DEFAULT NULL
)
RETURNS public.saved_customers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT := btrim(COALESCE(p_customer_name, ''));
  v_phone TEXT := btrim(COALESCE(p_customer_phone, ''));
  v_company TEXT := NULLIF(btrim(COALESCE(p_nama_perusahaan, '')), '');
  v_address TEXT := NULLIF(btrim(COALESCE(p_customer_address, '')), '');
  v_email TEXT := NULLIF(btrim(COALESCE(p_customer_email, '')), '');
  v_digits TEXT := regexp_replace(v_phone, '[^0-9]', '', 'g');
  v_norm_digits TEXT;
  v_existing public.saved_customers%ROWTYPE;
  v_actor UUID := COALESCE(p_created_by, auth.uid());
BEGIN
  -- Walk-in exclusion: require phone and non-anonymous identity
  IF v_phone = '' OR length(v_digits) < 4 THEN
    RETURN NULL;
  END IF;

  IF lower(v_name) IN ('', 'umum', 'pelanggan umum', 'pelanggan tunai', 'walk-in', 'cash') AND v_company IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_digits LIKE '62%' AND length(v_digits) > 2 THEN
    v_norm_digits := '0' || substring(v_digits from 3);
  ELSE
    v_norm_digits := v_digits;
  END IF;

  SELECT * INTO v_existing
  FROM public.saved_customers sc
  WHERE regexp_replace(sc.customer_phone, '[^0-9]', '', 'g') = v_digits
     OR (
       CASE
         WHEN regexp_replace(sc.customer_phone, '[^0-9]', '', 'g') LIKE '62%'
         THEN '0' || substring(regexp_replace(sc.customer_phone, '[^0-9]', '', 'g') from 3)
         ELSE regexp_replace(sc.customer_phone, '[^0-9]', '', 'g')
       END
     ) = v_norm_digits
  ORDER BY sc.created_at ASC
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.saved_customers
    SET
      customer_address = COALESCE(NULLIF(btrim(COALESCE(customer_address, '')), ''), v_address),
      nama_perusahaan = COALESCE(NULLIF(btrim(COALESCE(nama_perusahaan, '')), ''), v_company),
      customer_email = COALESCE(NULLIF(btrim(COALESCE(customer_email, '')), ''), v_email)
    WHERE id = v_existing.id
    RETURNING * INTO v_existing;
    RETURN v_existing;
  END IF;

  INSERT INTO public.saved_customers (
    customer_name,
    customer_phone,
    nama_perusahaan,
    customer_address,
    customer_email,
    created_by
  )
  VALUES (
    CASE WHEN v_name = '' THEN COALESCE(v_company, 'Pelanggan') ELSE v_name END,
    v_phone,
    v_company,
    v_address,
    v_email,
    v_actor
  )
  RETURNING * INTO v_existing;

  RETURN v_existing;
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_saved_customer(TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated;

-- 5. Ensure Realtime publication for saved_customers
ALTER TABLE public.saved_customers REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'saved_customers'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.saved_customers;
  END IF;
END $$;
