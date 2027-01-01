const pool = require("../config/db");
const AppError = require("../utils/appError");
const { round2, derivePaymentStatus } = require("../utils/billHelpers");

// 1. Add Vendor Payment to a Purchase Bill
const addPurchasePayment = async (purchaseBillId, paymentData, userId) => {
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
            `SELECT * FROM purchase_bills WHERE purchase_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [purchaseBillId, userId]
        );
        const bill = billRes.rows[0];

        if (!bill) {
            throw new AppError(404, "Purchase bill not found");
        }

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

        const insertPaymentQuery = `
            INSERT INTO purchase_payments (
                purchase_bill_id,
                payment_date,
                amount,
                payment_method,
                reference_number
            )
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *;
        `;

        const paymentRes = await client.query(insertPaymentQuery, [
            purchaseBillId,
            payment_date,
            paymentAmount,
            payment_method,
            reference_number ?? null
        ]);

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
             WHERE purchase_bill_id = $4 AND user_id = $5;`,
            [newAmountPaid, newBalanceDue, newStatus, purchaseBillId, userId]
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
        SELECT pp.*, pb.purchase_reference_number, pb.grand_total, pb.amount_paid, pb.balance_due, pb.status AS bill_status
        FROM purchase_payments pp
        INNER JOIN purchase_bills pb ON pp.purchase_bill_id = pb.purchase_bill_id
        WHERE pp.purchase_bill_id = $1 AND pp.purchase_payment_id = $2 AND pb.user_id = $3;
    `;

    const result = await pool.query(query, [purchaseBillId, paymentId, userId]);
    return result.rows[0] || null;
};

module.exports = {
    addPurchasePayment,
    getPurchasePaymentsByBillId,
    getPurchasePaymentById
};
