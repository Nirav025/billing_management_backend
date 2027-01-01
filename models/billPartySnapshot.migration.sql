-- =============================================================================
-- Safe, Idempotent Migration: Save Customer/Vendor Details With Each Bill (B03)
-- Tables: sales_bills, purchase_bills
-- =============================================================================
-- Notes:
-- - Adds one nullable column per table. No existing row is changed.
-- - Bills created before this migration keep NULL and show the live details.
-- =============================================================================

BEGIN;

ALTER TABLE public.sales_bills    ADD COLUMN IF NOT EXISTS customer_snapshot JSONB;
ALTER TABLE public.purchase_bills ADD COLUMN IF NOT EXISTS vendor_snapshot JSONB;

COMMIT;
