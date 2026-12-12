-- Migration: Push Notification Token Role Binding, Deep-Link URL, & Stale Token Cleanup
-- Date: 2026-12-13

-- 1. Bind staff push tokens to active_role + last_seen_at for account/role switch hygiene
ALTER TABLE public.staff_push_tokens
  ADD COLUMN IF NOT EXISTS active_role TEXT,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_staff_push_tokens_user_role_active
  ON public.staff_push_tokens (user_id, is_active, active_role);

-- Backfill active_role for existing rows from user_roles (owner > admin > finance > technician)
UPDATE public.staff_push_tokens spt
SET active_role = COALESCE(
  (
    SELECT ur.role::text
    FROM public.user_roles ur
    WHERE ur.user_id = spt.user_id
    ORDER BY CASE ur.role::text
      WHEN 'owner' THEN 1
      WHEN 'admin' THEN 2
      WHEN 'finance' THEN 3
      WHEN 'technician' THEN 4
      ELSE 5
    END
    LIMIT 1
  ),
  spt.active_role
)
WHERE spt.active_role IS NULL;

-- 2. Add target_url to notifications for deep-linking (Tickets, Quotations, Struk, Invoice, Surat Jalan)
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS target_url TEXT;

-- 3. Remove expired/inactive push tokens older than 30 days
DELETE FROM public.staff_push_tokens
WHERE is_active = false
  AND updated_at < now() - interval '30 days';
