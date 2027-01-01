const pool = require("../config/db");
const AppError = require("../utils/appError");
const { round2, derivePaymentStatus } = require("../utils/billHelpers");

// 1. Add Payment to a Sales Bill
const addSalesPayment = async (salesBillId, paymentData, userId) => {
    const {
        payment_date,
        amount,
        payment_method,
        reference_number
    } = paymentData;

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const billRes = await client.query(
            `SELECT * FROM sales_bills WHERE sales_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [salesBillId, userId]
        );
        const bill = billRes.rows[0];

        if (!bill) {
            throw new AppError(404, "Sales bill not found");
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

        const insertPaymentQuery = `
            INSERT INTO sales_payments (
                sales_bill_id,
                payment_date,
                amount,
                payment_method,
                reference_number
            )
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *;
        `;

        const paymentRes = await client.query(insertPaymentQuery, [
            salesBillId,
            payment_date,
            paymentAmount,
            payment_method,
            reference_number ?? null
        ]);

        const newAmountPaid = round2(Number(bill.amount_paid) + paymentAmount);
        const newBalanceDue = round2(Number(bill.grand_total) - newAmountPaid);
        const newStatus = derivePaymentStatus(bill.grand_total, newAmountPaid);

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
            ...paymentRes.rows[0],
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
        SELECT sp.*, sb.invoice_number, sb.grand_total, sb.amount_paid, sb.balance_due, sb.status AS bill_status
        FROM sales_payments sp
        INNER JOIN sales_bills sb ON sp.sales_bill_id = sb.sales_bill_id
        WHERE sp.sales_bill_id = $1 AND sp.sales_payment_id = $2 AND sb.user_id = $3;
    `;

    const result = await pool.query(query, [salesBillId, paymentId, userId]);
    return result.rows[0] || null;
};

module.exports = {
    addSalesPayment,
    getSalesPaymentsByBillId,
    getSalesPaymentById
};
