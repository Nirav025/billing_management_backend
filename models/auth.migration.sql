-- =============================================================================
-- Safe, Non-Destructive Authentication & Multi-User Migration
-- Billing Management System (PostgreSQL / Supabase)
-- =============================================================================
-- IMPORTANT:
-- 1. Back up your database before running any migration.
-- 2. Run PHASE 1 first. It creates the 4 auth tables and adds nullable user_id
--    columns + indexes to the 7 top-level business tables. No existing data is
--    deleted, truncated, or modified.
-- 3. Register and verify the initial owner account (or insert it into users)
--    to obtain the real owner user_id UUID.
-- 4. Run PHASE 2 (uncommented) after replacing :OWNER_USER_ID with that UUID.
-- 5. Child tables (sales_bill_items, sales_payments, purchase_bill_items,
--    purchase_payments) do NOT get user_id because ownership is enforced via
--    their parent sales_bills / purchase_bills foreign keys.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- PHASE 1: Create Auth Tables & Add Nullable user_id Columns (SAFE / IDEMPOTENT)
-- -----------------------------------------------------------------------------
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users table
CREATE TABLE IF NOT EXISTS users (
    user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(150) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

-- 2. Email OTPs table (registration verification)
CREATE TABLE IF NOT EXISTS email_otps (
    otp_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    otp_hash VARCHAR(255) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_otps_user_id ON email_otps(user_id);
CREATE INDEX IF NOT EXISTS idx_email_otps_expires_at ON email_otps(expires_at);

-- 3. Refresh tokens table (hashed tokens, rotation & revocation)
CREATE TABLE IF NOT EXISTS refresh_tokens (
    refresh_token_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    token_hash VARCHAR(255) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at ON refresh_tokens(expires_at);

-- 4. Password reset tokens table (link-based, hashed, single-use)
CREATE TABLE IF NOT EXISTS password_reset_tokens (
    reset_token_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    token_hash VARCHAR(255) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires_at ON password_reset_tokens(expires_at);

-- 5. Add nullable user_id columns to the 7 top-level business tables
--    (RESTRICT prevents accidental deletion of a user who owns billing records)
ALTER TABLE categories
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(user_id) ON DELETE RESTRICT;

ALTER TABLE units
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(user_id) ON DELETE RESTRICT;

ALTER TABLE items
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(user_id) ON DELETE RESTRICT;

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(user_id) ON DELETE RESTRICT;

ALTER TABLE vendors
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(user_id) ON DELETE RESTRICT;

ALTER TABLE sales_bills
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(user_id) ON DELETE RESTRICT;

ALTER TABLE purchase_bills
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(user_id) ON DELETE RESTRICT;

-- Indexes for fast per-user scoping
CREATE INDEX IF NOT EXISTS idx_categories_user_id ON categories(user_id);
CREATE INDEX IF NOT EXISTS idx_units_user_id ON units(user_id);
CREATE INDEX IF NOT EXISTS idx_items_user_id ON items(user_id);
CREATE INDEX IF NOT EXISTS idx_customers_user_id ON customers(user_id);
CREATE INDEX IF NOT EXISTS idx_vendors_user_id ON vendors(user_id);
CREATE INDEX IF NOT EXISTS idx_sales_bills_user_id ON sales_bills(user_id);
CREATE INDEX IF NOT EXISTS idx_purchase_bills_user_id ON purchase_bills(user_id);

COMMIT;

-- -----------------------------------------------------------------------------
-- PHASE 2: Assign Legacy Data & Enforce NOT NULL + Per-User Unique Constraints
-- -----------------------------------------------------------------------------
-- MANUAL STEP REQUIRED BEFORE RUNNING PHASE 2:
--   1. Register your initial owner account through the app (or insert it into users)
--      and verify the email.
--   2. Look up its user_id:
--        SELECT user_id, email FROM users ORDER BY created_at ASC;
--   3. Replace every occurrence of '00000000-0000-0000-0000-000000000000' below
--      with that exact UUID, then uncomment and run PHASE 2.
--
-- Note: Existing unassigned rows (user_id IS NULL) are NEVER exposed by any API
-- because every backend query filters by WHERE user_id = $authenticated_user_id.
-- -----------------------------------------------------------------------------

/*
BEGIN;

UPDATE categories     SET user_id = '00000000-0000-0000-0000-000000000000' WHERE user_id IS NULL;
UPDATE units          SET user_id = '00000000-0000-0000-0000-000000000000' WHERE user_id IS NULL;
UPDATE items          SET user_id = '00000000-0000-0000-0000-000000000000' WHERE user_id IS NULL;
UPDATE customers      SET user_id = '00000000-0000-0000-0000-000000000000' WHERE user_id IS NULL;
UPDATE vendors        SET user_id = '00000000-0000-0000-0000-000000000000' WHERE user_id IS NULL;
UPDATE sales_bills    SET user_id = '00000000-0000-0000-0000-000000000000' WHERE user_id IS NULL;
UPDATE purchase_bills SET user_id = '00000000-0000-0000-0000-000000000000' WHERE user_id IS NULL;

-- Enforce NOT NULL once all legacy records are assigned
ALTER TABLE categories     ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE units          ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE items          ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE customers      ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE vendors        ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE sales_bills    ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE purchase_bills ALTER COLUMN user_id SET NOT NULL;

-- Replace global UNIQUE constraints with per-user UNIQUE constraints so
-- different users can independently use the same category/unit/SKU/bill numbers.
ALTER TABLE categories DROP CONSTRAINT IF EXISTS categories_category_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_user_name_unique
    ON categories (user_id, LOWER(TRIM(category_name)));

ALTER TABLE units DROP CONSTRAINT IF EXISTS units_unit_name_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_units_user_name_unique
    ON units (user_id, LOWER(TRIM(unit_name)));

ALTER TABLE items DROP CONSTRAINT IF EXISTS items_sku_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_items_user_sku_unique
    ON items (user_id, sku)
    WHERE sku IS NOT NULL;

ALTER TABLE sales_bills DROP CONSTRAINT IF EXISTS sales_bills_invoice_number_key;
ALTER TABLE sales_bills
    ADD CONSTRAINT sales_bills_user_invoice_number_key UNIQUE (user_id, invoice_number);

ALTER TABLE purchase_bills DROP CONSTRAINT IF EXISTS purchase_bills_purchase_reference_number_key;
ALTER TABLE purchase_bills
    ADD CONSTRAINT purchase_bills_user_purchase_ref_key UNIQUE (user_id, purchase_reference_number);

COMMIT;
*/
