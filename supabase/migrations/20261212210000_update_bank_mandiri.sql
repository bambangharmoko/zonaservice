-- Migration: Update default payment bank account from BCA (781-562-6567) to Bank Mandiri (1490013639838 a.n. BAMBANG HARMOKO)
-- Date: 2026-12-12

ALTER TABLE public.finance_settings
  ALTER COLUMN bank_name SET DEFAULT 'Bank Mandiri',
  ALTER COLUMN bank_account_number SET DEFAULT '1490013639838',
  ALTER COLUMN bank_account_holder SET DEFAULT 'BAMBANG HARMOKO';

INSERT INTO public.finance_settings (
  id,
  signer_name,
  signer_title,
  bank_name,
  bank_account_number,
  bank_account_holder
)
VALUES (
  'default',
  'Bambang Harmoko',
  'Finance',
  'Bank Mandiri',
  '1490013639838',
  'BAMBANG HARMOKO'
)
ON CONFLICT (id) DO UPDATE SET
  bank_name = 'Bank Mandiri',
  bank_account_number = '1490013639838',
  bank_account_holder = 'BAMBANG HARMOKO',
  updated_at = now();
