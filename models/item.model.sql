CREATE TABLE IF NOT EXISTS items (
    item_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    category_id UUID REFERENCES categories(category_id),
    unit_id UUID REFERENCES units(unit_id),
    item_name VARCHAR(150) NOT NULL,
    description TEXT,
    sku VARCHAR(100),
    price DECIMAL(12,2) NOT NULL,
    hsn_code VARCHAR(20),
    gst_rate DECIMAL(5,2) DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_items_user_id ON items(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_items_user_category_name_unique
    ON items (user_id, category_id, LOWER(TRIM(item_name)));
CREATE UNIQUE INDEX IF NOT EXISTS idx_items_user_sku_unique
    ON items (user_id, LOWER(TRIM(sku)))
    WHERE sku IS NOT NULL AND TRIM(sku) <> '';