-- =============================================================================
-- Safe, Idempotent Migration: Payment Reversal (B06)
-- Tables: sales_payments, purchase_payments
-- =============================================================================
-- Notes:
-- - Adds three nullable columns per table. No existing row is changed: every
--   existing payment keeps NULL in all three, which means "not reversed".
-- - The check makes a reversal complete or absent, never half recorded.
-- =============================================================================

BEGIN;

ALTER TABLE public.sales_payments
    ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS reversal_reason TEXT,
    ADD COLUMN IF NOT EXISTS reversed_by UUID REFERENCES public.users(user_id) ON DELETE RESTRICT;

ALTER TABLE public.sales_payments
    DROP CONSTRAINT IF EXISTS sales_payments_reversal_check,
    ADD CONSTRAINT sales_payments_reversal_check
        CHECK (num_nonnulls(reversed_at, reversal_reason, reversed_by) IN (0, 3));

ALTER TABLE public.purchase_payments
    ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS reversal_reason TEXT,
    ADD COLUMN IF NOT EXISTS reversed_by UUID REFERENCES public.users(user_id) ON DELETE RESTRICT;

ALTER TABLE public.purchase_payments
    DROP CONSTRAINT IF EXISTS purchase_payments_reversal_check,
    ADD CONSTRAINT purchase_payments_reversal_check
        CHECK (num_nonnulls(reversed_at, reversal_reason, reversed_by) IN (0, 3));

COMMIT;
