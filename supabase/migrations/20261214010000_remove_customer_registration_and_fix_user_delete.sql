-- Migration: Remove Customer Account Registration Flow & Harden User Deletion FKs
-- Date: 2026-12-14

-- 1. Drop customer RLS policies (public tracking remains via get_public_order_by_ticket / get_public_orders_by_phone)
DROP POLICY IF EXISTS "Customers can view own orders" ON public.service_orders;
DROP POLICY IF EXISTS "Customers can view own updates" ON public.service_updates;
DROP POLICY IF EXISTS "Customers can view own photos" ON public.service_photos;

ALTER TABLE public.profiles
  DROP COLUMN IF EXISTS customer_phone;

-- 2. Lock ALL new public signups strictly to 'pending' (is_approved = FALSE).
-- Completely ignores any client-supplied role/requested_role/account_type metadata.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    requested_role,
    is_approved,
    username
  )
  VALUES (
    NEW.id,
    COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''), NEW.email),
    lower(btrim(NEW.email)),
    'pending'::public.app_role,
    FALSE,
    NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'username', '')), '')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'pending'::public.app_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- 3. Restrict owner_promote_user_role to staff roles (+ 'pending' on revoke), disallowing 'customer'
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

  IF _new_role NOT IN (
    'owner'::public.app_role,
    'admin'::public.app_role,
    'technician'::public.app_role,
    'finance'::public.app_role,
    'pending'::public.app_role
  ) THEN
    RAISE EXCEPTION 'Role tujuan tidak valid untuk akun internal.' USING ERRCODE = '22023';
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
