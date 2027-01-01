
const { Pool, types } = require("pg");
require("dotenv").config();

// Keep DATE columns as YYYY-MM-DD text. A Date object would shift them by the server's time zone.
types.setTypeParser(types.builtins.DATE, (value) => value);

const pool = new Pool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: {
        rejectUnauthorized: false
    }
});

module.exports = pool;
