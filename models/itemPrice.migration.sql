-- =============================================================================
-- Safe, Idempotent Migration: Replace items.selling_price & items.purchase_price
-- with a single common items.price column
-- =============================================================================
-- Notes:
-- - Preserves existing item prices using COALESCE(selling_price, purchase_price, 0)
--   before removing the legacy columns.
-- - Does NOT modify historical prices in sales_bill_items or purchase_bill_items.
-- - Does NOT remove or alter any other columns or tables.
-- - Safe to execute multiple times (idempotent).
-- =============================================================================

BEGIN;

-- 1. Add the new price column if it does not already exist
ALTER TABLE items
    ADD COLUMN IF NOT EXISTS price DECIMAL(12,2);

-- 2. Backfill price from existing legacy columns where price is still NULL
DO $$
DECLARE
    has_selling BOOLEAN;
    has_purchase BOOLEAN;
BEGIN
    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'items'
          AND column_name = 'selling_price'
    ) INTO has_selling;

    SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'items'
          AND column_name = 'purchase_price'
    ) INTO has_purchase;

    IF has_selling AND has_purchase THEN
        EXECUTE 'UPDATE items SET price = COALESCE(selling_price, purchase_price, 0) WHERE price IS NULL';
    ELSIF has_selling THEN
        EXECUTE 'UPDATE items SET price = COALESCE(selling_price, 0) WHERE price IS NULL';
    ELSIF has_purchase THEN
        EXECUTE 'UPDATE items SET price = COALESCE(purchase_price, 0) WHERE price IS NULL';
    ELSE
        EXECUTE 'UPDATE items SET price = 0 WHERE price IS NULL';
    END IF;
END $$;

-- 3. Enforce NOT NULL once all rows are populated
ALTER TABLE items
    ALTER COLUMN price SET NOT NULL;

-- 4. Drop legacy columns if they still exist
ALTER TABLE items
    DROP COLUMN IF EXISTS selling_price,
    DROP COLUMN IF EXISTS purchase_price;

COMMIT;
