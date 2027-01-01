const pool = require("../config/db");
const deleteIfUnused = require("../utils/deleteIfUnused");
const { buildPagination } = require("../utils/billHelpers");
const { assertValidUpdate, getGstDetailErrors } = require("../utils/validationHelpers");

const SORT_COLUMNS = {
    vendor_name: "vendor_name",
    mobile: "mobile",
    email: "email",
    state: "state",
    is_active: "is_active",
    created_at: "created_at",
    updated_at: "updated_at"
};

// 1. Create Vendor
const createVendor = async (vendorData, userId) => {
    const {
        vendor_name,
        mobile,
        email,
        address,
        gst_number,
        state
    } = vendorData;

    const query = `
        INSERT INTO vendors (
            user_id,
            vendor_name,
            mobile,
            email,
            address,
            gst_number,
            state
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *;
    `;

    const result = await pool.query(query, [
        userId,
        vendor_name,
        mobile ?? null,
        email ?? null,
        address ?? null,
        gst_number ?? null,
        state ?? null
    ]);

    return result.rows[0];
};

// 2. Get All Vendors (with pagination, search, filter, sorting)
const getAllVendors = async (filters, userId) => {
    const { page, limit, search, sortBy, sortOrder, is_active } = filters;
    const offset = (page - 1) * limit;

    const conditions = ["user_id = $1"];
    const params = [userId];

    if (search) {
        params.push(`%${search}%`);
        const idx = params.length;
        conditions.push(
            `(vendor_name ILIKE $${idx} OR mobile ILIKE $${idx} OR email ILIKE $${idx} OR gst_number ILIKE $${idx} OR state ILIKE $${idx})`
        );
    }

    if (is_active !== undefined) {
        params.push(is_active);
        conditions.push(`is_active = $${params.length}`);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;
    const orderColumn = SORT_COLUMNS[sortBy] || "created_at";
    const orderDir = sortOrder === "ASC" ? "ASC" : "DESC";

    const countQuery = `SELECT COUNT(*)::int AS total FROM vendors ${whereClause};`;
    const countResult = await pool.query(countQuery, params);
    const total = countResult.rows[0].total;

    const dataParams = [...params, limit, offset];
    const dataQuery = `
        SELECT *
        FROM vendors
        ${whereClause}
        ORDER BY ${orderColumn} ${orderDir}, vendor_id DESC
        LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length};
    `;

    const dataResult = await pool.query(dataQuery, dataParams);

    return {
        vendors: dataResult.rows,
        pagination: buildPagination(total, page, limit)
    };
};

// 3. Get Vendor By ID
const getVendorById = async (vendorId, userId) => {
    const query = `
        SELECT *
        FROM vendors
        WHERE vendor_id = $1 AND user_id = $2;
    `;

    const result = await pool.query(query, [vendorId, userId]);
    return result.rows[0] || null;
};

// 4. Update Vendor
const updateVendor = async (vendorId, vendorData, userId) => {
    const {
        vendor_name,
        mobile,
        email,
        address,
        gst_number,
        state,
        is_active
    } = vendorData;

    const existing = await getVendorById(vendorId, userId);
    if (!existing) return null;
    assertValidUpdate(
        existing,
        vendorData,
        ["gst_number", "state"],
        getGstDetailErrors
    );

    const query = `
        UPDATE vendors
        SET
            vendor_name = COALESCE($1, vendor_name),
            mobile = CASE WHEN $2::boolean THEN $3 ELSE mobile END,
            email = CASE WHEN $4::boolean THEN $5 ELSE email END,
            address = CASE WHEN $6::boolean THEN $7 ELSE address END,
            gst_number = CASE WHEN $8::boolean THEN $9 ELSE gst_number END,
            state = CASE WHEN $10::boolean THEN $11 ELSE state END,
            is_active = COALESCE($12, is_active),
            updated_at = CURRENT_TIMESTAMP
        WHERE vendor_id = $13 AND user_id = $14
        RETURNING *;
    `;

    const result = await pool.query(query, [
        vendor_name ?? null,
        mobile !== undefined,
        mobile ?? null,
        email !== undefined,
        email ?? null,
        address !== undefined,
        address ?? null,
        gst_number !== undefined,
        gst_number ?? null,
        state !== undefined,
        state ?? null,
        is_active ?? null,
        vendorId,
        userId
    ]);

    return result.rows[0] || null;
};

// 5. Activate / Deactivate Vendor
const updateVendorStatus = async (vendorId, isActive, userId) => {
    const query = `
        UPDATE vendors
        SET
            is_active = $1,
            updated_at = CURRENT_TIMESTAMP
        WHERE vendor_id = $2 AND user_id = $3
        RETURNING *;
    `;

    const result = await pool.query(query, [isActive, vendorId, userId]);
    return result.rows[0] || null;
};

// 6. Delete A Vendor That Was Never Used
const deleteVendorPermanently = (vendorId, userId) =>
    deleteIfUnused({
        table: "vendors",
        idColumn: "vendor_id",
        label: "vendor",
        usedBy: { table: "purchase_bills", column: "purchase_bill_id", noun: "bill" }
    }, vendorId, userId);

module.exports = {
    deleteVendorPermanently,
    createVendor,
    getAllVendors,
    getVendorById,
    updateVendor,
    updateVendorStatus
};
