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
    invoice_number: "sb.invoice_number",
    bill_date: "sb.bill_date",
    due_date: "sb.due_date",
    grand_total: "sb.grand_total",
    balance_due: "sb.balance_due",
    status: "sb.status",
    created_at: "sb.created_at",
    customer_name: "c.customer_name"
};

// 1. Get Next Suggested Invoice Number
const getNextInvoiceNumber = async (userId) => {
    const nextNumber = await getNextSequenceNumber(
        pool,
        "sales_bills",
        "invoice_number",
        "SAL",
        false,
        userId
    );

    return { next_invoice_number: nextNumber };
};

// 2. Create Sales Bill
const createSalesBill = async (billData, userId) => {
    const {
        customer_id,
        invoice_number,
        bill_date,
        due_date,
        discount,
        items
    } = billData;

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        await fetchActiveParty(client, "customers", "customer_id", customer_id, "Customer", userId);

        const itemMap = await fetchItemMap(client, items, userId);
        const computed = calculateBillTotals(items, itemMap, discount, "price");

        const resolvedInvoiceNumber = invoice_number
            ? invoice_number.trim().toUpperCase()
            : await getNextSequenceNumber(client, "sales_bills", "invoice_number", "SAL", true, userId);

        // Enforce per-business, per-financial-year invoice uniqueness (April 1 - March 31)
        const dupInvoiceRes = await client.query(
            `SELECT sales_bill_id
             FROM sales_bills
             WHERE user_id = $1
               AND UPPER(TRIM(invoice_number)) = UPPER(TRIM($2))
               AND (
                   CASE
                       WHEN EXTRACT(MONTH FROM bill_date) >= 4
                           THEN EXTRACT(YEAR FROM bill_date)::int
                       ELSE EXTRACT(YEAR FROM bill_date)::int - 1
                   END
               ) = (
                   CASE
                       WHEN EXTRACT(MONTH FROM $3::date) >= 4
                           THEN EXTRACT(YEAR FROM $3::date)::int
                       ELSE EXTRACT(YEAR FROM $3::date)::int - 1
                   END
               )
             LIMIT 1;`,
            [userId, resolvedInvoiceNumber, bill_date]
        );

        if (dupInvoiceRes.rows.length > 0) {
            throw new AppError(409, "Invoice number already exists for this financial year");
        }

        const billQuery = `
            INSERT INTO sales_bills (
                user_id,
                customer_id,
                invoice_number,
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
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $9, 'Unpaid')
            RETURNING *;
        `;

        const billResult = await client.query(billQuery, [
            userId,
            customer_id,
            resolvedInvoiceNumber,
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
            "sales_bill_items",
            "sales_bill_id",
            createdBill.sales_bill_id,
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

// 3. Get All Sales Bills
const getAllSalesBills = async (filters, userId) => {
    const {
        page,
        limit,
        search,
        sortBy,
        sortOrder,
        status,
        customer_id,
        startDate,
        endDate
    } = filters;

    const offset = (page - 1) * limit;
    const conditions = ["sb.user_id = $1"];
    const params = [userId];

    if (search) {
        params.push(`%${search}%`);
        const idx = params.length;
        conditions.push(`(sb.invoice_number ILIKE $${idx} OR c.customer_name ILIKE $${idx})`);
    }

    if (status) {
        params.push(status);
        conditions.push(`sb.status = $${params.length}`);
    }

    if (customer_id) {
        params.push(customer_id);
        conditions.push(`sb.customer_id = $${params.length}`);
    }

    if (startDate) {
        params.push(startDate);
        conditions.push(`sb.bill_date >= $${params.length}`);
    }

    if (endDate) {
        params.push(endDate);
        conditions.push(`sb.bill_date <= $${params.length}`);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;
    const orderColumn = SORT_COLUMNS[sortBy] || "sb.created_at";
    const orderDir = sortOrder === "ASC" ? "ASC" : "DESC";

    const countQuery = `
        SELECT COUNT(*)::int AS total
        FROM sales_bills sb
        LEFT JOIN customers c ON sb.customer_id = c.customer_id AND c.user_id = $1
        ${whereClause};
    `;
    const countResult = await pool.query(countQuery, params);
    const total = countResult.rows[0].total;

    const dataParams = [...params, limit, offset];
    const dataQuery = `
        SELECT
            sb.*,
            c.customer_name,
            c.mobile AS customer_mobile,
            c.state AS customer_state
        FROM sales_bills sb
        LEFT JOIN customers c ON sb.customer_id = c.customer_id AND c.user_id = $1
        ${whereClause}
        ORDER BY ${orderColumn} ${orderDir}, sb.sales_bill_id DESC
        LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length};
    `;

    const dataResult = await pool.query(dataQuery, dataParams);

    return {
        sales_bills: dataResult.rows,
        pagination: buildPagination(total, page, limit)
    };
};

// 4. Get Sales Bill Details
const getSalesBillById = async (salesBillId, userId) => {
    const billQuery = `
        SELECT
            sb.*,
            c.customer_name,
            c.mobile AS customer_mobile,
            c.email AS customer_email,
            c.address AS customer_address,
            c.gst_number AS customer_gst_number,
            c.state AS customer_state
        FROM sales_bills sb
        LEFT JOIN customers c ON sb.customer_id = c.customer_id AND c.user_id = $2
        WHERE sb.sales_bill_id = $1 AND sb.user_id = $2;
    `;

    const billResult = await pool.query(billQuery, [salesBillId, userId]);
    const bill = billResult.rows[0];

    if (!bill) {
        return null;
    }

    const itemsResult = await pool.query(
        `SELECT * FROM sales_bill_items WHERE sales_bill_id = $1 ORDER BY sales_bill_item_id ASC;`,
        [salesBillId]
    );

    const paymentsResult = await pool.query(
        `SELECT * FROM sales_payments WHERE sales_bill_id = $1 ORDER BY payment_date ASC, created_at ASC;`,
        [salesBillId]
    );

    return {
        ...bill,
        items: itemsResult.rows,
        payments: paymentsResult.rows
    };
};

// 5. Update Sales Bill
const updateSalesBill = async (salesBillId, billData, userId) => {
    const {
        customer_id,
        bill_date,
        due_date,
        discount,
        items
    } = billData;

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const existingResult = await client.query(
            `SELECT * FROM sales_bills WHERE sales_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [salesBillId, userId]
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
            throw new AppError(
                409,
                "Bills with recorded payments cannot be edited"
            );
        }

        const effectiveCustomerId = customer_id ?? existingBill.customer_id;
        if (customer_id !== undefined) {
            await fetchActiveParty(client, "customers", "customer_id", effectiveCustomerId, "Customer", userId);
        }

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
                `DELETE FROM sales_bill_items WHERE sales_bill_id = $1;`,
                [salesBillId]
            );

            finalItems = await insertBillItems(
                client,
                "sales_bill_items",
                "sales_bill_id",
                salesBillId,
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
                `SELECT * FROM sales_bill_items WHERE sales_bill_id = $1 ORDER BY sales_bill_item_id ASC;`,
                [salesBillId]
            );
            finalItems = existingItemsRes.rows;
        }

        const amountPaid = round2(existingBill.amount_paid);
        const balanceDue = round2(grandTotal - amountPaid);
        const status = derivePaymentStatus(grandTotal, amountPaid);

        const updateQuery = `
            UPDATE sales_bills
            SET
                customer_id = $1,
                bill_date = $2,
                due_date = $3,
                subtotal = $4,
                discount = $5,
                total_tax = $6,
                grand_total = $7,
                balance_due = $8,
                status = $9,
                updated_at = CURRENT_TIMESTAMP
            WHERE sales_bill_id = $10 AND user_id = $11
            RETURNING *;
        `;

        const updatedRes = await client.query(updateQuery, [
            effectiveCustomerId,
            effectiveBillDate,
            effectiveDueDate,
            subtotal,
            effectiveDiscount,
            totalTax,
            grandTotal,
            balanceDue,
            status,
            salesBillId,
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

// 6. Cancel Sales Bill
const cancelSalesBill = async (salesBillId, cancellationReason, userId) => {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const existingRes = await client.query(
            `SELECT * FROM sales_bills WHERE sales_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [salesBillId, userId]
        );
        const bill = existingRes.rows[0];

        if (!bill) {
            await client.query("ROLLBACK");
            return null;
        }

        if (bill.status === "Cancelled") {
            throw new AppError(409, "Sales bill is already cancelled");
        }

        if (Number(bill.amount_paid) > 0 || bill.status === "Partially Paid" || bill.status === "Paid") {
            throw new AppError(
                409,
                "Partially paid or paid bills cannot be cancelled without an approved refund or adjustment process"
            );
        }

        const cancelQuery = `
            UPDATE sales_bills
            SET
                status = 'Cancelled',
                cancellation_reason = $1,
                cancelled_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
            WHERE sales_bill_id = $2 AND user_id = $3
            RETURNING *;
        `;

        const cancelledRes = await client.query(cancelQuery, [cancellationReason, salesBillId, userId]);

        await client.query("COMMIT");
        return cancelledRes.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 7. Get Print-Friendly Sales Bill Data
const getSalesBillPrintData = async (salesBillId, userId) => {
    const bill = await getSalesBillById(salesBillId, userId);
    if (!bill) {
        return null;
    }

    return {
        bill_info: {
            sales_bill_id: bill.sales_bill_id,
            invoice_number: bill.invoice_number,
            bill_date: bill.bill_date,
            due_date: bill.due_date,
            status: bill.status,
            cancellation_reason: bill.cancellation_reason,
            cancelled_at: bill.cancelled_at
        },
        customer: {
            customer_id: bill.customer_id,
            customer_name: bill.customer_name,
            mobile: bill.customer_mobile,
            email: bill.customer_email,
            address: bill.customer_address,
            gst_number: bill.customer_gst_number,
            state: bill.customer_state
        },
        items: bill.items,
        summary: {
            subtotal: bill.subtotal,
            discount: bill.discount,
            total_tax: bill.total_tax,
            grand_total: bill.grand_total,
            amount_paid: bill.amount_paid,
            balance_due: bill.balance_due
        },
        payments: bill.payments
    };
};

module.exports = {
    getNextInvoiceNumber,
    createSalesBill,
    getAllSalesBills,
    getSalesBillById,
    updateSalesBill,
    cancelSalesBill,
    getSalesBillPrintData
};
