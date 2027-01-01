
const pool = require("../config/db");
const AppError = require("../utils/appError");

const assertCategoryOwned = async (categoryId, userId) => {
    if (!categoryId) return;
    const res = await pool.query(
        `SELECT category_id FROM categories WHERE category_id = $1 AND user_id = $2;`,
        [categoryId, userId]
    );
    if (res.rows.length === 0) {
        throw new AppError(404, "Category not found");
    }
};

const assertUnitOwned = async (unitId, userId) => {
    if (!unitId) return;
    const res = await pool.query(
        `SELECT unit_id FROM units WHERE unit_id = $1 AND user_id = $2;`,
        [unitId, userId]
    );
    if (res.rows.length === 0) {
        throw new AppError(404, "Unit not found");
    }
};

// 1. Create Item
const createItem = async (itemData, userId) => {
    const {
        category_id,
        unit_id,
        item_name,
        description,
        sku,
        price,
        hsn_code,
        gst_rate
    } = itemData;

    await assertCategoryOwned(category_id, userId);
    await assertUnitOwned(unit_id, userId);

    // Check Duplicate Item (scoped to user)
    const duplicateQuery = `
        SELECT item_id
        FROM items
        WHERE user_id = $1
        AND category_id = $2
        AND LOWER(TRIM(item_name)) = LOWER(TRIM($3));
    `;

    const duplicateResult = await pool.query(duplicateQuery, [
        userId,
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
            user_id,
            category_id,
            unit_id,
            item_name,
            description,
            sku,
            price,
            hsn_code,
            gst_rate
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *;
    `;

    const result = await pool.query(query, [
        userId,
        category_id,
        unit_id,
        item_name,
        description ?? null,
        sku ?? null,
        price,
        hsn_code ?? null,
        gst_rate ?? 0
    ]);

    return result.rows[0];
};

// 2. Get All Items
const getAllItems = async (userId) => {
    const query = `
        SELECT
            i.*,
            c.category_name,
            u.unit_name
        FROM items i
        LEFT JOIN categories c ON i.category_id = c.category_id AND c.user_id = $1
        LEFT JOIN units u ON i.unit_id = u.unit_id AND u.user_id = $1
        WHERE i.user_id = $1
        ORDER BY i.created_at DESC, i.item_id DESC;
    `;

    const result = await pool.query(query, [userId]);

    return result.rows;
};

// 3. Get Item By ID
const getItemById = async (itemId, userId) => {
    const query = `
        SELECT
            i.*,
            c.category_name,
            u.unit_name
        FROM items i
        LEFT JOIN categories c ON i.category_id = c.category_id AND c.user_id = $2
        LEFT JOIN units u ON i.unit_id = u.unit_id AND u.user_id = $2
        WHERE i.item_id = $1 AND i.user_id = $2;
    `;

    const result = await pool.query(query, [itemId, userId]);

    return result.rows[0] || null;
};

// 4. Update Item
const updateItem = async (itemId, itemData, userId) => {
    const {
        category_id,
        unit_id,
        item_name,
        description,
        sku,
        price,
        hsn_code,
        gst_rate,
        is_active
    } = itemData;

    if (category_id !== undefined) {
        await assertCategoryOwned(category_id, userId);
    }
    if (unit_id !== undefined) {
        await assertUnitOwned(unit_id, userId);
    }

    if (category_id !== undefined || item_name !== undefined) {
        const existingRes = await pool.query(
            `SELECT category_id, item_name
             FROM items
             WHERE item_id = $1 AND user_id = $2;`,
            [itemId, userId]
        );

        if (existingRes.rows.length === 0) {
            return null;
        }

        const effectiveCategoryId =
            category_id !== undefined ? category_id : existingRes.rows[0].category_id;
        const effectiveItemName =
            item_name !== undefined ? item_name : existingRes.rows[0].item_name;

        // Check Duplicate Item (scoped to user and effective category + name)
        const duplicateQuery = `
            SELECT item_id
            FROM items
            WHERE user_id = $1
            AND category_id = $2
            AND LOWER(TRIM(item_name)) = LOWER(TRIM($3))
            AND item_id != $4;
        `;

        const duplicateResult = await pool.query(duplicateQuery, [
            userId,
            effectiveCategoryId,
            effectiveItemName,
            itemId
        ]);

        if (duplicateResult.rows.length > 0) {
            const error = new Error("Item already exists in this category");
            error.statusCode = 409;
            throw error;
        }
    }

    const query = `
        UPDATE items
        SET
            category_id = COALESCE($1, category_id),
            unit_id = COALESCE($2, unit_id),
            item_name = COALESCE($3, item_name),
            description = CASE WHEN $4::boolean THEN $5 ELSE description END,
            sku = CASE WHEN $6::boolean THEN $7 ELSE sku END,
            price = COALESCE($8, price),
            hsn_code = CASE WHEN $9::boolean THEN $10 ELSE hsn_code END,
            gst_rate = COALESCE($11, gst_rate),
            is_active = COALESCE($12, is_active),
            updated_at = CURRENT_TIMESTAMP
        WHERE item_id = $13 AND user_id = $14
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
        price ?? null,
        hsn_code !== undefined,
        hsn_code ?? null,
        gst_rate ?? null,
        is_active ?? null,
        itemId,
        userId
    ]);

    return result.rows[0] || null;
};

// 5. Delete Item (Soft Delete)
const deleteItem = async (itemId, userId) => {
    const query = `
        UPDATE items
        SET
            is_active = FALSE,
            updated_at = CURRENT_TIMESTAMP
        WHERE item_id = $1 AND user_id = $2
        RETURNING *;
    `;

    const result = await pool.query(query, [itemId, userId]);

    return result.rows[0] || null;
};

module.exports = {
    createItem,
    getAllItems,
    getItemById,
    updateItem,
    deleteItem
};
