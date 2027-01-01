-- =============================================================================
-- Safe, Idempotent Migration: Scope Bill Unique Indexes per Business
-- Tables: sales_bills, purchase_bills
-- =============================================================================
-- Notes:
-- - sales_bills: replaces global UNIQUE(invoice_number) with a unique index on
--   (user_id, financial_year_start_year, UPPER(TRIM(invoice_number))) using
--   the Indian Financial Year (April 1 - March 31).
-- - purchase_bills: replaces global UNIQUE(purchase_reference_number) with a
--   unique index on (user_id, UPPER(TRIM(purchase_reference_number))).
-- - Preserves all existing records and relationships.
-- - Safe even while legacy rows still have user_id IS NULL (NULL values are
--   distinct in standard PostgreSQL unique indexes).
-- - Safe to run multiple times (idempotent).
-- =============================================================================

BEGIN;

-- 1. Drop legacy global UNIQUE constraints on sales_bills(invoice_number)
--    and purchase_bills(purchase_reference_number) regardless of name
DO $$
DECLARE
    rec RECORD;
BEGIN
    FOR rec IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        JOIN pg_namespace n ON t.relnamespace = n.oid
        WHERE n.nspname = 'public'
          AND t.relname = 'sales_bills'
          AND c.contype = 'u'
          AND array_length(c.conkey, 1) = 1
          AND EXISTS (
              SELECT 1
              FROM pg_attribute a
              WHERE a.attrelid = t.oid
                AND a.attnum = c.conkey[1]
                AND a.attname = 'invoice_number'
          )
    LOOP
        EXECUTE format('ALTER TABLE public.sales_bills DROP CONSTRAINT IF EXISTS %I', rec.conname);
    END LOOP;

    FOR rec IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        JOIN pg_namespace n ON t.relnamespace = n.oid
        WHERE n.nspname = 'public'
          AND t.relname = 'purchase_bills'
          AND c.contype = 'u'
          AND array_length(c.conkey, 1) = 1
          AND EXISTS (
              SELECT 1
              FROM pg_attribute a
              WHERE a.attrelid = t.oid
                AND a.attnum = c.conkey[1]
                AND a.attname = 'purchase_reference_number'
          )
    LOOP
        EXECUTE format('ALTER TABLE public.purchase_bills DROP CONSTRAINT IF EXISTS %I', rec.conname);
    END LOOP;
END $$;

-- Fallback drops for standard constraint names (no-op if absent)
ALTER TABLE public.sales_bills    DROP CONSTRAINT IF EXISTS sales_bills_invoice_number_key;
ALTER TABLE public.sales_bills    DROP CONSTRAINT IF EXISTS sales_bills_user_invoice_number_key;
ALTER TABLE public.purchase_bills DROP CONSTRAINT IF EXISTS purchase_bills_purchase_reference_number_key;
ALTER TABLE public.purchase_bills DROP CONSTRAINT IF EXISTS purchase_bills_user_purchase_ref_key;

-- 2. Create per-business (+ financial year for sales) unique indexes
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_bills_user_fy_invoice_unique
    ON public.sales_bills (
        user_id,
        (CASE
            WHEN EXTRACT(MONTH FROM bill_date) >= 4
                THEN EXTRACT(YEAR FROM bill_date)::int
            ELSE EXTRACT(YEAR FROM bill_date)::int - 1
        END),
        UPPER(TRIM(invoice_number))
    );

CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_bills_user_ref_unique
    ON public.purchase_bills (
        user_id,
        UPPER(TRIM(purchase_reference_number))
    );

COMMIT;
