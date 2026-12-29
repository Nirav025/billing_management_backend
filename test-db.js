const pool = require("./config/db");

const testConnection = async () => {
    try {
        const result = await pool.query("SELECT NOW()");

        console.log("Database connected successfully!");
        console.log("Current Database Time:", result.rows[0].now);
    } catch (error) {
        console.error("Database connection failed:", error.message);
    } finally {
        await pool.end();
    }
};

testConnection();