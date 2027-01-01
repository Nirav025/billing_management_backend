const pool = require("../config/db");
const deleteIfUnused = require("../utils/deleteIfUnused");
const AppError = require("../utils/appError");
const { buildPagination } = require("../utils/billHelpers");
const { assertValidUpdate } = require("../utils/validationHelpers");
const { getCustomerGstErrors } = require("../validations/customer.validation");

/**
 * Finds a saved customer with the same GSTIN or mobile number. Mobile numbers are compared by
 * their last ten digits, so +91 and spaces make no difference.
 */
const findDuplicateCustomer = async ({ mobile, gst_number: gstin }, userId, excludedId = null) => {
    const mobileDigits = String(mobile ?? "").replace(/\D/g, "").slice(-10);
    if (!gstin && !mobileDigits) return null;

    const result = await pool.query(
        `SELECT customer_id, customer_name, mobile, gst_number, state, is_active, gst_number = $2 AS same_gstin
         FROM customers
         WHERE user_id = $1
           AND customer_id IS DISTINCT FROM $4
           AND (gst_number = $2
                OR ($3 <> '' AND RIGHT(REGEXP_REPLACE(mobile, '\\D', '', 'g'), 10) = $3))
         ORDER BY is_active DESC, (gst_number = $2) DESC NULLS LAST, created_at
         LIMIT 1;`,
        [userId, gstin ?? null, mobileDigits, excludedId]
    );
    return result.rows[0] || null;
};

const assertNoDuplicateCustomer = async (details, userId, excludedId) => {
    const duplicate = await findDuplicateCustomer(details, userId, excludedId);
    if (!duplicate) return;

    const { same_gstin: isSameGstin, ...customer } = duplicate;
    throw new AppError(
        409,
        `${customer.customer_name} is already saved with this ${isSameGstin ? "GSTIN" : "mobile number"}`,
        null,
        { duplicate_customer: customer }
    );
};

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
        state,
        allow_duplicate: isDuplicateAllowed
    } = customerData;

    if (!isDuplicateAllowed) {
        await assertNoDuplicateCustomer(customerData, userId);
    }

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

    const existing = await getCustomerById(customerId, userId);
    if (!existing) return null;
    assertValidUpdate(
        existing,
        customerData,
        ["gst_number", "pan_number", "state", "address", "is_gst_registered"],
        getCustomerGstErrors
    );

    // Only a newly entered number is checked, so customers saved earlier stay editable
    if (!customerData.allow_duplicate) {
        await assertNoDuplicateCustomer({
            mobile: mobile !== existing.mobile ? mobile : null,
            gst_number: gst_number !== existing.gst_number ? gst_number : null
        }, userId, customerId);
    }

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

// 6. Delete A Customer That Was Never Used
const deleteCustomerPermanently = (customerId, userId) =>
    deleteIfUnused({
        table: "customers",
        idColumn: "customer_id",
        label: "customer",
        usedBy: { table: "sales_bills", column: "sales_bill_id", noun: "bill" }
    }, customerId, userId);

module.exports = {
    deleteCustomerPermanently,
    createCustomer,
    getAllCustomers,
    getCustomerById,
    updateCustomer,
    updateCustomerStatus
};
