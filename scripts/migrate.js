// Applies the database migrations below: npm run migrate
// Every file must be safe to run more than once. Add new migration files to the end of the list.
const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const pool = require("../config/db");

const MIGRATIONS = [
    "billPartySnapshot.migration.sql",
    "supplierDetails.migration.sql",
    "paymentReversal.migration.sql",
    "taxSplit.migration.sql",
    "qaCompletion.migration.sql"
];

async function migrate() {
    const client = await pool.connect();

    try {
        await client.query("SET lock_timeout = '5s';");
        for (const file of MIGRATIONS) {
            const sql = fs.readFileSync(path.resolve(__dirname, "../models", file), "utf8");
            await client.query(sql);
            console.log(`OK: ${file}`);
        }
        console.log("Database is up to date.");
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        console.error("Migration failed:", error.message);
        process.exitCode = 1;
    } finally {
        client.release();
        await pool.end();
    }
}

migrate();
