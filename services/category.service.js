
const pool = require("../config/db");
const deleteIfUnused = require("../utils/deleteIfUnused");

// 1. Create Category
const createCategory = async (categoryData, userId) => {
    const { category_name, description } = categoryData;

    // Check for duplicate category (case-insensitive, scoped to user)
    const duplicateQuery = `
        SELECT category_id
        FROM categories
        WHERE user_id = $1
        AND LOWER(TRIM(category_name)) = LOWER(TRIM($2))
        LIMIT 1;
    `;

    const duplicateResult = await pool.query(duplicateQuery, [
        userId,
        category_name
    ]);

    if (duplicateResult.rows.length > 0) {
        const error = new Error("Category already exists");
        error.statusCode = 409;
        throw error;
    }

    const query = `
        INSERT INTO categories (user_id, category_name, description)
        VALUES ($1, $2, $3)
        RETURNING *;
    `;

    const result = await pool.query(query, [
        userId,
        category_name,
        description || null
    ]);

    return result.rows[0];
};

// 2. Get All Categories
const getAllCategories = async (userId) => {
    const query = `
        SELECT *
        FROM categories
        WHERE user_id = $1
        ORDER BY created_at DESC, category_id DESC;
    `;

    const result = await pool.query(query, [userId]);

    return result.rows;
};

// 3. Get Category By ID
const getCategoryById = async (categoryId, userId) => {
    const query = `
        SELECT *
        FROM categories
        WHERE category_id = $1 AND user_id = $2;
    `;

    const result = await pool.query(query, [categoryId, userId]);

    return result.rows[0] || null;
};

// 4. Update Category
const updateCategory = async (categoryId, categoryData, userId) => {
    const { category_name, description, is_active } = categoryData;

    // Check for duplicate category (excluding current category, scoped to user)
    if (category_name !== undefined) {
        const duplicateQuery = `
            SELECT category_id
            FROM categories
            WHERE user_id = $1
            AND LOWER(TRIM(category_name)) = LOWER(TRIM($2))
            AND category_id != $3
            LIMIT 1;
        `;

        const duplicateResult = await pool.query(duplicateQuery, [
            userId,
            category_name,
            categoryId
        ]);

        if (duplicateResult.rows.length > 0) {
            const error = new Error("Category already exists");
            error.statusCode = 409;
            throw error;
        }
    }

    const query = `
        UPDATE categories
        SET
            category_name = COALESCE($1, category_name),
            description = CASE
                WHEN $2::boolean THEN $3
                ELSE description
            END,
            is_active = COALESCE($4, is_active),
            updated_at = CURRENT_TIMESTAMP
        WHERE category_id = $5 AND user_id = $6
        RETURNING *;
    `;

    const result = await pool.query(query, [
        category_name ?? null,
        description !== undefined,
        description ?? null,
        is_active ?? null,
        categoryId,
        userId
    ]);

    return result.rows[0] || null;
};

// 5. Delete Category (Soft Delete)
const deleteCategory = async (categoryId, userId) => {
    const query = `
        UPDATE categories
        SET
            is_active = FALSE,
            updated_at = CURRENT_TIMESTAMP
        WHERE category_id = $1 AND user_id = $2
        RETURNING *;
    `;

    const result = await pool.query(query, [categoryId, userId]);

    return result.rows[0] || null;
};

// 6. Delete A Category That Was Never Used
const deleteCategoryPermanently = (categoryId, userId) =>
    deleteIfUnused({
        table: "categories",
        idColumn: "category_id",
        label: "category",
        usedBy: { table: "items", column: "item_id", noun: "item" }
    }, categoryId, userId);

module.exports = {
    deleteCategoryPermanently,
    createCategory,
    getAllCategories,
    getCategoryById,
    updateCategory,
    deleteCategory
};
