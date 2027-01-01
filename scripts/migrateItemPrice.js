const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const pool = require("../config/db");

const MIGRATION_FILE = path.resolve(__dirname, "../models/itemPrice.migration.sql");

async function migrateItemPrice() {
    const sql = fs.readFileSync(MIGRATION_FILE, "utf8");
    const client = await pool.connect();

    try {
        // The SQL file itself wraps all DDL/DML in BEGIN ... COMMIT
        await client.query(sql);

        // Verify resulting items table price columns
        const colsRes = await client.query(
            `SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'items'
               AND column_name IN ('price', 'selling_price', 'purchase_price')
             ORDER BY column_name;`
        );

        const countRes = await client.query(
            `SELECT COUNT(*)::int AS total_items FROM items;`
        );

        console.log("SUCCESS: Item price migration completed.");
        console.log("Total items preserved:", countRes.rows[0].total_items);
        console.log("Columns present on items:");
        for (const row of colsRes.rows) {
            console.log(
                `  - ${row.column_name} (${row.data_type}(${row.numeric_precision},${row.numeric_scale}), nullable=${row.is_nullable})`
            );
        }
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        console.error("Migration failed:", error.message);
        process.exitCode = 1;
    } finally {
        client.release();
        await pool.end();
    }
}

migrateItemPrice();
