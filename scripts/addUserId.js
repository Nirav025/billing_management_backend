const pool = require("../config/db.js");
require("dotenv").config();

const tables = [
    "customers",
    "vendors",
    "items",
    "categories",
    "units",
    "sales_bills",
    "purchase_bills"
];

async function addUserId() {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Find the initial account
        const userResult = await client.query(
            `SELECT user_id
             FROM users
             WHERE LOWER(email) = LOWER($1)
             AND is_verified = TRUE`,
            [process.env.INITIAL_USER_EMAIL]
        );

        if (userResult.rows.length !== 1) {
            throw new Error(
                "Initial verified user not found or email is not unique."
            );
        }

        const userId = userResult.rows[0].user_id;

        for (const table of tables) {
            // Add user_id if it does not already exist
            await client.query(`
                ALTER TABLE "${table}"
                ADD COLUMN IF NOT EXISTS user_id UUID
            `);

            // Assign existing records to the initial user
            await client.query(
                `UPDATE "${table}"
                 SET user_id = $1
                 WHERE user_id IS NULL`,
                [userId]
            );

            // Make user_id mandatory
            await client.query(`
                ALTER TABLE "${table}"
                ALTER COLUMN user_id SET NOT NULL
            `);

            // Add foreign key if not already present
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

            // Add index
            await client.query(`
                CREATE INDEX IF NOT EXISTS
                "${table}_user_id_idx"
                ON "${table}" (user_id)
            `);

            console.log(`Updated: ${table}`);
        }

        await client.query("COMMIT");

        console.log("User ownership columns added successfully!");

    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Database update failed:", error.message);
    } finally {
        client.release();
        await pool.end();
    }
}

addUserId();