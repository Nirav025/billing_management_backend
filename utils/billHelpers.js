const AppError = require("./appError");

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const toDateString = (value) => {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    return String(value).slice(0, 10);
};

/**
 * Computes bill and line-item totals on the backend from authoritative item master records.
 * Applies Section 11.2 formulas:
 * - taxable_base = (quantity * unit_price) - item_discount
 * - tax_amount = taxable_base * gst_rate / 100
 * - line_total = taxable_base + tax_amount
 * - subtotal = sum(taxable_base)
 * - total_tax = sum(tax_amount)
 * - grand_total = subtotal - bill_discount + total_tax
 */
const calculateBillTotals = (requestItems, itemMap, billDiscount = 0, priceField = "price") => {
    let subtotal = 0;
    let totalTax = 0;
    const computedItems = [];

    for (const reqItem of requestItems) {
        const masterItem = itemMap.get(reqItem.item_id);
        if (!masterItem) {
            throw new AppError(404, `Item not found: ${reqItem.item_id}`);
        }
        if (!masterItem.is_active) {
            throw new AppError(409, `Inactive item cannot be used in a bill: ${masterItem.item_name}`);
        }

        const quantity = round2(reqItem.quantity);
        const unitPrice = round2(
            reqItem.unit_price !== undefined ? reqItem.unit_price : Number(masterItem[priceField])
        );
        const itemDiscount = round2(reqItem.discount ?? 0);
        const gstRate = round2(
            reqItem.gst_rate !== undefined ? reqItem.gst_rate : Number(masterItem.gst_rate ?? 0)
        );

        const lineBase = round2(quantity * unitPrice);
        if (itemDiscount > lineBase) {
            throw new AppError(
                400,
                `Item discount (${itemDiscount}) cannot exceed line total (${lineBase}) for item ${masterItem.item_name}`
            );
        }

        const taxableBase = round2(lineBase - itemDiscount);
        const taxAmount = round2((taxableBase * gstRate) / 100);
        const lineTotal = round2(taxableBase + taxAmount);

        subtotal = round2(subtotal + taxableBase);
        totalTax = round2(totalTax + taxAmount);

        computedItems.push({
            item_id: masterItem.item_id,
            item_name: masterItem.item_name,
            quantity,
            unit: (masterItem.unit_name || "PCS").slice(0, 30),
            unit_price: unitPrice,
            discount: itemDiscount,
            gst_rate: gstRate,
            tax_amount: taxAmount,
            line_total: lineTotal
        });
    }

    const normalizedBillDiscount = round2(billDiscount ?? 0);
    const preDiscountTotal = round2(subtotal + totalTax);
    if (normalizedBillDiscount > preDiscountTotal) {
        throw new AppError(
            400,
            `Bill discount (${normalizedBillDiscount}) cannot exceed total amount (${preDiscountTotal})`
        );
    }

    const grandTotal = round2(subtotal - normalizedBillDiscount + totalTax);

    return {
        subtotal,
        discount: normalizedBillDiscount,
        total_tax: totalTax,
        grand_total: grandTotal,
        items: computedItems
    };
};

/**
 * Derives payment status from grand_total and amount_paid.
 */
const derivePaymentStatus = (grandTotal, amountPaid) => {
    const total = round2(grandTotal);
    const paid = round2(amountPaid);

    if (paid <= 0) return "Unpaid";
    if (paid >= total) return "Paid";
    return "Partially Paid";
};

/**
 * Formats sequential bill numbers like SAL-000001 or PUR-000001.
 */
const formatSequenceNumber = (prefix, nextNumber) =>
    `${prefix}-${String(nextNumber).padStart(6, "0")}`;

/**
 * Builds pagination metadata object.
 */
const buildPagination = (total, page, limit) => ({
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 0
});

/**
 * Fetches a customer or vendor owned by the user and ensures it exists and is active.
 */
const fetchActiveParty = async (db, table, idColumn, idValue, label, userId) => {
    const result = await db.query(
        `SELECT * FROM ${table} WHERE ${idColumn} = $1 AND user_id = $2;`,
        [idValue, userId]
    );
    const party = result.rows[0];
    if (!party) {
        throw new AppError(404, `${label} not found`);
    }
    if (!party.is_active) {
        throw new AppError(409, `Inactive ${label.toLowerCase()} cannot be used in a bill`);
    }
    return party;
};

/**
 * Fetches master item records owned by the user with unit_name for all requested items.
 */
const fetchItemMap = async (db, requestItems, userId) => {
    const uniqueIds = [...new Set(requestItems.map((item) => item.item_id))];
    const result = await db.query(
        `SELECT i.*, u.unit_name
         FROM items i
         LEFT JOIN units u ON i.unit_id = u.unit_id AND u.user_id = $2
         WHERE i.item_id = ANY($1::uuid[]) AND i.user_id = $2;`,
        [uniqueIds, userId]
    );

    const itemMap = new Map();
    for (const row of result.rows) {
        itemMap.set(row.item_id, row);
    }
    return itemMap;
};

/**
 * Computes next sequential bill/reference number for the user, optionally acquiring a transaction-scoped advisory lock.
 */
const getNextSequenceNumber = async (db, table, column, prefix, acquireLock = false, userId) => {
    if (acquireLock) {
        await db.query("SELECT pg_advisory_xact_lock(hashtext($1));", [`${table}_${column}_${userId}`]);
    }

    const pattern = `^${prefix}-(\\d+)$`;
    const matchPattern = `^${prefix}-\\d+$`;
    const result = await db.query(
        `SELECT COALESCE(MAX(CAST(SUBSTRING(${column} FROM $1) AS INTEGER)), 0) + 1 AS next_num
         FROM ${table}
         WHERE user_id = $3
           AND ${column} ~ $2;`,
        [pattern, matchPattern, userId]
    );

    return formatSequenceNumber(prefix, result.rows[0].next_num);
};

/**
 * Inserts line items for a sales or purchase bill inside an open transaction.
 */
const insertBillItems = async (client, table, fkColumn, billId, items) => {
    const inserted = [];
    const query = `
        INSERT INTO ${table} (
            ${fkColumn},
            item_id,
            item_name,
            quantity,
            unit,
            unit_price,
            discount,
            gst_rate,
            tax_amount,
            line_total
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING *;
    `;

    for (const item of items) {
        const res = await client.query(query, [
            billId,
            item.item_id,
            item.item_name,
            item.quantity,
            item.unit,
            item.unit_price,
            item.discount,
            item.gst_rate,
            item.tax_amount,
            item.line_total
        ]);
        inserted.push(res.rows[0]);
    }

    return inserted;
};

module.exports = {
    round2,
    toDateString,
    calculateBillTotals,
    derivePaymentStatus,
    formatSequenceNumber,
    buildPagination,
    fetchActiveParty,
    fetchItemMap,
    getNextSequenceNumber,
    insertBillItems
};
