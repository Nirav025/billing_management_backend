CREATE TABLE IF NOT EXISTS purchase_bill_items (
    purchase_bill_item_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_bill_id UUID NOT NULL REFERENCES purchase_bills(purchase_bill_id) ON DELETE CASCADE,
    item_id UUID NOT NULL REFERENCES items(item_id),
    item_name VARCHAR(150) NOT NULL,
    quantity DECIMAL(12,2) NOT NULL CHECK (quantity > 0),
    unit VARCHAR(30) NOT NULL,
    unit_price DECIMAL(12,2) NOT NULL CHECK (unit_price >= 0),
    discount DECIMAL(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
    gst_rate DECIMAL(5,2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
    tax_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    cgst_amount DECIMAL(12,2),
    sgst_amount DECIMAL(12,2),
    igst_amount DECIMAL(12,2),
    line_total DECIMAL(12,2) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_purchase_bill_items_bill_id ON purchase_bill_items(purchase_bill_id);
CREATE INDEX IF NOT EXISTS idx_purchase_bill_items_item_id ON purchase_bill_items(item_id);
