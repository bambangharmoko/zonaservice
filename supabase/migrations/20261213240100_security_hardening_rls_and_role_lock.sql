-- Migration Part 2: Deep Security Hardening — Public Signup Role Lock, Anti-Privilege Escalation,
-- Customer Isolation, Complete RLS Enforcement, Storage MIME Lock, & Owner Promotion RPC
-- Run AFTER 20261213240000_add_pending_customer_enum.sql
-- Date: 2026-12-13

-- 1. Ensure customer_phone column exists on profiles for strict customer ticket isolation
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS customer_phone TEXT;

-- 2. Lock default role on new public signups (ALWAYS ignore client role/requested_role metadata)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_account_type TEXT := lower(btrim(COALESCE(NEW.raw_user_meta_data->>'account_type', '')));
  v_default_role public.app_role;
  v_clean_phone TEXT;
BEGIN
  -- Security Hardening: Public registration can ONLY create 'customer' or 'pending'.
  -- Client metadata attempting to pass 'owner', 'admin', 'finance', or 'technician' is strictly ignored.
  IF v_account_type = 'customer' THEN
    v_default_role := 'customer'::public.app_role;
  ELSE
    v_default_role := 'pending'::public.app_role;
  END IF;

  v_clean_phone := NULLIF(regexp_replace(COALESCE(NEW.raw_user_meta_data->>'phone', ''), '\D', '', 'g'), '');

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    requested_role,
    is_approved,
    username,
    customer_phone
  )
  VALUES (
    NEW.id,
    COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''), NEW.email),
    lower(btrim(NEW.email)),
    v_default_role,
    CASE WHEN v_default_role = 'customer'::public.app_role THEN TRUE ELSE FALSE END,
    NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'username', '')), ''),
    v_clean_phone
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, v_default_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- 3. Update is_staff() to require BOTH approved profile AND active staff role (excluding 'pending' & 'customer')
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

REVOKE ALL ON FUNCTION public.is_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff(uuid) TO authenticated;

-- 4. Anti-Privilege-Escalation Triggers on public.profiles & public.user_roles
CREATE OR REPLACE FUNCTION public.protect_profile_security_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_db_role TEXT := current_setting('role', true);
  v_is_verified_owner BOOLEAN := false;
BEGIN
  -- Allow trusted backend/service_role or internal SECURITY DEFINER triggers
  IF v_db_role = 'service_role' OR pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF v_uid IS NOT NULL THEN
    v_is_verified_owner :=
      public.has_role(v_uid, 'owner'::public.app_role)
      AND public.is_approved(v_uid);
  END IF;

  -- Block self-approval or requested_role tampering by non-Owner users
  IF NOT v_is_verified_owner THEN
    IF NEW.is_approved IS DISTINCT FROM OLD.is_approved
       OR NEW.requested_role IS DISTINCT FROM OLD.requested_role THEN
      RAISE EXCEPTION 'Forbidden: Only verified Owner can modify role or approval status.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_protect_profile_security_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_security_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_security_columns();

REVOKE ALL ON FUNCTION public.protect_profile_security_columns() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.protect_user_roles_mutations()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_db_role TEXT := current_setting('role', true);
  v_is_verified_owner BOOLEAN := false;
BEGIN
  IF v_db_role = 'service_role' OR pg_trigger_depth() > 1 THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF v_uid IS NOT NULL THEN
    v_is_verified_owner :=
      public.has_role(v_uid, 'owner'::public.app_role)
      AND public.is_approved(v_uid);
  END IF;

  IF NOT v_is_verified_owner THEN
    RAISE EXCEPTION 'Forbidden: Only verified Owner can modify user roles.'
      USING ERRCODE = '42501';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$function$;

DROP TRIGGER IF EXISTS trg_protect_user_roles_mutations ON public.user_roles;
CREATE TRIGGER trg_protect_user_roles_mutations
  BEFORE INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_user_roles_mutations();

REVOKE ALL ON FUNCTION public.protect_user_roles_mutations() FROM PUBLIC, anon, authenticated;

-- Tighten RLS policies on profiles & user_roles
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS "Owner can update any profile" ON public.profiles;
CREATE POLICY "Owner can update any profile"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) AND public.is_approved(auth.uid()))
  WITH CHECK (public.has_role(auth.uid(), 'owner'::public.app_role) AND public.is_approved(auth.uid()));

DROP POLICY IF EXISTS "Owner can insert roles" ON public.user_roles;
CREATE POLICY "Owner can insert roles"
  ON public.user_roles FOR INSERT
  TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'owner'::public.app_role) AND public.is_approved(auth.uid()));

DROP POLICY IF EXISTS "Owner can update roles" ON public.user_roles;
CREATE POLICY "Owner can update roles"
  ON public.user_roles FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) AND public.is_approved(auth.uid()))
  WITH CHECK (public.has_role(auth.uid(), 'owner'::public.app_role) AND public.is_approved(auth.uid()));

DROP POLICY IF EXISTS "Owner can delete roles" ON public.user_roles;
CREATE POLICY "Owner can delete roles"
  ON public.user_roles FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) AND public.is_approved(auth.uid()));

-- 5. Verified Owner-Only Role Promotion / Approval RPC
CREATE OR REPLACE FUNCTION public.owner_promote_user_role(
  _target_user_id UUID,
  _new_role public.app_role,
  _approve BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_owner_count INTEGER;
  v_target_was_owner BOOLEAN := false;
BEGIN
  IF v_uid IS NULL
     OR NOT public.has_role(v_uid, 'owner'::public.app_role)
     OR NOT public.is_approved(v_uid) THEN
    RAISE EXCEPTION 'Akses ditolak: Hanya Owner terverifikasi yang dapat mengubah role pengguna.'
      USING ERRCODE = '42501';
  END IF;

  IF _target_user_id IS NULL THEN
    RAISE EXCEPTION 'Target user ID tidak valid.' USING ERRCODE = '22023';
  END IF;

  IF _target_user_id = v_uid AND (_approve = false OR _new_role <> 'owner'::public.app_role) THEN
    RAISE EXCEPTION 'Owner tidak dapat mencabut hak akses akun sendiri.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _target_user_id AND role = 'owner'::public.app_role
  ) INTO v_target_was_owner;

  IF v_target_was_owner AND (_new_role <> 'owner'::public.app_role OR _approve = false) THEN
    SELECT COUNT(*) INTO v_owner_count
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.role = 'owner'::public.app_role AND p.is_approved = true;

    IF v_owner_count <= 1 THEN
      RAISE EXCEPTION 'Tidak dapat menurunkan atau mencabut Owner terakhir di sistem.' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.profiles
  SET
    is_approved = _approve,
    requested_role = _new_role,
    updated_at = NOW()
  WHERE id = _target_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil pengguna tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  DELETE FROM public.user_roles WHERE user_id = _target_user_id;

  IF _approve THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (_target_user_id, _new_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  ELSE
    INSERT INTO public.user_roles (user_id, role)
    VALUES (_target_user_id, 'pending'::public.app_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', _target_user_id,
    'role', _new_role,
    'is_approved', _approve
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.owner_promote_user_role(UUID, public.app_role, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_promote_user_role(UUID, public.app_role, BOOLEAN) TO authenticated;

-- 6. Tighten finance_settings SELECT (block customer/pending from internal finance settings)
DROP POLICY IF EXISTS "Allow authenticated to read finance_settings" ON public.finance_settings;
DROP POLICY IF EXISTS "Allow staff to read finance_settings" ON public.finance_settings;
CREATE POLICY "Allow staff to read finance_settings"
  ON public.finance_settings FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()) AND public.is_approved(auth.uid()));

-- 7. Strict Customer Isolation on service_orders, service_updates, and service_photos
-- Customers can ONLY read their own tickets (matched by verified email or registered phone).
DROP POLICY IF EXISTS "Customers can view own orders" ON public.service_orders;
CREATE POLICY "Customers can view own orders"
  ON public.service_orders FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.has_role(auth.uid(), 'customer'::public.app_role)
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND (
          (NULLIF(btrim(COALESCE(customer_email, '')), '') IS NOT NULL
           AND lower(btrim(customer_email)) = lower(btrim(p.email)))
          OR (
            NULLIF(regexp_replace(COALESCE(p.customer_phone, ''), '\D', '', 'g'), '') IS NOT NULL
            AND regexp_replace(COALESCE(customer_phone, ''), '\D', '', 'g') =
                regexp_replace(p.customer_phone, '\D', '', 'g')
          )
        )
    )
  );

DROP POLICY IF EXISTS "Customers can view own updates" ON public.service_updates;
CREATE POLICY "Customers can view own updates"
  ON public.service_updates FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'customer'::public.app_role)
    AND EXISTS (
      SELECT 1 FROM public.service_orders so
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE so.id = service_updates.order_id
        AND so.deleted_at IS NULL
        AND (
          (NULLIF(btrim(COALESCE(so.customer_email, '')), '') IS NOT NULL
           AND lower(btrim(so.customer_email)) = lower(btrim(p.email)))
          OR (
            NULLIF(regexp_replace(COALESCE(p.customer_phone, ''), '\D', '', 'g'), '') IS NOT NULL
            AND regexp_replace(COALESCE(so.customer_phone, ''), '\D', '', 'g') =
                regexp_replace(p.customer_phone, '\D', '', 'g')
          )
        )
    )
  );

DROP POLICY IF EXISTS "Customers can view own photos" ON public.service_photos;
CREATE POLICY "Customers can view own photos"
  ON public.service_photos FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'customer'::public.app_role)
    AND EXISTS (
      SELECT 1 FROM public.service_orders so
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE so.id = service_photos.order_id
        AND so.deleted_at IS NULL
        AND (
          (NULLIF(btrim(COALESCE(so.customer_email, '')), '') IS NOT NULL
           AND lower(btrim(so.customer_email)) = lower(btrim(p.email)))
          OR (
            NULLIF(regexp_replace(COALESCE(p.customer_phone, ''), '\D', '', 'g'), '') IS NOT NULL
            AND regexp_replace(COALESCE(so.customer_phone, ''), '\D', '', 'g') =
                regexp_replace(p.customer_phone, '\D', '', 'g')
          )
        )
    )
  );

-- 8. Harden Storage Buckets ('unit-photos' & 'ads-banners') — Strictly block .svg, .html, .js, .exe (JPEG/PNG/WEBP <= 5MB only)
UPDATE storage.buckets
SET
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id IN ('unit-photos', 'ads-banners');

-- Prevent browser clients from directly overwriting server config files inside unit-photos/config/*
DROP POLICY IF EXISTS "Staff can upload unit photos" ON storage.objects;
CREATE POLICY "Staff can upload unit photos"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'unit-photos'
    AND (storage.foldername(name))[1] <> 'config'
    AND public.is_staff(auth.uid())
    AND public.is_approved(auth.uid())
  );

DROP POLICY IF EXISTS "Staff can update unit photos" ON storage.objects;
CREATE POLICY "Staff can update unit photos"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'unit-photos'
    AND (storage.foldername(name))[1] <> 'config'
    AND public.is_staff(auth.uid())
    AND public.is_approved(auth.uid())
  );

DROP POLICY IF EXISTS "Staff can delete unit photos" ON storage.objects;
CREATE POLICY "Staff can delete unit photos"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'unit-photos'
    AND (storage.foldername(name))[1] <> 'config'
    AND public.is_staff(auth.uid())
    AND public.is_approved(auth.uid())
  );

-- 9. Guarantee ENABLE ROW LEVEL SECURITY across EVERY base table in public schema
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', rec.tablename);
  END LOOP;
END $$;
