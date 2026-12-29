
const pool = require("../config/db");

// 1. Create Item
const createItem = async (itemData) => {
    const {
        category_id,
        unit_id,
        item_name,
        description,
        sku,
        selling_price,
        purchase_price,
        hsn_code,
        gst_rate
    } = itemData;

    // Check Duplicate Item
    const duplicateQuery = `
        SELECT item_id
        FROM items
        WHERE category_id = $1
        AND LOWER(TRIM(item_name)) = LOWER(TRIM($2));
    `;

    const duplicateResult = await pool.query(duplicateQuery, [
        category_id,
        item_name
    ]);

    if (duplicateResult.rows.length > 0) {
        const error = new Error("Item already exists in this category");
        error.statusCode = 409;
        throw error;
    }

    const query = `
        INSERT INTO items (
            category_id,
            unit_id,
            item_name,
            description,
            sku,
            selling_price,
            purchase_price,
            hsn_code,
            gst_rate
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *;
    `;

    const result = await pool.query(query, [
        category_id,
        unit_id,
        item_name,
        description ?? null,
        sku ?? null,
        selling_price,
        purchase_price,
        hsn_code ?? null,
        gst_rate ?? 0
    ]);

    return result.rows[0];
};

// 2. Get All Items
const getAllItems = async () => {
    const query = `
        SELECT
            i.*,
            c.category_name,
            u.unit_name
        FROM items i
        LEFT JOIN categories c ON i.category_id = c.category_id
        LEFT JOIN units u ON i.unit_id = u.unit_id
        ORDER BY i.item_id DESC;
    `;

    const result = await pool.query(query);

    return result.rows;
};

// 3. Get Item By ID
const getItemById = async (itemId) => {
    const query = `
        SELECT
            i.*,
            c.category_name,
            u.unit_name
        FROM items i
        LEFT JOIN categories c ON i.category_id = c.category_id
        LEFT JOIN units u ON i.unit_id = u.unit_id
        WHERE i.item_id = $1;
    `;

    const result = await pool.query(query, [itemId]);

    return result.rows[0] || null;
};

// 4. Update Item
const updateItem = async (itemId, itemData) => {
    const {
        category_id,
        unit_id,
        item_name,
        description,
        sku,
        selling_price,
        purchase_price,
        hsn_code,
        gst_rate,
        is_active
    } = itemData;

    // Check Duplicate Item
    const duplicateQuery = `
        SELECT item_id
        FROM items
        WHERE category_id = COALESCE($1, category_id)
        AND LOWER(TRIM(item_name)) = LOWER(TRIM(COALESCE($2, item_name)))
        AND item_id != $3;
    `;

    const duplicateResult = await pool.query(duplicateQuery, [
        category_id ?? null,
        item_name ?? null,
        itemId
    ]);

    if (duplicateResult.rows.length > 0) {
        const error = new Error("Item already exists in this category");
        error.statusCode = 409;
        throw error;
    }

    const query = `
        UPDATE items
        SET
            category_id = COALESCE($1, category_id),
            unit_id = COALESCE($2, unit_id),
            item_name = COALESCE($3, item_name),
            description = CASE WHEN $4::boolean THEN $5 ELSE description END,
            sku = CASE WHEN $6::boolean THEN $7 ELSE sku END,
            selling_price = COALESCE($8, selling_price),
            purchase_price = COALESCE($9, purchase_price),
            hsn_code = CASE WHEN $10::boolean THEN $11 ELSE hsn_code END,
            gst_rate = COALESCE($12, gst_rate),
            is_active = COALESCE($13, is_active),
            updated_at = CURRENT_TIMESTAMP
        WHERE item_id = $14
        RETURNING *;
    `;

    const result = await pool.query(query, [
        category_id ?? null,
        unit_id ?? null,
        item_name ?? null,
        description !== undefined,
        description ?? null,
        sku !== undefined,
        sku ?? null,
        selling_price ?? null,
        purchase_price ?? null,
        hsn_code !== undefined,
        hsn_code ?? null,
        gst_rate ?? null,
        is_active ?? null,
        itemId
    ]);

    return result.rows[0] || null;
};

// 5. Delete Item (Soft Delete)
const deleteItem = async (itemId) => {
    const query = `
        UPDATE items
        SET
            is_active = FALSE,
            updated_at = CURRENT_TIMESTAMP
        WHERE item_id = $1
        RETURNING *;
    `;

    const result = await pool.query(query, [itemId]);

    return result.rows[0] || null;
};

module.exports = {
    createItem,
    getAllItems,
    getItemById,
    updateItem,
    deleteItem
};
