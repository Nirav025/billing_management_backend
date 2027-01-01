
const pool = require("../config/db");
const deleteIfUnused = require("../utils/deleteIfUnused");

// 1. Create Unit
const createUnit = async (unitData, userId) => {
    const { unit_name } = unitData;

    // Check Duplicate Unit (scoped to user)
    const duplicateQuery = `
        SELECT unit_id
        FROM units
        WHERE user_id = $1
        AND LOWER(TRIM(unit_name)) = LOWER(TRIM($2));
    `;

    const duplicateResult = await pool.query(duplicateQuery, [userId, unit_name]);

    if (duplicateResult.rows.length > 0) {
        const error = new Error("Unit already exists");
        error.statusCode = 409;
        throw error;
    }

    const query = `
        INSERT INTO units (user_id, unit_name)
        VALUES ($1, $2)
        RETURNING *;
    `;

    const result = await pool.query(query, [userId, unit_name]);

    return result.rows[0];
};

// 2. Get All Units
const getAllUnits = async (userId) => {
    const query = `
        SELECT *
        FROM units
        WHERE user_id = $1
        ORDER BY created_at DESC, unit_id DESC;
    `;

    const result = await pool.query(query, [userId]);

    return result.rows;
};

// 3. Get Unit By ID
const getUnitById = async (unitId, userId) => {
    const query = `
        SELECT *
        FROM units
        WHERE unit_id = $1 AND user_id = $2;
    `;

    const result = await pool.query(query, [unitId, userId]);

    return result.rows[0] || null;
};

// 4. Update Unit
const updateUnit = async (unitId, unitData, userId) => {
    const { unit_name, is_active } = unitData;

    // Check Duplicate Unit (scoped to user)
    if (unit_name) {
        const duplicateQuery = `
            SELECT unit_id
            FROM units
            WHERE user_id = $1
            AND LOWER(TRIM(unit_name)) = LOWER(TRIM($2))
            AND unit_id != $3;
        `;

        const duplicateResult = await pool.query(duplicateQuery, [
            userId,
            unit_name,
            unitId
        ]);

        if (duplicateResult.rows.length > 0) {
            const error = new Error("Unit already exists");
            error.statusCode = 409;
            throw error;
        }
    }

    const query = `
        UPDATE units
        SET
            unit_name = COALESCE($1, unit_name),
            is_active = COALESCE($4, is_active),
            updated_at = CURRENT_TIMESTAMP
        WHERE unit_id = $2 AND user_id = $3
        RETURNING *;
    `;

    const result = await pool.query(query, [
        unit_name ?? null,
        unitId,
        userId,
        is_active ?? null
    ]);

    return result.rows[0] || null;
};

// 5. Delete Unit (Hard Delete)
const deleteUnit = async (unitId, userId) => {
    const query = `
        DELETE FROM units
        WHERE unit_id = $1 AND user_id = $2
        RETURNING *;
    `;

    const result = await pool.query(query, [unitId, userId]);

    return result.rows[0] || null;
};

// 6. Delete A Unit That Was Never Used
const deleteUnitPermanently = (unitId, userId) =>
    deleteIfUnused({
        table: "units",
        idColumn: "unit_id",
        label: "unit",
        usedBy: { table: "items", column: "item_id", noun: "item" }
    }, unitId, userId);

module.exports = {
    deleteUnitPermanently,
    createUnit,
    getAllUnits,
    getUnitById,
    updateUnit,
    deleteUnit
};
