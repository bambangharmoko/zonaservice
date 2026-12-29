-- Seed default Owner (superadmin) account.
-- Email: 08harismu@gmail.com
-- Password: SuperSecret2027!!  (change after first login)
-- Idempotent: re-running ensures the account exists, is approved, and has the owner role.

INSERT INTO public.users (id, email, username, password_hash, email_confirmed_at, raw_user_meta_data)
VALUES (
  '00000000-0000-4000-8000-000000000001'::uuid,
  '08harismu@gmail.com',
  'superadmin',
  '$2b$10$rUpBtnI0rWeuqjU.UeBbm.wZlMXNATHos1/DD4bEEAzZmNzUs9g7i',
  NOW(),
  '{"full_name":"Super Admin","username":"superadmin"}'::jsonb
)
ON CONFLICT (email) DO UPDATE
SET
  password_hash = EXCLUDED.password_hash,
  username = COALESCE(public.users.username, EXCLUDED.username),
  email_confirmed_at = COALESCE(public.users.email_confirmed_at, NOW()),
  raw_user_meta_data = COALESCE(public.users.raw_user_meta_data, EXCLUDED.raw_user_meta_data),
  updated_at = NOW();

INSERT INTO public.profiles (id, full_name, email, is_approved, requested_role, username)
SELECT id, 'Super Admin', email, TRUE, 'owner'::public.app_role, COALESCE(username, 'superadmin')
FROM public.users
WHERE email = '08harismu@gmail.com'
ON CONFLICT (id) DO UPDATE
SET
  full_name = EXCLUDED.full_name,
  email = EXCLUDED.email,
  is_approved = TRUE,
  requested_role = 'owner'::public.app_role,
  username = COALESCE(public.profiles.username, EXCLUDED.username),
  updated_at = NOW();

DELETE FROM public.user_roles
WHERE user_id = (SELECT id FROM public.users WHERE email = '08harismu@gmail.com');

INSERT INTO public.user_roles (user_id, role)
SELECT id, 'owner'::public.app_role
FROM public.users
WHERE email = '08harismu@gmail.com'
ON CONFLICT (user_id, role) DO NOTHING;
