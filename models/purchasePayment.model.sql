CREATE TABLE IF NOT EXISTS purchase_payments (
    purchase_payment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_bill_id UUID NOT NULL REFERENCES purchase_bills(purchase_bill_id) ON DELETE CASCADE,
    payment_date DATE NOT NULL,
    amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(50) NOT NULL,
    reference_number VARCHAR(100),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reversed_at TIMESTAMPTZ,
    reversal_reason TEXT,
    reversed_by UUID REFERENCES users(user_id) ON DELETE RESTRICT,
    CONSTRAINT purchase_payments_reversal_check
        CHECK (num_nonnulls(reversed_at, reversal_reason, reversed_by) IN (0, 3))
);

CREATE INDEX IF NOT EXISTS idx_purchase_payments_bill_id ON purchase_payments(purchase_bill_id);
