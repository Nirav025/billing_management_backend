CREATE TABLE IF NOT EXISTS sales_payments (
    sales_payment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sales_bill_id UUID NOT NULL REFERENCES sales_bills(sales_bill_id) ON DELETE CASCADE,
    payment_date DATE NOT NULL,
    amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(50) NOT NULL,
    reference_number VARCHAR(100),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reversed_at TIMESTAMPTZ,
    reversal_reason TEXT,
    reversed_by UUID REFERENCES users(user_id) ON DELETE RESTRICT,
    CONSTRAINT sales_payments_reversal_check
        CHECK (num_nonnulls(reversed_at, reversal_reason, reversed_by) IN (0, 3))
);

CREATE INDEX IF NOT EXISTS idx_sales_payments_bill_id ON sales_payments(sales_bill_id);
