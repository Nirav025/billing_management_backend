-- =============================================================================
-- Safe, Idempotent Migration: Save the CGST + SGST/UTGST or IGST Split
-- Tables: sales_bills, purchase_bills, sales_bill_items, purchase_bill_items
-- =============================================================================
-- Notes:
-- - Adds nullable columns only. No existing row is changed or recalculated.
-- - Bills created before this migration keep NULL and show their saved total GST.
-- - place_of_supply is a GST state code. tax_type is CGST_SGST, CGST_UTGST or IGST.
-- - UTGST is saved in sgst_amount.
-- =============================================================================

BEGIN;

ALTER TABLE public.sales_bills
    ADD COLUMN IF NOT EXISTS place_of_supply VARCHAR(2),
    ADD COLUMN IF NOT EXISTS tax_type VARCHAR(10);
ALTER TABLE public.purchase_bills
    ADD COLUMN IF NOT EXISTS place_of_supply VARCHAR(2),
    ADD COLUMN IF NOT EXISTS tax_type VARCHAR(10);

ALTER TABLE public.sales_bill_items
    ADD COLUMN IF NOT EXISTS cgst_amount DECIMAL(12,2),
    ADD COLUMN IF NOT EXISTS sgst_amount DECIMAL(12,2),
    ADD COLUMN IF NOT EXISTS igst_amount DECIMAL(12,2);
ALTER TABLE public.purchase_bill_items
    ADD COLUMN IF NOT EXISTS cgst_amount DECIMAL(12,2),
    ADD COLUMN IF NOT EXISTS sgst_amount DECIMAL(12,2),
    ADD COLUMN IF NOT EXISTS igst_amount DECIMAL(12,2);

COMMIT;
