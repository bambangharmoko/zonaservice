-- Migration: Cleanup Defunct / Redundant Triggers & Document Canonical Trigger Graph
-- Date: 2026-12-14
-- Purpose:
--   Ensure legacy or duplicate triggers created in older database installations
--   (which may have existed prior to RBAC & approval-token refactors) are safely
--   removed idempotently, leaving only one canonical trigger per business rule.

-- 1. Drop legacy / superseded triggers on service_orders
DROP TRIGGER IF EXISTS on_service_order_status_change_old ON public.service_orders;
DROP TRIGGER IF EXISTS trg_check_diterima_diagnosa_transition ON public.service_orders;
DROP TRIGGER IF EXISTS generate_ticket_number_trigger ON public.service_orders;
DROP TRIGGER IF EXISTS trg_enforce_quotation_lock ON public.service_orders;

-- 2. Drop legacy / defunct triggers on service_updates
DROP TRIGGER IF EXISTS on_service_update_staff_push ON public.service_updates;

-- 3. Drop superseded trigger functions cleanly (no longer referenced by active triggers)
DROP FUNCTION IF EXISTS public.check_diterima_diagnosa_transition() CASCADE;
DROP FUNCTION IF EXISTS public.notify_staff_on_service_update() CASCADE;

-- Canonical Active Trigger Inventory (Reference):
--   public.service_orders:
--     - auto_ticket_number (BEFORE INSERT) -> generate_ticket_number()
--     - update_service_orders_updated_at (BEFORE UPDATE) -> update_updated_at_column()
--     - trg_generate_ticket_approval_token (BEFORE INSERT/UPDATE) -> generate_ticket_approval_token()
--     - trg_reset_sla_on_exit_customer_approval (BEFORE UPDATE OF status) -> reset_sla_on_exit_customer_approval()
--     - trg_enforce_post_diagnosis_estimation (BEFORE UPDATE OF status) -> enforce_post_diagnosis_estimation()
--     - trg_enforce_quotation_lock_on_service_orders (BEFORE UPDATE OF status) -> enforce_quotation_lock_on_service_orders()
--     - trg_enforce_service_order_progress_rbac (BEFORE UPDATE OF status, unit_checks, invoice_items, final_cost) -> enforce_service_order_progress_rbac()
--     - trg_sync_rejected_quotations_on_ticket_cancel (AFTER UPDATE OF status) -> sync_rejected_quotations_on_ticket_cancel()
--     - on_service_order_status_change (AFTER INSERT OR UPDATE OF status) -> sync_public_service_updates()
--     - on_service_order_status_change_push (AFTER UPDATE OF status) -> trigger_push_on_status_change()
--   public.service_updates:
--     - trg_enforce_service_updates_insert_rbac (BEFORE INSERT) -> enforce_service_updates_insert_rbac()
--   public.profiles:
--     - update_profiles_updated_at (BEFORE UPDATE) -> update_updated_at_column()
--     - trg_protect_profile_security_columns (BEFORE UPDATE) -> protect_profile_security_columns()
--   public.user_roles:
--     - trg_protect_user_roles_mutations (BEFORE INSERT OR UPDATE OR DELETE) -> protect_user_roles_mutations()
--   public.public_ads:
--     - trg_public_ads_updated_at (BEFORE UPDATE) -> set_public_ads_updated_at()
