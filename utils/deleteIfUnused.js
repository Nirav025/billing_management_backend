const pool = require("../config/db");
const AppError = require("./appError");

/**
 * Deletes a record that nothing uses. Otherwise explains what uses it, so the app can offer to
 * deactivate it instead. usage: { table, column, noun } for each table that may refer to it.
 */
const deleteIfUnused = async ({ table, idColumn, label, usedBy }, id, userId) => {
    const existing = await pool.query(
        `SELECT 1 FROM ${table} WHERE ${idColumn} = $1 AND user_id = $2;`,
        [id, userId]
    );
    if (!existing.rows[0]) return null;

    const { table: usedTable, column, noun } = usedBy;
    const usage = await pool.query(
        `SELECT COUNT(DISTINCT ${column})::int AS total FROM ${usedTable} WHERE ${idColumn} = $1;`,
        [id]
    );
    const total = usage.rows[0].total;
    if (total > 0) {
        throw new AppError(
            409,
            `This ${label} is used by ${total} ${noun}${total === 1 ? "" : "s"}, so it cannot be deleted. Deactivate it instead.`
        );
    }

    // A record used between the check and the delete is still protected by its foreign key
    const result = await pool.query(
        `DELETE FROM ${table} WHERE ${idColumn} = $1 AND user_id = $2 RETURNING ${idColumn};`,
        [id, userId]
    );
    return result.rows[0] || null;
};

module.exports = deleteIfUnused;
