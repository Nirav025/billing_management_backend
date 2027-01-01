const pool = require("../config/db");
const AppError = require("../utils/appError");
const { round2, derivePaymentStatus } = require("../utils/billHelpers");

/**
 * Records a payment inside an open transaction. The bill row must be locked already.
 */
const insertPurchasePayment = async (client, bill, paymentData) => {
    const {
        payment_date,
        amount,
        payment_method,
        reference_number,
        is_advance
    } = paymentData;

    if (bill.status === "Cancelled") {
        throw new AppError(409, "Cannot record payment for a cancelled purchase bill");
    }

    const currentBalance = round2(bill.balance_due);
    if (bill.status === "Paid" || currentBalance <= 0) {
        throw new AppError(409, "Purchase bill is already fully paid");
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
        `INSERT INTO purchase_payments (
            purchase_bill_id,
            payment_date,
            amount,
            payment_method,
            reference_number
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING *;`,
        [bill.purchase_bill_id, payment_date, paymentAmount, payment_method, reference_number ?? null]
    );

    const newAmountPaid = round2(Number(bill.amount_paid) + paymentAmount);
    const newBalanceDue = round2(Number(bill.grand_total) - newAmountPaid);
    const newStatus = derivePaymentStatus(bill.grand_total, newAmountPaid);

    await client.query(
        `UPDATE purchase_bills
         SET
             amount_paid = $1,
             balance_due = $2,
             status = $3,
             updated_at = CURRENT_TIMESTAMP
         WHERE purchase_bill_id = $4;`,
        [newAmountPaid, newBalanceDue, newStatus, bill.purchase_bill_id]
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

// 1. Add Vendor Payment to a Purchase Bill
const addPurchasePayment = async (purchaseBillId, paymentData, userId) => {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const billRes = await client.query(
            `SELECT * FROM purchase_bills WHERE purchase_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [purchaseBillId, userId]
        );
        if (!billRes.rows[0]) {
            throw new AppError(404, "Purchase bill not found");
        }

        const payment = await insertPurchasePayment(client, billRes.rows[0], paymentData);
        await client.query("COMMIT");
        return payment;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 2. Get All Payments for a Purchase Bill
const getPurchasePaymentsByBillId = async (purchaseBillId, userId) => {
    const billRes = await pool.query(
        `SELECT purchase_bill_id, purchase_reference_number, grand_total, amount_paid, balance_due, status
         FROM purchase_bills
         WHERE purchase_bill_id = $1 AND user_id = $2;`,
        [purchaseBillId, userId]
    );

    const bill = billRes.rows[0];
    if (!bill) {
        return null;
    }

    const paymentsRes = await pool.query(
        `SELECT *
         FROM purchase_payments
         WHERE purchase_bill_id = $1
         ORDER BY payment_date DESC, created_at DESC;`,
        [purchaseBillId]
    );

    return {
        ...bill,
        payments: paymentsRes.rows
    };
};

// 3. Get Single Purchase Payment Details
const getPurchasePaymentById = async (purchaseBillId, paymentId, userId) => {
    const query = `
        SELECT pp.*, pb.purchase_reference_number, pb.grand_total, pb.amount_paid, pb.balance_due, pb.status AS bill_status,
               u.name AS reversed_by_name
        FROM purchase_payments pp
        INNER JOIN purchase_bills pb ON pp.purchase_bill_id = pb.purchase_bill_id
        LEFT JOIN users u ON pp.reversed_by = u.user_id
        WHERE pp.purchase_bill_id = $1 AND pp.purchase_payment_id = $2 AND pb.user_id = $3;
    `;

    const result = await pool.query(query, [purchaseBillId, paymentId, userId]);
    return result.rows[0] || null;
};

// 4. Reverse a Payment Recorded by Mistake
// The payment row stays as it was recorded; it is only marked as reversed.
const reversePurchasePayment = async (purchaseBillId, paymentId, reversalReason, userId) => {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Same lock as recording a payment and cancelling, so they run one at a time per bill
        const billRes = await client.query(
            `SELECT * FROM purchase_bills WHERE purchase_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [purchaseBillId, userId]
        );
        const bill = billRes.rows[0];

        if (!bill) {
            throw new AppError(404, "Purchase bill not found");
        }

        const paymentRes = await client.query(
            `SELECT reversed_at FROM purchase_payments WHERE purchase_payment_id = $1 AND purchase_bill_id = $2;`,
            [paymentId, purchaseBillId]
        );
        const payment = paymentRes.rows[0];

        if (!payment) {
            throw new AppError(404, "Purchase payment not found");
        }

        if (payment.reversed_at) {
            throw new AppError(409, "This payment has already been reversed");
        }

        if (bill.status === "Cancelled") {
            throw new AppError(409, "Payments of a cancelled purchase bill cannot be reversed");
        }

        const reversedRes = await client.query(
            `UPDATE purchase_payments
             SET
                 reversed_at = CURRENT_TIMESTAMP,
                 reversal_reason = $1,
                 reversed_by = $2
             WHERE purchase_payment_id = $3
             RETURNING *;`,
            [reversalReason, userId, paymentId]
        );

        const validRes = await client.query(
            `SELECT COALESCE(SUM(amount), 0) AS total
             FROM purchase_payments
             WHERE purchase_bill_id = $1 AND reversed_at IS NULL;`,
            [purchaseBillId]
        );

        const newAmountPaid = round2(validRes.rows[0].total);
        const newBalanceDue = round2(Number(bill.grand_total) - newAmountPaid);
        const newStatus = derivePaymentStatus(bill.grand_total, newAmountPaid);

        await client.query(
            `UPDATE purchase_bills
             SET
                 amount_paid = $1,
                 balance_due = $2,
                 status = $3,
                 updated_at = CURRENT_TIMESTAMP
             WHERE purchase_bill_id = $4 AND user_id = $5;`,
            [newAmountPaid, newBalanceDue, newStatus, purchaseBillId, userId]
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
    insertPurchasePayment,
    addPurchasePayment,
    getPurchasePaymentsByBillId,
    getPurchasePaymentById,
    reversePurchasePayment
};
