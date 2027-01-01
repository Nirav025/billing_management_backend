CREATE TABLE IF NOT EXISTS sales_bills (
    sales_bill_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES customers(customer_id),
    invoice_number VARCHAR(50) NOT NULL,
    bill_date DATE NOT NULL,
    due_date DATE,
    subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
    discount DECIMAL(12,2) NOT NULL DEFAULT 0,
    total_tax DECIMAL(12,2) NOT NULL DEFAULT 0,
    grand_total DECIMAL(12,2) NOT NULL,
    amount_paid DECIMAL(12,2) NOT NULL DEFAULT 0,
    balance_due DECIMAL(12,2) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Unpaid'
        CHECK (status IN ('Unpaid', 'Partially Paid', 'Paid', 'Cancelled')),
    customer_snapshot JSONB,
    place_of_supply VARCHAR(2),
    tax_type VARCHAR(10),
    cancellation_reason TEXT,
    cancelled_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sales_bills_user_id ON sales_bills(user_id);
CREATE INDEX IF NOT EXISTS idx_sales_bills_customer_id ON sales_bills(customer_id);
CREATE INDEX IF NOT EXISTS idx_sales_bills_bill_date ON sales_bills(bill_date);
CREATE INDEX IF NOT EXISTS idx_sales_bills_status ON sales_bills(status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_bills_user_fy_invoice_unique
    ON sales_bills (
        user_id,
        (CASE
            WHEN EXTRACT(MONTH FROM bill_date) >= 4
                THEN EXTRACT(YEAR FROM bill_date)::int
            ELSE EXTRACT(YEAR FROM bill_date)::int - 1
        END),
        UPPER(TRIM(invoice_number))
    );
