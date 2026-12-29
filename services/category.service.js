
const pool = require("../config/db");

// 1. Create Category
const createCategory = async (categoryData) => {
    const { category_name, description } = categoryData;

    // Check for duplicate category (case-insensitive)
    const duplicateQuery = `
        SELECT category_id
        FROM categories
        WHERE LOWER(TRIM(category_name)) = LOWER(TRIM($1))
        LIMIT 1;
    `;

    const duplicateResult = await pool.query(duplicateQuery, [
        category_name
    ]);

    if (duplicateResult.rows.length > 0) {
        const error = new Error("Category already exists");
        error.statusCode = 409;
        throw error;
    }

    const query = `
        INSERT INTO categories (category_name, description)
        VALUES ($1, $2)
        RETURNING *;
    `;

    const result = await pool.query(query, [
        category_name,
        description || null
    ]);

    return result.rows[0];
};

// 2. Get All Categories
const getAllCategories = async () => {
    const query = `
        SELECT *
        FROM categories
        ORDER BY category_id DESC;
    `;

    const result = await pool.query(query);

    return result.rows;
};

// 3. Get Category By ID
const getCategoryById = async (categoryId) => {
    const query = `
        SELECT *
        FROM categories
        WHERE category_id = $1;
    `;

    const result = await pool.query(query, [categoryId]);

    return result.rows[0] || null;
};

// 4. Update Category
const updateCategory = async (categoryId, categoryData) => {
    const { category_name, description, is_active } = categoryData;

    // Check for duplicate category (excluding current category)
    if (category_name !== undefined) {
        const duplicateQuery = `
            SELECT category_id
            FROM categories
            WHERE LOWER(TRIM(category_name)) = LOWER(TRIM($1))
            AND category_id != $2
            LIMIT 1;
        `;

        const duplicateResult = await pool.query(duplicateQuery, [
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
        WHERE category_id = $5
        RETURNING *;
    `;

    const result = await pool.query(query, [
        category_name ?? null,
        description !== undefined,
        description ?? null,
        is_active ?? null,
        categoryId
    ]);

    return result.rows[0] || null;
};

// 5. Delete Category (Soft Delete)
const deleteCategory = async (categoryId) => {
    const query = `
        UPDATE categories
        SET
            is_active = FALSE,
            updated_at = CURRENT_TIMESTAMP
        WHERE category_id = $1
        RETURNING *;
    `;

    const result = await pool.query(query, [categoryId]);

    return result.rows[0] || null;
};

module.exports = {
    createCategory,
    getAllCategories,
    getCategoryById,
    updateCategory,
    deleteCategory
};
