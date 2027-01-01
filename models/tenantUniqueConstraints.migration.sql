-- =============================================================================
-- Safe, Idempotent Migration: Scope Unique Constraints per User/Business
-- Tables: units, categories, items
-- =============================================================================
-- Notes:
-- - Replaces global UNIQUE constraints on units(unit_name),
--   categories(category_name), and items(sku) with user_id-scoped unique indexes
--   so different businesses/users can share the same names/SKUs independently.
-- - Adds a user_id-scoped unique index on items(user_id, category_id, item_name)
--   to prevent duplicate items in the same category within the same business.
-- - Preserves all existing records and relationships. Does NOT delete or modify
--   any data.
-- - Safe to execute multiple times (idempotent).
-- - Safe even while legacy rows still have user_id IS NULL (PostgreSQL treats
--   NULL values as distinct in standard unique indexes).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Drop legacy global UNIQUE constraints on units(unit_name),
--    categories(category_name), and items(sku) regardless of constraint name
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    rec RECORD;
BEGIN
    -- units(unit_name)
    FOR rec IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        JOIN pg_namespace n ON t.relnamespace = n.oid
        WHERE n.nspname = 'public'
          AND t.relname = 'units'
          AND c.contype = 'u'
          AND array_length(c.conkey, 1) = 1
          AND EXISTS (
              SELECT 1
              FROM pg_attribute a
              WHERE a.attrelid = t.oid
                AND a.attnum = c.conkey[1]
                AND a.attname = 'unit_name'
          )
    LOOP
        EXECUTE format('ALTER TABLE public.units DROP CONSTRAINT IF EXISTS %I', rec.conname);
    END LOOP;

    -- categories(category_name)
    FOR rec IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        JOIN pg_namespace n ON t.relnamespace = n.oid
        WHERE n.nspname = 'public'
          AND t.relname = 'categories'
          AND c.contype = 'u'
          AND array_length(c.conkey, 1) = 1
          AND EXISTS (
              SELECT 1
              FROM pg_attribute a
              WHERE a.attrelid = t.oid
                AND a.attnum = c.conkey[1]
                AND a.attname = 'category_name'
          )
    LOOP
        EXECUTE format('ALTER TABLE public.categories DROP CONSTRAINT IF EXISTS %I', rec.conname);
    END LOOP;

    -- items(sku)
    FOR rec IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        JOIN pg_namespace n ON t.relnamespace = n.oid
        WHERE n.nspname = 'public'
          AND t.relname = 'items'
          AND c.contype = 'u'
          AND array_length(c.conkey, 1) = 1
          AND EXISTS (
              SELECT 1
              FROM pg_attribute a
              WHERE a.attrelid = t.oid
                AND a.attnum = c.conkey[1]
                AND a.attname = 'sku'
          )
    LOOP
        EXECUTE format('ALTER TABLE public.items DROP CONSTRAINT IF EXISTS %I', rec.conname);
    END LOOP;
END $$;

-- Fallback drops for standard constraint names (no-op if already removed)
ALTER TABLE public.units      DROP CONSTRAINT IF EXISTS units_unit_name_key;
ALTER TABLE public.categories DROP CONSTRAINT IF EXISTS categories_category_name_key;
ALTER TABLE public.items      DROP CONSTRAINT IF EXISTS items_sku_key;

-- -----------------------------------------------------------------------------
-- 2. Create business/user-scoped UNIQUE indexes (case-insensitive, trimmed)
-- -----------------------------------------------------------------------------

-- Units: unique unit_name per user/business
CREATE UNIQUE INDEX IF NOT EXISTS idx_units_user_name_unique
    ON public.units (user_id, LOWER(TRIM(unit_name)));

-- Categories: unique category_name per user/business
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_user_name_unique
    ON public.categories (user_id, LOWER(TRIM(category_name)));

-- Items: unique item_name within the same category per user/business
CREATE UNIQUE INDEX IF NOT EXISTS idx_items_user_category_name_unique
    ON public.items (user_id, category_id, LOWER(TRIM(item_name)));

-- Items: unique non-empty SKU per user/business
CREATE UNIQUE INDEX IF NOT EXISTS idx_items_user_sku_unique
    ON public.items (user_id, LOWER(TRIM(sku)))
    WHERE sku IS NOT NULL AND TRIM(sku) <> '';

COMMIT;
