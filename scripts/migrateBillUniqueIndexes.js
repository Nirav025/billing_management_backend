const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const pool = require("../config/db");

const MIGRATION_FILE = path.resolve(
    __dirname,
    "../models/billUniqueIndexes.migration.sql"
);

async function migrateBillUniqueIndexes() {
    const sql = fs.readFileSync(MIGRATION_FILE, "utf8");
    const client = await pool.connect();

    try {
        await client.query(sql);

        const indexesRes = await client.query(
            `SELECT tablename, indexname
             FROM pg_indexes
             WHERE schemaname = 'public'
               AND indexname IN (
                   'idx_sales_bills_user_fy_invoice_unique',
                   'idx_purchase_bills_user_ref_unique'
               )
             ORDER BY tablename, indexname;`
        );

        const countsRes = await client.query(
            `SELECT
                (SELECT COUNT(*)::int FROM sales_bills) AS sales_bills,
                (SELECT COUNT(*)::int FROM purchase_bills) AS purchase_bills;`
        );

        console.log("SUCCESS: Bill unique indexes migration completed.");
        console.log(
            `Records preserved: sales_bills=${countsRes.rows[0].sales_bills}, purchase_bills=${countsRes.rows[0].purchase_bills}`
        );
        console.log("Indexes present:");
        for (const row of indexesRes.rows) {
            console.log(`  - ${row.indexname} ON ${row.tablename}`);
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

migrateBillUniqueIndexes();
