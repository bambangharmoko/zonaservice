-- Migration: Add Payroll Module (finance_employees, finance_payroll_entries) & Cross-Module Import/Sync Deduplication
-- Date: 2026-12-20

-- 1. Table: finance_employees (Master Data Karyawan)
CREATE TABLE IF NOT EXISTS public.finance_employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode_karyawan TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  posisi TEXT NOT NULL DEFAULT 'Staf',
  gaji_pokok NUMERIC(15,2) NOT NULL DEFAULT 0,
  tarif_lembur_per_jam NUMERIC(15,2) NOT NULL DEFAULT 0,
  potongan_izin_per_hari NUMERIC(15,2) NOT NULL DEFAULT 0,
  potongan_mangkir_per_hari NUMERIC(15,2) NOT NULL DEFAULT 0,
  metode_pembayaran TEXT NOT NULL DEFAULT 'Transfer Bank',
  info_rekening TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_finance_employees_active ON public.finance_employees (is_active);
CREATE INDEX IF NOT EXISTS idx_finance_employees_posisi ON public.finance_employees (posisi);

ALTER TABLE public.finance_employees ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow finance and owner to manage finance_employees" ON public.finance_employees;
CREATE POLICY "Allow finance and owner to manage finance_employees"
  ON public.finance_employees FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND ur.role IN ('owner'::app_role, 'finance'::app_role)
        AND p.is_approved = true
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND ur.role IN ('owner'::app_role, 'finance'::app_role)
        AND p.is_approved = true
    )
  );

-- 2. Table: finance_payroll_entries (Transaksi Penggajian Bulanan)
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
  catatan TEXT,
  has_discrepancy BOOLEAN NOT NULL DEFAULT false,
  discrepancy_note TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT finance_payroll_entries_employee_period_unique UNIQUE (employee_id, periode_bulan)
);

CREATE INDEX IF NOT EXISTS idx_finance_payroll_entries_periode ON public.finance_payroll_entries (periode_bulan);
CREATE INDEX IF NOT EXISTS idx_finance_payroll_entries_status ON public.finance_payroll_entries (status);

ALTER TABLE public.finance_payroll_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow finance and owner to manage finance_payroll_entries" ON public.finance_payroll_entries;
CREATE POLICY "Allow finance and owner to manage finance_payroll_entries"
  ON public.finance_payroll_entries FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND ur.role IN ('owner'::app_role, 'finance'::app_role)
        AND p.is_approved = true
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_roles ur
      JOIN public.profiles p ON p.id = ur.user_id
      WHERE ur.user_id = auth.uid()
        AND ur.role IN ('owner'::app_role, 'finance'::app_role)
        AND p.is_approved = true
    )
  );

-- 3. Extend finance_expenses & finance_invoices for cross-module sync & import anti-duplication
ALTER TABLE public.finance_expenses
  ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS source_ref_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_finance_expenses_source_ref_unique
  ON public.finance_expenses (source_type, source_ref_key)
  WHERE source_ref_key IS NOT NULL;

ALTER TABLE public.finance_invoices
  ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'pos',
  ADD COLUMN IF NOT EXISTS source_ref_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_finance_invoices_source_ref_unique
  ON public.finance_invoices (source_type, source_ref_key)
  WHERE source_ref_key IS NOT NULL;

-- 4. Enable Realtime replication on new Payroll tables idempotently
DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY['finance_employees', 'finance_payroll_entries'];
BEGIN
  FOREACH v_table IN ARRAY v_tables
  LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = v_table
    ) THEN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', v_table);

      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END IF;
  END LOOP;
END $$;
