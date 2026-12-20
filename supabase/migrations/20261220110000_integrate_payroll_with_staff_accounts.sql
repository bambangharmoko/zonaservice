-- Migration: Auto-Integrate Master Data Karyawan (finance_employees) with Staff Accounts (profiles & user_roles)
-- Date: 2026-12-20

-- 1. Extend finance_employees with user_id linkage, email, participation toggle, and setup status
ALTER TABLE public.finance_employees
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS ikut_penggajian BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS salary_configured BOOLEAN NOT NULL DEFAULT false;

-- Mark pre-existing rows with configured rates as salary_configured = true
UPDATE public.finance_employees
SET salary_configured = true
WHERE salary_configured = false
  AND (
    COALESCE(gaji_pokok, 0) > 0
    OR COALESCE(tarif_lembur_per_jam, 0) > 0
    OR COALESCE(potongan_izin_per_hari, 0) > 0
    OR COALESCE(potongan_mangkir_per_hari, 0) > 0
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'finance_employees_user_id_unique'
      AND conrelid = 'public.finance_employees'::regclass
  ) THEN
    ALTER TABLE public.finance_employees
      ADD CONSTRAINT finance_employees_user_id_unique UNIQUE (user_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_finance_employees_ikut_penggajian
  ON public.finance_employees (ikut_penggajian, is_active);

-- 2. Extend finance_payroll_entries with optional expense_id foreign key reference
ALTER TABLE public.finance_payroll_entries
  ADD COLUMN IF NOT EXISTS expense_id UUID REFERENCES public.finance_expenses(id) ON DELETE SET NULL;

-- 3. Role -> Posisi mapper & Auto-Sync helper
CREATE OR REPLACE FUNCTION public.map_role_to_payroll_position(p_role TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  CASE lower(COALESCE(trim(p_role), ''))
    WHEN 'owner' THEN RETURN 'Owner';
    WHEN 'finance' THEN RETURN 'Finance';
    WHEN 'admin' THEN RETURN 'Admin';
    WHEN 'technician' THEN RETURN 'Teknisi';
    ELSE RETURN 'Staf';
  END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_next_employee_code()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_max_num INT := 0;
  v_candidate TEXT;
BEGIN
  SELECT COALESCE(
    MAX(
      CASE
        WHEN kode_karyawan ~* '^EMP[-_]?[0-9]+$'
          THEN NULLIF(regexp_replace(kode_karyawan, '[^0-9]', '', 'g'), '')::INT
        ELSE 0
      END
    ),
    0
  )
  INTO v_max_num
  FROM public.finance_employees;

  LOOP
    v_max_num := v_max_num + 1;
    v_candidate := 'EMP-' || lpad(v_max_num::TEXT, 3, '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.finance_employees WHERE lower(kode_karyawan) = lower(v_candidate)
    );
  END LOOP;

  RETURN v_candidate;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_staff_account_to_payroll(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_full_name TEXT;
  v_email TEXT;
  v_is_approved BOOLEAN;
  v_role TEXT;
  v_posisi TEXT;
  v_new_code TEXT;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  SELECT
    p.full_name,
    p.email,
    COALESCE(p.is_approved, false),
    COALESCE(ur.role::TEXT, p.requested_role::TEXT, 'pending')
  INTO v_full_name, v_email, v_is_approved, v_role
  FROM public.profiles p
  LEFT JOIN public.user_roles ur ON ur.user_id = p.id
  WHERE p.id = p_user_id
  LIMIT 1;

  -- Account was deleted or does not exist anymore -> deactivate linked employee without deleting payroll history
  IF NOT FOUND THEN
    UPDATE public.finance_employees
    SET is_active = false,
        updated_at = now()
    WHERE user_id = p_user_id;
    RETURN;
  END IF;

  IF v_is_approved = true AND lower(v_role) IN ('owner', 'admin', 'finance', 'technician') THEN
    v_posisi := public.map_role_to_payroll_position(v_role);

    IF EXISTS (SELECT 1 FROM public.finance_employees WHERE user_id = p_user_id) THEN
      UPDATE public.finance_employees
      SET nama = COALESCE(NULLIF(trim(v_full_name), ''), email, 'Staf ZONTRA'),
          email = v_email,
          posisi = v_posisi,
          is_active = true,
          updated_at = now()
      WHERE user_id = p_user_id;
    ELSE
      v_new_code := public.generate_next_employee_code();
      INSERT INTO public.finance_employees (
        user_id,
        kode_karyawan,
        nama,
        email,
        posisi,
        gaji_pokok,
        tarif_lembur_per_jam,
        potongan_izin_per_hari,
        potongan_mangkir_per_hari,
        metode_pembayaran,
        ikut_penggajian,
        salary_configured,
        is_active
      )
      VALUES (
        p_user_id,
        v_new_code,
        COALESCE(NULLIF(trim(v_full_name), ''), v_email, 'Staf ZONTRA'),
        v_email,
        v_posisi,
        0,
        0,
        0,
        0,
        'Transfer Bank',
        true,
        false,
        true
      )
      ON CONFLICT (user_id) DO UPDATE
      SET nama = EXCLUDED.nama,
          email = EXCLUDED.email,
          posisi = EXCLUDED.posisi,
          is_active = true,
          updated_at = now();
    END IF;
  ELSE
    -- Unapproved or pending account: deactivate if previously linked
    UPDATE public.finance_employees
    SET is_active = false,
        updated_at = now()
    WHERE user_id = p_user_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_sync_profile_to_payroll()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.finance_employees
    SET is_active = false,
        updated_at = now()
    WHERE user_id = OLD.id;
    RETURN OLD;
  END IF;

  PERFORM public.sync_staff_account_to_payroll(NEW.id);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_sync_role_to_payroll()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM public.sync_staff_account_to_payroll(COALESCE(NEW.user_id, OLD.user_id));
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_sync_payroll ON public.profiles;
CREATE TRIGGER trg_profiles_sync_payroll
  AFTER INSERT OR UPDATE OF full_name, email, is_approved, requested_role OR DELETE
  ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_profile_to_payroll();

DROP TRIGGER IF EXISTS trg_user_roles_sync_payroll ON public.user_roles;
CREATE TRIGGER trg_user_roles_sync_payroll
  AFTER INSERT OR UPDATE OF role OR DELETE
  ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sync_role_to_payroll();

-- 4. Automatic Backfill for all existing approved staff accounts
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT p.id
    FROM public.profiles p
    LEFT JOIN public.user_roles ur ON ur.user_id = p.id
    WHERE COALESCE(p.is_approved, false) = true
      AND lower(COALESCE(ur.role::TEXT, p.requested_role::TEXT, 'pending')) IN ('owner', 'admin', 'finance', 'technician')
    ORDER BY p.created_at ASC
  LOOP
    PERFORM public.sync_staff_account_to_payroll(r.id);
  END LOOP;
END $$;
