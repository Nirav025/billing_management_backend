-- =============================================================================
-- Safe, Idempotent Migration: Remaining QA Report Requirements
-- =============================================================================
-- Notes:
-- - Adds columns and tables, and relaxes three constraints. No row is deleted,
--   and no existing bill, payment, customer, vendor or item value is changed.
-- - New columns on bills are NULL for existing bills, which keep showing the
--   details they show today.
-- =============================================================================

BEGIN;

-- 1. Quantities with three decimals. Existing quantities keep their value.
DO $$
DECLARE
    bill_table TEXT;
BEGIN
    FOREACH bill_table IN ARRAY ARRAY['sales_bill_items', 'purchase_bill_items'] LOOP
        IF (SELECT numeric_scale FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = bill_table
              AND column_name = 'quantity') < 3 THEN
            EXECUTE format('ALTER TABLE public.%I ALTER COLUMN quantity TYPE NUMERIC(13,3)', bill_table);
        END IF;
    END LOOP;
END $$;

-- 2. GST rates offered on new bills. To offer another rate later, add a row.
CREATE TABLE IF NOT EXISTS public.gst_rates (
    rate NUMERIC(5,2) PRIMARY KEY CHECK (rate >= 0 AND rate <= 100),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO public.gst_rates (rate) VALUES (0), (5), (18), (40) ON CONFLICT (rate) DO NOTHING;

-- 3. Business profile
ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS gst_type VARCHAR(20)
        CHECK (gst_type IN ('regular', 'composition', 'unregistered')),
    ADD COLUMN IF NOT EXISTS turnover_above_5_crore BOOLEAN,
    ADD COLUMN IF NOT EXISTS bank_name VARCHAR(100),
    ADD COLUMN IF NOT EXISTS bank_account_number VARCHAR(30),
    ADD COLUMN IF NOT EXISTS bank_ifsc VARCHAR(11),
    ADD COLUMN IF NOT EXISTS upi_id VARCHAR(100),
    ADD COLUMN IF NOT EXISTS logo TEXT,
    ADD COLUMN IF NOT EXISTS signature_image TEXT;

-- 4. Item settings, and deactivating units
ALTER TABLE public.items
    ADD COLUMN IF NOT EXISTS item_type VARCHAR(10) NOT NULL DEFAULT 'goods'
        CHECK (item_type IN ('goods', 'service')),
    ADD COLUMN IF NOT EXISTS is_exempt BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.units
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

-- 5. Details fixed on each bill line
ALTER TABLE public.sales_bill_items
    ADD COLUMN IF NOT EXISTS line_no INTEGER,
    ADD COLUMN IF NOT EXISTS hsn_code VARCHAR(20),
    ADD COLUMN IF NOT EXISTS item_type VARCHAR(10),
    ADD COLUMN IF NOT EXISTS is_exempt BOOLEAN,
    ADD COLUMN IF NOT EXISTS bill_discount_share NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(12,2);
ALTER TABLE public.purchase_bill_items
    ADD COLUMN IF NOT EXISTS line_no INTEGER,
    ADD COLUMN IF NOT EXISTS hsn_code VARCHAR(20),
    ADD COLUMN IF NOT EXISTS item_type VARCHAR(10),
    ADD COLUMN IF NOT EXISTS is_exempt BOOLEAN,
    ADD COLUMN IF NOT EXISTS bill_discount_share NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(12,2);

-- 6. Sales bills: drafts, walk-in sales, delivery address, fixed seller details, credit notes
ALTER TABLE public.sales_bills
    ADD COLUMN IF NOT EXISTS supplier_snapshot JSONB,
    ADD COLUMN IF NOT EXISTS delivery_address TEXT,
    ADD COLUMN IF NOT EXISTS delivery_state VARCHAR(2),
    ADD COLUMN IF NOT EXISTS credited_amount NUMERIC(12,2) NOT NULL DEFAULT 0
        CHECK (credited_amount >= 0),
    ADD COLUMN IF NOT EXISTS request_id UUID,
    ALTER COLUMN customer_id DROP NOT NULL,
    ALTER COLUMN invoice_number DROP NOT NULL;

ALTER TABLE public.sales_bills DROP CONSTRAINT IF EXISTS sales_bills_status_check;
ALTER TABLE public.sales_bills ADD CONSTRAINT sales_bills_status_check
    CHECK (status IN ('Draft', 'Unpaid', 'Partially Paid', 'Paid', 'Cancelled'));

ALTER TABLE public.sales_bills DROP CONSTRAINT IF EXISTS sales_bills_number_when_issued_check;
ALTER TABLE public.sales_bills ADD CONSTRAINT sales_bills_number_when_issued_check
    CHECK ((status = 'Draft') = (invoice_number IS NULL));

CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_bills_user_request_unique
    ON public.sales_bills (user_id, request_id);

-- 7. Purchase bills: how the vendor gave the bill discount, and small tax corrections
ALTER TABLE public.purchase_bills
    ADD COLUMN IF NOT EXISTS discount_before_gst BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS tax_correction NUMERIC(4,2) NOT NULL DEFAULT 0;

-- 8. Credit notes
CREATE TABLE IF NOT EXISTS public.credit_notes (
    credit_note_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(user_id) ON DELETE RESTRICT,
    sales_bill_id UUID NOT NULL REFERENCES public.sales_bills(sales_bill_id) ON DELETE RESTRICT,
    credit_note_number VARCHAR(16) NOT NULL,
    credit_note_date DATE NOT NULL,
    reason TEXT NOT NULL,
    subtotal NUMERIC(12,2) NOT NULL,
    total_tax NUMERIC(12,2) NOT NULL,
    total_amount NUMERIC(12,2) NOT NULL CHECK (total_amount > 0),
    request_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_notes_user_number_unique
    ON public.credit_notes (user_id, credit_note_number);
CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_notes_user_request_unique
    ON public.credit_notes (user_id, request_id);
CREATE INDEX IF NOT EXISTS idx_credit_notes_bill_id ON public.credit_notes (sales_bill_id);

CREATE TABLE IF NOT EXISTS public.credit_note_items (
    credit_note_item_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    credit_note_id UUID NOT NULL REFERENCES public.credit_notes(credit_note_id) ON DELETE CASCADE,
    sales_bill_item_id UUID NOT NULL REFERENCES public.sales_bill_items(sales_bill_item_id) ON DELETE RESTRICT,
    line_no INTEGER NOT NULL,
    quantity NUMERIC(13,3) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    taxable_amount NUMERIC(12,2) NOT NULL,
    tax_amount NUMERIC(12,2) NOT NULL,
    cgst_amount NUMERIC(12,2),
    sgst_amount NUMERIC(12,2),
    igst_amount NUMERIC(12,2),
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0)
);
CREATE INDEX IF NOT EXISTS idx_credit_note_items_note_id ON public.credit_note_items (credit_note_id);
CREATE INDEX IF NOT EXISTS idx_credit_note_items_line_id ON public.credit_note_items (sales_bill_item_id);

-- Only the app's own server reads the new tables
ALTER TABLE public.gst_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_note_items ENABLE ROW LEVEL SECURITY;

COMMIT;
