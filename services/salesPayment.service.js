const pool = require("../config/db");
const AppError = require("../utils/appError");
const { round2, derivePaymentStatus } = require("../utils/billHelpers");

// What is owed on a bill once its credit notes are taken off
const getAmountOwed = (bill) => round2(Number(bill.grand_total) - Number(bill.credited_amount));

/**
 * Records a payment inside an open transaction. The bill row must be locked already.
 */
const insertSalesPayment = async (client, bill, paymentData) => {
    const {
        payment_date,
        amount,
        payment_method,
        reference_number,
        is_advance
    } = paymentData;

    if (bill.status === "Draft") {
        throw new AppError(409, "Issue the bill before recording a payment");
    }

    if (bill.status === "Cancelled") {
        throw new AppError(409, "Cannot record payment for a cancelled sales bill");
    }

    const currentBalance = round2(bill.balance_due);
    if (bill.status === "Paid" || currentBalance <= 0) {
        throw new AppError(409, "Sales bill is already fully paid");
    }

    const paymentAmount = round2(amount);
    if (paymentAmount <= 0) {
        throw new AppError(400, "Payment amount must be greater than zero");
    }

    if (paymentAmount > currentBalance) {
        throw new AppError(
            409,
            `Payment amount (${paymentAmount}) exceeds remaining balance (${currentBalance})`
        );
    }

    if (payment_date < bill.bill_date && !is_advance) {
        throw new AppError(409, "This payment is dated before the bill. Was it an advance?", [
            { field: "is_advance", message: "Confirm that this payment was an advance" }
        ]);
    }

    const paymentRes = await client.query(
        `INSERT INTO sales_payments (
            sales_bill_id,
            payment_date,
            amount,
            payment_method,
            reference_number
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *;`,
        [bill.sales_bill_id, payment_date, paymentAmount, payment_method, reference_number ?? null]
    );

    const newAmountPaid = round2(Number(bill.amount_paid) + paymentAmount);
    const newBalanceDue = round2(getAmountOwed(bill) - newAmountPaid);
    const newStatus = derivePaymentStatus(getAmountOwed(bill), newAmountPaid);

    await client.query(
        `UPDATE sales_bills
         SET
             amount_paid = $1,
             balance_due = $2,
             status = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE sales_bill_id = $4;`,
        [newAmountPaid, newBalanceDue, newStatus, bill.sales_bill_id]
    );

    return {
        ...paymentRes.rows[0],
        bill_summary: {
            amount_paid: newAmountPaid,
            balance_due: newBalanceDue,
            status: newStatus
        }
    };
};

// 1. Add Payment to a Sales Bill
const addSalesPayment = async (salesBillId, paymentData, userId) => {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const billRes = await client.query(
            `SELECT * FROM sales_bills WHERE sales_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [salesBillId, userId]
        );
        if (!billRes.rows[0]) {
            throw new AppError(404, "Sales bill not found");
        }

        const payment = await insertSalesPayment(client, billRes.rows[0], paymentData);
        await client.query("COMMIT");
        return payment;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 2. Get All Payments for a Sales Bill
const getSalesPaymentsByBillId = async (salesBillId, userId) => {
    const billRes = await pool.query(
        `SELECT sales_bill_id, invoice_number, grand_total, amount_paid, balance_due, status
         FROM sales_bills
         WHERE sales_bill_id = $1 AND user_id = $2;`,
        [salesBillId, userId]
    );

    const bill = billRes.rows[0];
    if (!bill) {
        return null;
    }

    const paymentsRes = await pool.query(
        `SELECT *
         FROM sales_payments
         WHERE sales_bill_id = $1
         ORDER BY payment_date DESC, created_at DESC;`,
        [salesBillId]
    );

    return {
        ...bill,
        payments: paymentsRes.rows
    };
};

// 3. Get Single Sales Payment Details
const getSalesPaymentById = async (salesBillId, paymentId, userId) => {
    const query = `
        SELECT sp.*, sb.invoice_number, sb.grand_total, sb.amount_paid, sb.credited_amount, sb.balance_due, sb.status AS bill_status,
               u.name AS reversed_by_name
        FROM sales_payments sp
        INNER JOIN sales_bills sb ON sp.sales_bill_id = sb.sales_bill_id
        LEFT JOIN users u ON sp.reversed_by = u.user_id
        WHERE sp.sales_bill_id = $1 AND sp.sales_payment_id = $2 AND sb.user_id = $3;
    `;

    const result = await pool.query(query, [salesBillId, paymentId, userId]);
    return result.rows[0] || null;
};

// 4. Reverse a Payment Recorded by Mistake
// The payment row stays as it was recorded; it is only marked as reversed.
const reverseSalesPayment = async (salesBillId, paymentId, reversalReason, userId) => {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Same lock as recording a payment and cancelling, so they run one at a time per bill
        const billRes = await client.query(
            `SELECT * FROM sales_bills WHERE sales_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [salesBillId, userId]
        );
        const bill = billRes.rows[0];

        if (!bill) {
            throw new AppError(404, "Sales bill not found");
        }

        const paymentRes = await client.query(
            `SELECT reversed_at FROM sales_payments WHERE sales_payment_id = $1 AND sales_bill_id = $2;`,
            [paymentId, salesBillId]
        );
        const payment = paymentRes.rows[0];

        if (!payment) {
            throw new AppError(404, "Sales payment not found");
        }

        if (payment.reversed_at) {
            throw new AppError(409, "This payment has already been reversed");
        }

        if (bill.status === "Cancelled") {
            throw new AppError(409, "Payments of a cancelled sales bill cannot be reversed");
        }

        const reversedRes = await client.query(
            `UPDATE sales_payments
             SET
                 reversed_at = CURRENT_TIMESTAMP,
                 reversal_reason = $1,
                 reversed_by = $2
             WHERE sales_payment_id = $3
             RETURNING *;`,
            [reversalReason, userId, paymentId]
        );

        const validRes = await client.query(
            `SELECT COALESCE(SUM(amount), 0) AS total
             FROM sales_payments
             WHERE sales_bill_id = $1 AND reversed_at IS NULL;`,
            [salesBillId]
        );

        const newAmountPaid = round2(validRes.rows[0].total);
        const newBalanceDue = round2(Math.max(getAmountOwed(bill) - newAmountPaid, 0));
        const newStatus = derivePaymentStatus(getAmountOwed(bill), newAmountPaid);

        await client.query(
            `UPDATE sales_bills
             SET
                 amount_paid = $1,
                 balance_due = $2,
                 status = $3,
                 updated_at = CURRENT_TIMESTAMP
             WHERE sales_bill_id = $4 AND user_id = $5;`,
            [newAmountPaid, newBalanceDue, newStatus, salesBillId, userId]
        );

        await client.query("COMMIT");

        return {
            ...reversedRes.rows[0],
            bill_summary: {
                amount_paid: newAmountPaid,
                balance_due: newBalanceDue,
                status: newStatus
            }
        };
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

module.exports = {
    insertSalesPayment,
    addSalesPayment,
    getSalesPaymentsByBillId,
    getSalesPaymentById,
    reverseSalesPayment
};
