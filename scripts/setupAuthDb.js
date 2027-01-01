require("dotenv").config();
const pool = require("../config/db");

const BUSINESS_TABLES = [
    "customers",
    "vendors",
    "items",
    "categories",
    "units",
    "sales_bills",
    "purchase_bills"
];

const AUTH_TABLES = [
    "users",
    "email_otps",
    "refresh_tokens",
    "password_reset_tokens"
];

async function setupAuthDb() {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        await client.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto;`);

        // 1. users
        await client.query(`
            CREATE TABLE IF NOT EXISTS users (
                user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                name VARCHAR(150) NOT NULL,
                email VARCHAR(150) NOT NULL UNIQUE,
                password_hash VARCHAR(255) NOT NULL,
                is_verified BOOLEAN NOT NULL DEFAULT FALSE,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);
        await client.query(`
            CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower
            ON users (LOWER(email));
        `);

        // 2. email_otps
        await client.query(`
            CREATE TABLE IF NOT EXISTS email_otps (
                otp_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
                otp_hash VARCHAR(255) NOT NULL,
                expires_at TIMESTAMPTZ NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                verified_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_email_otps_user_id ON email_otps(user_id);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_email_otps_expires_at ON email_otps(expires_at);`);

        // 3. refresh_tokens
        await client.query(`
            CREATE TABLE IF NOT EXISTS refresh_tokens (
                refresh_token_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
                token_hash VARCHAR(255) NOT NULL UNIQUE,
                expires_at TIMESTAMPTZ NOT NULL,
                revoked_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at ON refresh_tokens(expires_at);`);

        // 4. password_reset_tokens
        await client.query(`
            CREATE TABLE IF NOT EXISTS password_reset_tokens (
                reset_token_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
                token_hash VARCHAR(255) NOT NULL UNIQUE,
                expires_at TIMESTAMPTZ NOT NULL,
                used_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        `);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id ON password_reset_tokens(user_id);`);
        await client.query(`CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expires_at ON password_reset_tokens(expires_at);`);

        // 5. Add nullable user_id column, FK, and index to each top-level business table
        for (const table of BUSINESS_TABLES) {
            await client.query(`
                ALTER TABLE "${table}"
                ADD COLUMN IF NOT EXISTS user_id UUID;
            `);

            await client.query(`
                DO $$
                BEGIN
                    IF NOT EXISTS (
                        SELECT 1
                        FROM pg_constraint
                        WHERE conname = '${table}_user_id_fkey'
                    ) THEN
                        ALTER TABLE "${table}"
                        ADD CONSTRAINT "${table}_user_id_fkey"
                        FOREIGN KEY (user_id)
                        REFERENCES users(user_id)
                        ON DELETE RESTRICT;
                    END IF;
                END $$;
            `);

            await client.query(`
                CREATE INDEX IF NOT EXISTS "idx_${table}_user_id"
                ON "${table}" (user_id);
            `);
        }

        await client.query("COMMIT");
        console.log("SUCCESS: Auth tables and nullable user_id columns created/verified.\n");

        // --- Verification Report ---
        const authTablesRes = await pool.query(
            `SELECT table_name
             FROM information_schema.tables
             WHERE table_schema = 'public'
               AND table_name = ANY($1::text[])
             ORDER BY table_name;`,
            [AUTH_TABLES]
        );
        console.log("Auth tables present:", authTablesRes.rows.map((r) => r.table_name).join(", "));

        const colsRes = await pool.query(
            `SELECT table_name, column_name, data_type, is_nullable
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND column_name = 'user_id'
               AND table_name = ANY($1::text[])
             ORDER BY table_name;`,
            [BUSINESS_TABLES]
        );
        console.log("\nuser_id columns on business tables:");
        for (const row of colsRes.rows) {
            console.log(`  - ${row.table_name}.${row.column_name} (${row.data_type}, nullable=${row.is_nullable})`);
        }

        const fkRes = await pool.query(
            `SELECT conname, conrelid::regclass AS table_name
             FROM pg_constraint
             WHERE contype = 'f'
               AND conname LIKE '%_user_id_fkey'
             ORDER BY conname;`
        );
        console.log("\nForeign keys present:");
        for (const row of fkRes.rows) {
            console.log(`  - ${row.conname} (${row.table_name})`);
        }

        const idxRes = await pool.query(
            `SELECT indexname, tablename
             FROM pg_indexes
             WHERE schemaname = 'public'
               AND (
                 indexname LIKE 'idx_%_user_id'
                 OR indexname LIKE 'idx_%_expires_at'
                 OR indexname = 'idx_users_email_lower'
               )
             ORDER BY tablename, indexname;`
        );
        console.log("\nIndexes present:");
        for (const row of idxRes.rows) {
            console.log(`  - ${row.indexname} ON ${row.tablename}`);
        }

        console.log("\nExisting record counts & unassigned (NULL user_id) counts:");
        for (const table of BUSINESS_TABLES) {
            const countRes = await pool.query(
                `SELECT
                    COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE user_id IS NULL)::int AS unassigned
                 FROM "${table}";`
            );
            const { total, unassigned } = countRes.rows[0];
            console.log(`  - ${table}: total=${total}, unassigned=${unassigned}`);
        }
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        console.error("Database setup failed:", error.message);
        process.exitCode = 1;
    } finally {
        client.release();
        await pool.end();
    }
}

setupAuthDb();
