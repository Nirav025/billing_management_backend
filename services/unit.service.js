
const pool = require("../config/db");

// 1. Create Unit
const createUnit = async (unitData) => {
    const { unit_name } = unitData;

    // Check Duplicate Unit
    const duplicateQuery = `
        SELECT unit_id
        FROM units
        WHERE LOWER(TRIM(unit_name)) = LOWER(TRIM($1));
    `;

    const duplicateResult = await pool.query(duplicateQuery, [unit_name]);

    if (duplicateResult.rows.length > 0) {
        const error = new Error("Unit already exists");
        error.statusCode = 409;
        throw error;
    }

    const query = `
        INSERT INTO units (unit_name)
        VALUES ($1)
        RETURNING *;
    `;

    const result = await pool.query(query, [unit_name]);

    return result.rows[0];
};

// 2. Get All Units
const getAllUnits = async () => {
    const query = `
        SELECT *
        FROM units
        ORDER BY unit_id DESC;
    `;

    const result = await pool.query(query);

    return result.rows;
};

// 3. Get Unit By ID
const getUnitById = async (unitId) => {
    const query = `
        SELECT *
        FROM units
        WHERE unit_id = $1;
    `;

    const result = await pool.query(query, [unitId]);

    return result.rows[0] || null;
};

// 4. Update Unit
const updateUnit = async (unitId, unitData) => {
    const { unit_name } = unitData;

    // Check Duplicate Unit
    if (unit_name) {
        const duplicateQuery = `
            SELECT unit_id
            FROM units
            WHERE LOWER(TRIM(unit_name)) = LOWER(TRIM($1))
            AND unit_id != $2;
        `;

        const duplicateResult = await pool.query(duplicateQuery, [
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
            updated_at = CURRENT_TIMESTAMP
        WHERE unit_id = $2
        RETURNING *;
    `;

    const result = await pool.query(query, [
        unit_name ?? null,
        unitId
    ]);

    return result.rows[0] || null;
};

// 5. Delete Unit (Hard Delete)
const deleteUnit = async (unitId) => {
    const query = `
        DELETE FROM units
        WHERE unit_id = $1
        RETURNING *;
    `;

    const result = await pool.query(query, [unitId]);

    return result.rows[0] || null;
};

module.exports = {
    createUnit,
    getAllUnits,
    getUnitById,
    updateUnit,
    deleteUnit
};
