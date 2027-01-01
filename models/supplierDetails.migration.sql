-- =============================================================================
-- Safe, Idempotent Migration: Supplier Details for the GST Invoice (B04)
-- Table: users
-- =============================================================================
-- Notes:
-- - Adds four nullable columns. No existing row is changed.
-- - The supplier's state is taken from the first two digits of the GSTIN.
-- =============================================================================

BEGIN;

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS legal_name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS trade_name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS business_address TEXT,
    ADD COLUMN IF NOT EXISTS gstin VARCHAR(15);

COMMIT;
