-- Migration: Authoritative Cloud Sync RPC, Grants, RLS Hardening, and Realtime for Payroll & Expenses
-- Date: 2026-12-20

-- 1. Ensure finance_employees and finance_payroll_entries tables & columns exist idempotently
CREATE TABLE IF NOT EXISTS public.finance_employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  kode_karyawan TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  email TEXT,
  posisi TEXT NOT NULL DEFAULT 'Staf',
  gaji_pokok NUMERIC(15,2) NOT NULL DEFAULT 0,
  tarif_lembur_per_jam NUMERIC(15,2) NOT NULL DEFAULT 0,
  potongan_izin_per_hari NUMERIC(15,2) NOT NULL DEFAULT 0,
  potongan_mangkir_per_hari NUMERIC(15,2) NOT NULL DEFAULT 0,
  metode_pembayaran TEXT NOT NULL DEFAULT 'Transfer Bank',
  info_rekening TEXT,
  ikut_penggajian BOOLEAN NOT NULL DEFAULT true,
  salary_configured BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.finance_employees
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS ikut_penggajian BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS salary_configured BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'finance_employees_user_id_unique'
      AND conrelid = 'public.finance_employees'::regclass
  ) THEN
    ALTER TABLE public.finance_employees
      ADD CONSTRAINT finance_employees_user_id_unique UNIQUE (user_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.finance_payroll_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES public.finance_employees(id) ON DELETE RESTRICT,
  kode_karyawan TEXT NOT NULL,
  nama_karyawan TEXT NOT NULL,
  posisi TEXT NOT NULL DEFAULT 'Staf',
  periode_bulan TEXT NOT NULL CHECK (periode_bulan ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  gaji_pokok NUMERIC(15,2) NOT NULL DEFAULT 0,
  jam_lembur NUMERIC(10,2) NOT NULL DEFAULT 0,
  tarif_lembur_per_jam NUMERIC(15,2) NOT NULL DEFAULT 0,
  total_lembur NUMERIC(15,2) NOT NULL DEFAULT 0,
  tunjangan_bonus NUMERIC(15,2) NOT NULL DEFAULT 0,
  hari_izin NUMERIC(10,2) NOT NULL DEFAULT 0,
  tarif_potongan_izin NUMERIC(15,2) NOT NULL DEFAULT 0,
  total_potongan_izin NUMERIC(15,2) NOT NULL DEFAULT 0,
  hari_mangkir NUMERIC(10,2) NOT NULL DEFAULT 0,
  tarif_potongan_mangkir NUMERIC(15,2) NOT NULL DEFAULT 0,
  total_potongan_mangkir NUMERIC(15,2) NOT NULL DEFAULT 0,
  potongan_lainnya NUMERIC(15,2) NOT NULL DEFAULT 0,
  total_penerimaan NUMERIC(15,2) NOT NULL DEFAULT 0,
  total_potongan NUMERIC(15,2) NOT NULL DEFAULT 0,
  total_gaji_bersih NUMERIC(15,2) NOT NULL DEFAULT 0,
  metode_pembayaran TEXT NOT NULL DEFAULT 'Transfer Bank',
  info_rekening TEXT,
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Final', 'Dibayar')),
  tanggal_bayar DATE,
  import_scenario TEXT DEFAULT 'manual',
  expense_id UUID REFERENCES public.finance_expenses(id) ON DELETE SET NULL,
  catatan TEXT,
  has_discrepancy BOOLEAN NOT NULL DEFAULT false,
  discrepancy_note TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT finance_payroll_entries_employee_period_unique UNIQUE (employee_id, periode_bulan)
);

-- 2. Explicit grants for authenticated role
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.finance_employees TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.finance_payroll_entries TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.finance_expenses TO authenticated;

-- 3. Authoritative RLS helper + strict Owner & Finance policies
CREATE OR REPLACE FUNCTION public.is_finance_or_owner(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = _user_id
      AND ur.role IN ('owner'::app_role, 'finance'::app_role)
      AND p.is_approved = true
  )
$$;

ALTER TABLE public.finance_employees ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow finance and owner to manage finance_employees" ON public.finance_employees;
CREATE POLICY "Allow finance and owner to manage finance_employees"
  ON public.finance_employees FOR ALL TO authenticated
  USING (public.is_finance_or_owner(auth.uid()))
  WITH CHECK (public.is_finance_or_owner(auth.uid()));

ALTER TABLE public.finance_payroll_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow finance and owner to manage finance_payroll_entries" ON public.finance_payroll_entries;
CREATE POLICY "Allow finance and owner to manage finance_payroll_entries"
  ON public.finance_payroll_entries FOR ALL TO authenticated
  USING (public.is_finance_or_owner(auth.uid()))
  WITH CHECK (public.is_finance_or_owner(auth.uid()));

-- 4. Server-side RPC to atomically sync staff accounts -> finance_employees & return authoritative rows
-- Works cleanly for BOTH Owner and Finance even when profiles/user_roles SELECT is restricted by RLS
CREATE OR REPLACE FUNCTION public.sync_and_list_finance_employees()
RETURNS SETOF public.finance_employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r RECORD;
BEGIN
  IF NOT public.is_finance_or_owner(auth.uid()) THEN
    RAISE EXCEPTION 'Akses ditolak: Hanya role Owner atau Finance yang terverifikasi.'
      USING ERRCODE = '42501';
  END IF;

  FOR r IN
    SELECT p.id
    FROM public.profiles p
    LEFT JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE COALESCE(p.is_approved, false) = true
      AND lower(COALESCE(ur.role::TEXT, p.requested_role::TEXT, 'pending'))
          IN ('owner', 'admin', 'finance', 'technician')
    ORDER BY p.created_at ASC
  LOOP
    PERFORM public.sync_staff_account_to_payroll(r.id);
  END LOOP;

  RETURN QUERY
    SELECT *
    FROM public.finance_employees
    ORDER BY kode_karyawan ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_and_list_finance_employees() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_and_list_finance_employees() TO authenticated;

-- 5. Ensure Realtime publication covers finance_employees, finance_payroll_entries & finance_expenses
DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY['finance_employees', 'finance_payroll_entries', 'finance_expenses'];
BEGIN
  FOREACH v_table IN ARRAY v_tables
  LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = v_table
    ) THEN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', v_table);
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END IF;
  END LOOP;
END $$;
