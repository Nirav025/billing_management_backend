const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const pool = require("../config/db");

const MIGRATION_FILE = path.resolve(
    __dirname,
    "../models/tenantUniqueConstraints.migration.sql"
);

async function migrateTenantUniqueConstraints() {
    const sql = fs.readFileSync(MIGRATION_FILE, "utf8");
    const client = await pool.connect();

    try {
        // The SQL file itself wraps all DDL in BEGIN ... COMMIT
        await client.query(sql);

        // Verify remaining unique constraints on units, categories, items
        const constraintsRes = await client.query(
            `SELECT t.relname AS table_name, c.conname AS constraint_name
             FROM pg_constraint c
             JOIN pg_class t ON c.conrelid = t.oid
             JOIN pg_namespace n ON t.relnamespace = n.oid
             WHERE n.nspname = 'public'
               AND t.relname IN ('units', 'categories', 'items')
               AND c.contype = 'u'
             ORDER BY t.relname, c.conname;`
        );

        // Verify new per-user unique indexes exist
        const indexesRes = await client.query(
            `SELECT tablename, indexname, indexdef
             FROM pg_indexes
             WHERE schemaname = 'public'
               AND tablename IN ('units', 'categories', 'items')
               AND indexname IN (
                   'idx_units_user_name_unique',
                   'idx_categories_user_name_unique',
                   'idx_items_user_category_name_unique',
                   'idx_items_user_sku_unique'
               )
             ORDER BY tablename, indexname;`
        );

        console.log("SUCCESS: Per-user/business unique constraints migration completed.\n");

        console.log("Remaining table-level UNIQUE constraints:");
        if (constraintsRes.rows.length === 0) {
            console.log("  (none)");
        } else {
            for (const row of constraintsRes.rows) {
                console.log(`  - ${row.table_name}: ${row.constraint_name}`);
            }
        }

        console.log("\nPer-user UNIQUE indexes present:");
        for (const row of indexesRes.rows) {
            console.log(`  - ${row.indexname} ON ${row.tablename}`);
        }
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        console.error("Migration failed:", error.message);
        if (error.code === "23505") {
            console.error(
                "Duplicate records exist within the same user/business. Please resolve duplicates before re-running."
            );
        }
        process.exitCode = 1;
    } finally {
        client.release();
        await pool.end();
    }
}

migrateTenantUniqueConstraints();
