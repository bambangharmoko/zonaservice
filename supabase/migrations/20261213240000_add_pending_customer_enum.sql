-- Migration Part 1: Add lowest-privilege default roles ('pending', 'customer') to app_role enum
-- Run this script BEFORE 20261213240100_security_hardening_rls_and_role_lock.sql in Supabase SQL Editor.
-- Date: 2026-12-13

ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'pending';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'customer';
