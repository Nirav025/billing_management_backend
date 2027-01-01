const pool = require("../config/db");
const { buildPagination } = require("../utils/billHelpers");

const SORT_COLUMNS = {
    customer_name: "customer_name",
    mobile: "mobile",
    email: "email",
    state: "state",
    is_active: "is_active",
    created_at: "created_at",
    updated_at: "updated_at"
};

const maskIdentifier = (value) => {
    if (!value) return value;
    const str = String(value);
    if (str.length <= 4) return "*".repeat(str.length);
    return `${"*".repeat(str.length - 4)}${str.slice(-4)}`;
};

const maskSensitiveListFields = (customer) => ({
    ...customer,
    adhar_number: maskIdentifier(customer.adhar_number),
    pan_number: maskIdentifier(customer.pan_number)
});

// 1. Create Customer
const createCustomer = async (customerData, userId) => {
    const {
        customer_name,
        mobile,
        email,
        address,
        gst_number,
        adhar_number,
        pan_number,
        state
    } = customerData;

    const query = `
        INSERT INTO customers (
            user_id,
            customer_name,
            mobile,
            email,
            address,
            gst_number,
            adhar_number,
            pan_number,
            state
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *;
    `;

    const result = await pool.query(query, [
        userId,
        customer_name,
        mobile ?? null,
        email ?? null,
        address ?? null,
        gst_number ?? null,
        adhar_number ?? null,
        pan_number ?? null,
        state ?? null
    ]);

    return result.rows[0];
};

// 2. Get All Customers (with pagination, search, filter, sorting)
const getAllCustomers = async (filters, userId) => {
    const { page, limit, search, sortBy, sortOrder, is_active } = filters;
    const offset = (page - 1) * limit;

    const conditions = ["user_id = $1"];
    const params = [userId];

    if (search) {
        params.push(`%${search}%`);
        const idx = params.length;
        conditions.push(
            `(customer_name ILIKE $${idx} OR mobile ILIKE $${idx} OR email ILIKE $${idx} OR gst_number ILIKE $${idx} OR state ILIKE $${idx})`
        );
    }

    if (is_active !== undefined) {
        params.push(is_active);
        conditions.push(`is_active = $${params.length}`);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;
    const orderColumn = SORT_COLUMNS[sortBy] || "created_at";
    const orderDir = sortOrder === "ASC" ? "ASC" : "DESC";

    const countQuery = `SELECT COUNT(*)::int AS total FROM customers ${whereClause};`;
    const countResult = await pool.query(countQuery, params);
    const total = countResult.rows[0].total;

    const dataParams = [...params, limit, offset];
    const dataQuery = `
        SELECT *
        FROM customers
        ${whereClause}
        ORDER BY ${orderColumn} ${orderDir}, customer_id DESC
        LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length};
    `;

    const dataResult = await pool.query(dataQuery, dataParams);

    return {
        customers: dataResult.rows.map(maskSensitiveListFields),
        pagination: buildPagination(total, page, limit)
    };
};

// 3. Get Customer By ID
const getCustomerById = async (customerId, userId) => {
    const query = `
        SELECT *
        FROM customers
        WHERE customer_id = $1 AND user_id = $2;
    `;

    const result = await pool.query(query, [customerId, userId]);
    return result.rows[0] || null;
};

// 4. Update Customer
const updateCustomer = async (customerId, customerData, userId) => {
    const {
        customer_name,
        mobile,
        email,
        address,
        gst_number,
        adhar_number,
        pan_number,
        state,
        is_active
    } = customerData;

    const query = `
        UPDATE customers
        SET
            customer_name = COALESCE($1, customer_name),
            mobile = CASE WHEN $2::boolean THEN $3 ELSE mobile END,
            email = CASE WHEN $4::boolean THEN $5 ELSE email END,
            address = CASE WHEN $6::boolean THEN $7 ELSE address END,
            gst_number = CASE WHEN $8::boolean THEN $9 ELSE gst_number END,
            adhar_number = CASE WHEN $10::boolean THEN $11 ELSE adhar_number END,
            pan_number = CASE WHEN $12::boolean THEN $13 ELSE pan_number END,
            state = CASE WHEN $14::boolean THEN $15 ELSE state END,
            is_active = COALESCE($16, is_active),
            updated_at = CURRENT_TIMESTAMP
        WHERE customer_id = $17 AND user_id = $18
        RETURNING *;
    `;

    const result = await pool.query(query, [
        customer_name ?? null,
        mobile !== undefined,
        mobile ?? null,
        email !== undefined,
        email ?? null,
        address !== undefined,
        address ?? null,
        gst_number !== undefined,
        gst_number ?? null,
        adhar_number !== undefined,
        adhar_number ?? null,
        pan_number !== undefined,
        pan_number ?? null,
        state !== undefined,
        state ?? null,
        is_active ?? null,
        customerId,
        userId
    ]);

    return result.rows[0] || null;
};

// 5. Activate / Deactivate Customer
const updateCustomerStatus = async (customerId, isActive, userId) => {
    const query = `
        UPDATE customers
        SET
            is_active = $1,
            updated_at = CURRENT_TIMESTAMP
        WHERE customer_id = $2 AND user_id = $3
        RETURNING *;
    `;

    const result = await pool.query(query, [isActive, customerId, userId]);
    return result.rows[0] || null;
};

module.exports = {
    createCustomer,
    getAllCustomers,
    getCustomerById,
    updateCustomer,
    updateCustomerStatus
};
