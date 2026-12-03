-- Migration: Add is_locked and show_acc_popup flags to service_orders for Quotation Lock & ACC Announcement
-- Date: 2026-12-03

ALTER TABLE public.service_orders
  ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS show_acc_popup BOOLEAN NOT NULL DEFAULT false;

-- Backfill existing locked/approved state from unit_checks JSONB where available
UPDATE public.service_orders
SET is_locked = true
WHERE COALESCE(unit_checks->'_latest_quotation'->>'status', '') IN ('sent', 'draft');
