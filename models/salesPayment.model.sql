CREATE TABLE IF NOT EXISTS sales_payments (
    sales_payment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sales_bill_id UUID NOT NULL REFERENCES sales_bills(sales_bill_id) ON DELETE CASCADE,
    payment_date DATE NOT NULL,
    amount DECIMAL(12,2) NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(50) NOT NULL,
    reference_number VARCHAR(100),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sales_payments_bill_id ON sales_payments(sales_bill_id);
