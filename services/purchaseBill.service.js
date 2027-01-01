const pool = require("../config/db");
const AppError = require("../utils/appError");
const {
    round2,
    toDateString,
    calculateBillTotals,
    derivePaymentStatus,
    buildPagination,
    fetchActiveParty,
    fetchItemMap,
    getNextSequenceNumber,
    insertBillItems
} = require("../utils/billHelpers");

const SORT_COLUMNS = {
    purchase_reference_number: "pb.purchase_reference_number",
    vendor_invoice_number: "pb.vendor_invoice_number",
    bill_date: "pb.bill_date",
    due_date: "pb.due_date",
    grand_total: "pb.grand_total",
    balance_due: "pb.balance_due",
    status: "pb.status",
    created_at: "pb.created_at",
    vendor_name: "v.vendor_name"
};

// 1. Get Next Suggested Purchase Reference Number
const getNextReferenceNumber = async (userId) => {
    const nextNumber = await getNextSequenceNumber(
        pool,
        "purchase_bills",
        "purchase_reference_number",
        "PUR",
        false,
        userId
    );

    return { next_reference_number: nextNumber };
};

// 2. Create Purchase Bill
const createPurchaseBill = async (billData, userId) => {
    const {
        vendor_id,
        purchase_reference_number,
        vendor_invoice_number,
        bill_date,
        due_date,
        discount,
        items
    } = billData;

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        await fetchActiveParty(client, "vendors", "vendor_id", vendor_id, "Vendor", userId);

        const itemMap = await fetchItemMap(client, items, userId);
        const computed = calculateBillTotals(items, itemMap, discount, "price");

        const resolvedRefNumber = purchase_reference_number
            ? purchase_reference_number.trim().toUpperCase()
            : await getNextSequenceNumber(
                client,
                "purchase_bills",
                "purchase_reference_number",
                "PUR",
                true,
                userId
            );

        // Enforce per-business purchase reference uniqueness
        const dupRefRes = await client.query(
            `SELECT purchase_bill_id
             FROM purchase_bills
             WHERE user_id = $1
               AND UPPER(TRIM(purchase_reference_number)) = UPPER(TRIM($2))
             LIMIT 1;`,
            [userId, resolvedRefNumber]
        );

        if (dupRefRes.rows.length > 0) {
            throw new AppError(409, "Purchase reference number already exists");
        }

        const billQuery = `
            INSERT INTO purchase_bills (
                user_id,
                vendor_id,
                purchase_reference_number,
                vendor_invoice_number,
                bill_date,
                due_date,
                subtotal,
                discount,
                total_tax,
                grand_total,
                amount_paid,
                balance_due,
                status
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $10, 'Unpaid')
            RETURNING *;
        `;

        const billResult = await client.query(billQuery, [
            userId,
            vendor_id,
            resolvedRefNumber,
            vendor_invoice_number ?? null,
            bill_date,
            due_date ?? null,
            computed.subtotal,
            computed.discount,
            computed.total_tax,
            computed.grand_total
        ]);

        const createdBill = billResult.rows[0];
        const insertedItems = await insertBillItems(
            client,
            "purchase_bill_items",
            "purchase_bill_id",
            createdBill.purchase_bill_id,
            computed.items
        );

        await client.query("COMMIT");

        return {
            ...createdBill,
            items: insertedItems
        };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 3. Get All Purchase Bills
const getAllPurchaseBills = async (filters, userId) => {
    const {
        page,
        limit,
        search,
        sortBy,
        sortOrder,
        status,
        vendor_id,
        startDate,
        endDate
    } = filters;

    const offset = (page - 1) * limit;
    const conditions = ["pb.user_id = $1"];
    const params = [userId];

    if (search) {
        params.push(`%${search}%`);
        const idx = params.length;
        conditions.push(
            `(pb.purchase_reference_number ILIKE $${idx} OR pb.vendor_invoice_number ILIKE $${idx} OR v.vendor_name ILIKE $${idx})`
        );
    }

    if (status) {
        params.push(status);
        conditions.push(`pb.status = $${params.length}`);
    }

    if (vendor_id) {
        params.push(vendor_id);
        conditions.push(`pb.vendor_id = $${params.length}`);
    }

    if (startDate) {
        params.push(startDate);
        conditions.push(`pb.bill_date >= $${params.length}`);
    }

    if (endDate) {
        params.push(endDate);
        conditions.push(`pb.bill_date <= $${params.length}`);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;
    const orderColumn = SORT_COLUMNS[sortBy] || "pb.created_at";
    const orderDir = sortOrder === "ASC" ? "ASC" : "DESC";

    const countQuery = `
        SELECT COUNT(*)::int AS total
        FROM purchase_bills pb
        LEFT JOIN vendors v ON pb.vendor_id = v.vendor_id AND v.user_id = $1
        ${whereClause};
    `;
    const countResult = await pool.query(countQuery, params);
    const total = countResult.rows[0].total;

    const dataParams = [...params, limit, offset];
    const dataQuery = `
        SELECT
            pb.*,
            v.vendor_name,
            v.mobile AS vendor_mobile,
            v.state AS vendor_state
        FROM purchase_bills pb
        LEFT JOIN vendors v ON pb.vendor_id = v.vendor_id AND v.user_id = $1
        ${whereClause}
        ORDER BY ${orderColumn} ${orderDir}, pb.purchase_bill_id DESC
        LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length};
    `;

    const dataResult = await pool.query(dataQuery, dataParams);

    return {
        purchase_bills: dataResult.rows,
        pagination: buildPagination(total, page, limit)
    };
};

// 4. Get Purchase Bill Details
const getPurchaseBillById = async (purchaseBillId, userId) => {
    const billQuery = `
        SELECT
            pb.*,
            v.vendor_name,
            v.mobile AS vendor_mobile,
            v.email AS vendor_email,
            v.address AS vendor_address,
            v.gst_number AS vendor_gst_number,
            v.state AS vendor_state
        FROM purchase_bills pb
        LEFT JOIN vendors v ON pb.vendor_id = v.vendor_id AND v.user_id = $2
        WHERE pb.purchase_bill_id = $1 AND pb.user_id = $2;
    `;

    const billResult = await pool.query(billQuery, [purchaseBillId, userId]);
    const bill = billResult.rows[0];

    if (!bill) {
        return null;
    }

    const itemsResult = await pool.query(
        `SELECT * FROM purchase_bill_items WHERE purchase_bill_id = $1 ORDER BY purchase_bill_item_id ASC;`,
        [purchaseBillId]
    );

    const paymentsResult = await pool.query(
        `SELECT * FROM purchase_payments WHERE purchase_bill_id = $1 ORDER BY payment_date ASC, created_at ASC;`,
        [purchaseBillId]
    );

    return {
        ...bill,
        items: itemsResult.rows,
        payments: paymentsResult.rows
    };
};

// 5. Update Purchase Bill
const updatePurchaseBill = async (purchaseBillId, billData, userId) => {
    const {
        vendor_id,
        vendor_invoice_number,
        bill_date,
        due_date,
        discount,
        items
    } = billData;

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const existingResult = await client.query(
            `SELECT * FROM purchase_bills WHERE purchase_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [purchaseBillId, userId]
        );
        const existingBill = existingResult.rows[0];

        if (!existingBill) {
            await client.query("ROLLBACK");
            return null;
        }

        if (existingBill.status === "Cancelled") {
            throw new AppError(409, "Cancelled bills cannot be edited");
        }

        if (Number(existingBill.amount_paid) > 0 || existingBill.status !== "Unpaid") {
            throw new AppError(409, "Bills with recorded payments cannot be edited");
        }

        const effectiveVendorId = vendor_id ?? existingBill.vendor_id;
        if (vendor_id !== undefined) {
            await fetchActiveParty(client, "vendors", "vendor_id", effectiveVendorId, "Vendor", userId);
        }

        const effectiveVendorInvoiceNumber =
            vendor_invoice_number !== undefined
                ? vendor_invoice_number
                : existingBill.vendor_invoice_number;

        const effectiveBillDate = bill_date ?? toDateString(existingBill.bill_date);
        const existingDueDate = toDateString(existingBill.due_date);
        const effectiveDueDate = due_date !== undefined ? due_date : existingDueDate;

        if (effectiveDueDate && effectiveDueDate < effectiveBillDate) {
            throw new AppError(400, "Due date cannot be earlier than bill date");
        }

        const effectiveDiscount = discount !== undefined
            ? round2(discount)
            : round2(existingBill.discount);

        let subtotal;
        let totalTax;
        let grandTotal;
        let finalItems;

        if (items !== undefined) {
            const itemMap = await fetchItemMap(client, items, userId);
            const computed = calculateBillTotals(items, itemMap, effectiveDiscount, "price");

            await client.query(
                `DELETE FROM purchase_bill_items WHERE purchase_bill_id = $1;`,
                [purchaseBillId]
            );

            finalItems = await insertBillItems(
                client,
                "purchase_bill_items",
                "purchase_bill_id",
                purchaseBillId,
                computed.items
            );

            subtotal = computed.subtotal;
            totalTax = computed.total_tax;
            grandTotal = computed.grand_total;
        } else {
            subtotal = round2(existingBill.subtotal);
            totalTax = round2(existingBill.total_tax);
            const preDiscountTotal = round2(subtotal + totalTax);

            if (effectiveDiscount > preDiscountTotal) {
                throw new AppError(
                    400,
                    `Bill discount (${effectiveDiscount}) cannot exceed total amount (${preDiscountTotal})`
                );
            }

            grandTotal = round2(subtotal - effectiveDiscount + totalTax);

            const existingItemsRes = await client.query(
                `SELECT * FROM purchase_bill_items WHERE purchase_bill_id = $1 ORDER BY purchase_bill_item_id ASC;`,
                [purchaseBillId]
            );
            finalItems = existingItemsRes.rows;
        }

        const amountPaid = round2(existingBill.amount_paid);
        const balanceDue = round2(grandTotal - amountPaid);
        const status = derivePaymentStatus(grandTotal, amountPaid);

        const updateQuery = `
            UPDATE purchase_bills
            SET
                vendor_id = $1,
                vendor_invoice_number = $2,
                bill_date = $3,
                due_date = $4,
                subtotal = $5,
                discount = $6,
                total_tax = $7,
                grand_total = $8,
                balance_due = $9,
                status = $10,
                updated_at = CURRENT_TIMESTAMP
            WHERE purchase_bill_id = $11 AND user_id = $12
            RETURNING *;
        `;

        const updatedRes = await client.query(updateQuery, [
            effectiveVendorId,
            effectiveVendorInvoiceNumber,
            effectiveBillDate,
            effectiveDueDate,
            subtotal,
            effectiveDiscount,
            totalTax,
            grandTotal,
            balanceDue,
            status,
            purchaseBillId,
            userId
        ]);

        await client.query("COMMIT");

        return {
            ...updatedRes.rows[0],
            items: finalItems
        };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 6. Cancel Purchase Bill
const cancelPurchaseBill = async (purchaseBillId, cancellationReason, userId) => {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const existingRes = await client.query(
            `SELECT * FROM purchase_bills WHERE purchase_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [purchaseBillId, userId]
        );
        const bill = existingRes.rows[0];

        if (!bill) {
            await client.query("ROLLBACK");
            return null;
        }

        if (bill.status === "Cancelled") {
            throw new AppError(409, "Purchase bill is already cancelled");
        }

        if (Number(bill.amount_paid) > 0 || bill.status === "Partially Paid" || bill.status === "Paid") {
            throw new AppError(
                409,
                "Partially paid or paid bills cannot be cancelled without an approved refund or adjustment process"
            );
        }

        const cancelQuery = `
            UPDATE purchase_bills
            SET
                status = 'Cancelled',
                cancellation_reason = $1,
                cancelled_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
            WHERE purchase_bill_id = $2 AND user_id = $3
            RETURNING *;
        `;

        const cancelledRes = await client.query(cancelQuery, [cancellationReason, purchaseBillId, userId]);

        await client.query("COMMIT");
        return cancelledRes.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

module.exports = {
    getNextReferenceNumber,
    createPurchaseBill,
    getAllPurchaseBills,
    getPurchaseBillById,
    updatePurchaseBill,
    cancelPurchaseBill
};
