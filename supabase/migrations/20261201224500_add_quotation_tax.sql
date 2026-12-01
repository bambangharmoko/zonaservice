-- Migration: Add optional dynamic Tax (PPN / PPh) columns to finance_quotations
-- Date: 2026-12-01

ALTER TABLE public.finance_quotations
  ADD COLUMN IF NOT EXISTS is_tax_active BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tax_type TEXT,
  ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(6,2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_amount NUMERIC(15,2) DEFAULT 0;
