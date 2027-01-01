
const pool = require("../config/db");
const deleteIfUnused = require("../utils/deleteIfUnused");
const AppError = require("../utils/appError");
const { getGstRates } = require("../utils/gstRates");
const { getHsnError } = require("../utils/validationHelpers");

// An item already saved at an older rate can keep it
const assertRateOffered = async (gstRate, currentRate = null) => {
    if (gstRate === undefined || gstRate === currentRate) return;
    const rates = await getGstRates(pool);
    if (!rates.includes(gstRate)) {
        throw new AppError(400, `GST rate must be one of ${rates.map((rate) => `${rate}%`).join(", ")}`, [
            { field: "gst_rate", message: "Choose a GST rate from the list" }
        ]);
    }
};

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
        item_type,
        is_exempt
    } = itemData;
    const gstRate = is_exempt ? 0 : itemData.gst_rate;

    await assertRateOffered(gstRate);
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
            gst_rate,
            item_type,
            is_exempt
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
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
        gstRate,
        item_type,
        is_exempt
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
        item_type,
        is_exempt,
        is_active
    } = itemData;

    const existing = await getItemById(itemId, userId);
    if (!existing) return null;

    const gstRate = (is_exempt ?? existing.is_exempt) ? 0 : itemData.gst_rate;
    if (gstRate !== 0) {
        await assertRateOffered(gstRate, Number(existing.gst_rate));
    }

    const hsnError = hsn_code !== undefined || item_type !== undefined
        ? getHsnError(hsn_code !== undefined ? hsn_code : existing.hsn_code, item_type ?? existing.item_type)
        : null;
    if (hsnError) {
        throw new AppError(400, "Validation failed", [{ field: "hsn_code", message: hsnError }]);
    }

    if (category_id !== undefined) {
        await assertCategoryOwned(category_id, userId);
    }
    if (unit_id !== undefined) {
        await assertUnitOwned(unit_id, userId);
    }

    if (category_id !== undefined || item_name !== undefined) {
        const effectiveCategoryId =
            category_id !== undefined ? category_id : existing.category_id;
        const effectiveItemName =
            item_name !== undefined ? item_name : existing.item_name;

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
            item_type = COALESCE($13, item_type),
            is_exempt = COALESCE($14, is_exempt),
            updated_at = CURRENT_TIMESTAMP
        WHERE item_id = $15 AND user_id = $16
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
        gstRate ?? null,
        is_active ?? null,
        item_type ?? null,
        is_exempt ?? null,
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

// 6. Delete A Item That Was Never Used
const deleteItemPermanently = (itemId, userId) =>
    deleteIfUnused({
        table: "items",
        idColumn: "item_id",
        label: "item",
        usedBy: {
        table: "(SELECT item_id, sales_bill_id AS bill_id FROM sales_bill_items UNION ALL SELECT item_id, purchase_bill_id FROM purchase_bill_items) AS lines",
        column: "bill_id",
        noun: "bill"
    }
    }, itemId, userId);

module.exports = {
    deleteItemPermanently,
    createItem,
    getAllItems,
    getItemById,
    updateItem,
    deleteItem
};
