const pool = require("../config/db");
const AppError = require("../utils/appError");
const {
    round2,
    toHundredths,
    fromHundredths,
    calculateTax,
    splitTax,
    sumTaxSplit,
    derivePaymentStatus,
    getNextSequenceNumber
} = require("../utils/billHelpers");
const { getGstStateCode } = require("../utils/validationHelpers");
const { getStateName } = require("../utils/taxSplit");
const { getBusinessProfile, toSupplierSnapshot } = require("./businessProfile.service");

const TAX_FIELDS = ["tax_amount", "cgst_amount", "sgst_amount", "igst_amount"];

/**
 * Tax inside a credited amount, worked back at the rate on the bill. Crediting all that is left
 * of a line takes exactly the tax that is left, so a fully credited line ends at zero.
 */
const calculateCreditLine = (line, amount, taxType) => {
    const remaining = toHundredths(line.line_total) - toHundredths(line.credited_amount);
    const creditAmount = toHundredths(amount);
    if (creditAmount > remaining) {
        throw new AppError(
            400,
            `Credit for ${line.item_name} cannot be more than ₹${fromHundredths(remaining).toFixed(2)}`
        );
    }

    if (creditAmount === remaining) {
        const taxes = Object.fromEntries(TAX_FIELDS.map((field) => [
            field,
            line[field] == null
                ? null
                : fromHundredths(toHundredths(line[field]) - toHundredths(line[`credited_${field}`]))
        ]));
        return { amount: fromHundredths(creditAmount), ...taxes };
    }

    const gstRate = toHundredths(line.gst_rate);
    const remainingTax = toHundredths(line.tax_amount) - toHundredths(line.credited_tax_amount);
    const calculated = calculateTax(creditAmount, gstRate, 10000n + gstRate, taxType);
    const tax = calculated > remainingTax ? remainingTax : calculated;
    return {
        amount: fromHundredths(creditAmount),
        tax_amount: fromHundredths(tax),
        ...splitTax(tax, taxType)
    };
};

const fetchLinesWithCredits = async (db, salesBillId) => {
    const result = await db.query(
        `SELECT
            sbi.*,
            COALESCE(SUM(cni.quantity), 0) AS credited_quantity,
            COALESCE(SUM(cni.amount), 0) AS credited_amount,
            ${TAX_FIELDS.map((field) => `COALESCE(SUM(cni.${field}), 0) AS credited_${field}`).join(", ")}
         FROM sales_bill_items sbi
         LEFT JOIN credit_note_items cni ON cni.sales_bill_item_id = sbi.sales_bill_item_id
         WHERE sbi.sales_bill_id = $1
         GROUP BY sbi.sales_bill_item_id
         ORDER BY sbi.line_no, sbi.sales_bill_item_id;`,
        [salesBillId]
    );
    return result.rows;
};

// 1. Create Credit Note For An Issued Sales Bill
const createCreditNote = async (salesBillId, noteData, userId) => {
    const { credit_note_date, reason, items, request_id } = noteData;
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Same lock as payments and cancelling, so they run one at a time per bill
        const billRes = await client.query(
            `SELECT * FROM sales_bills WHERE sales_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
            [salesBillId, userId]
        );
        const bill = billRes.rows[0];
        if (!bill) {
            throw new AppError(404, "Sales bill not found");
        }

        // A repeated request returns the credit note it already made
        if (request_id) {
            const repeated = await client.query(
                `SELECT credit_note_id FROM credit_notes WHERE user_id = $1 AND request_id = $2;`,
                [userId, request_id]
            );
            if (repeated.rows[0]) {
                await client.query("COMMIT");
                return getCreditNoteById(repeated.rows[0].credit_note_id, userId);
            }
        }

        if (bill.status === "Draft" || bill.status === "Cancelled") {
            throw new AppError(409, `A credit note cannot be issued for a ${bill.status.toLowerCase()} bill`);
        }
        if (credit_note_date < bill.bill_date) {
            throw new AppError(400, "Credit note date cannot be earlier than the bill date");
        }

        const lines = await fetchLinesWithCredits(client, salesBillId);
        const creditLines = items.map((item) => {
            const index = lines.findIndex((line) => line.sales_bill_item_id === item.sales_bill_item_id);
            if (index === -1) {
                throw new AppError(404, "Bill line not found");
            }
            const line = lines[index];
            const quantityLeft = Number((Number(line.quantity) - Number(line.credited_quantity)).toFixed(3));
            if (item.quantity > quantityLeft) {
                throw new AppError(400, `Only ${quantityLeft} ${line.unit} of ${line.item_name} can be returned`);
            }
            return {
                sales_bill_item_id: line.sales_bill_item_id,
                line_no: index + 1,
                quantity: item.quantity,
                ...calculateCreditLine(line, item.amount, bill.tax_type)
            };
        });

        const sum = (field) =>
            fromHundredths(creditLines.reduce((total, line) => total + toHundredths(line[field]), 0n));
        const totalAmount = sum("amount");
        const totalTax = sum("tax_amount");
        const creditedAmount = round2(Number(bill.credited_amount) + totalAmount);
        // Lines of older bills add up to more than the bill, because its discount was kept apart
        if (creditedAmount > Number(bill.grand_total)) {
            throw new AppError(
                400,
                `Credit cannot be more than ₹${(Number(bill.grand_total) - Number(bill.credited_amount)).toFixed(2)}, which is what is left of this bill`
            );
        }

        const number = await getNextSequenceNumber(
            client, "credit_notes", "credit_note_number", "CN", true, userId
        );
        const noteRes = await client.query(
            `INSERT INTO credit_notes (
                user_id, sales_bill_id, credit_note_number, credit_note_date, reason,
                subtotal, total_tax, total_amount, request_id
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING credit_note_id;`,
            [
                userId, salesBillId, number, credit_note_date, reason,
                round2(totalAmount - totalTax), totalTax, totalAmount, request_id ?? null
            ]
        );
        const creditNoteId = noteRes.rows[0].credit_note_id;

        for (const line of creditLines) {
            await client.query(
                `INSERT INTO credit_note_items (
                    credit_note_id, sales_bill_item_id, line_no, quantity,
                    taxable_amount, tax_amount, cgst_amount, sgst_amount, igst_amount, amount
                 )
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
                [
                    creditNoteId, line.sales_bill_item_id, line.line_no, line.quantity,
                    round2(line.amount - line.tax_amount), line.tax_amount,
                    line.cgst_amount, line.sgst_amount, line.igst_amount, line.amount
                ]
            );
        }

        const amountOwed = round2(Number(bill.grand_total) - creditedAmount);
        await client.query(
            `UPDATE sales_bills
             SET
                 credited_amount = $1,
                 balance_due = $2,
                 status = $3,
                 updated_at = CURRENT_TIMESTAMP
             WHERE sales_bill_id = $4;`,
            [
                creditedAmount,
                round2(Math.max(amountOwed - Number(bill.amount_paid), 0)),
                derivePaymentStatus(amountOwed, bill.amount_paid),
                salesBillId
            ]
        );

        await client.query("COMMIT");
        return getCreditNoteById(creditNoteId, userId);
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 2. Get Credit Notes Of A Sales Bill. The caller checks who owns the bill.
const getCreditNotesByBillId = async (salesBillId) => {
    const result = await pool.query(
        `SELECT credit_note_id, credit_note_number, credit_note_date, reason, subtotal, total_tax, total_amount
         FROM credit_notes
         WHERE sales_bill_id = $1
         ORDER BY created_at;`,
        [salesBillId]
    );
    return result.rows;
};

// 3. Get What Can Still Be Credited On A Sales Bill
const getCreditableLines = async (salesBillId, userId) => {
    const bill = await pool.query(
        `SELECT 1 FROM sales_bills WHERE sales_bill_id = $1 AND user_id = $2;`,
        [salesBillId, userId]
    );
    if (!bill.rows[0]) return null;

    const lines = await fetchLinesWithCredits(pool, salesBillId);
    return lines.map((line) => ({
        sales_bill_item_id: line.sales_bill_item_id,
        item_name: line.item_name,
        unit: line.unit,
        quantity: Number(line.quantity),
        line_total: Number(line.line_total),
        remaining_quantity: Number((Number(line.quantity) - Number(line.credited_quantity)).toFixed(3)),
        remaining_amount: round2(Number(line.line_total) - Number(line.credited_amount))
    }));
};

// 4. Get Credit Note Details, As Printed
const getCreditNoteById = async (creditNoteId, userId) => {
    const noteRes = await pool.query(
        `SELECT
            cn.*,
            sb.invoice_number,
            sb.bill_date,
            sb.tax_type,
            sb.place_of_supply,
            sb.supplier_snapshot,
            COALESCE(sb.customer_snapshot, to_jsonb(c)) AS customer
         FROM credit_notes cn
         INNER JOIN sales_bills sb ON cn.sales_bill_id = sb.sales_bill_id
         LEFT JOIN customers c ON sb.customer_id = c.customer_id AND c.user_id = $2
         WHERE cn.credit_note_id = $1 AND cn.user_id = $2;`,
        [creditNoteId, userId]
    );
    const note = noteRes.rows[0];
    if (!note) return null;

    const itemsRes = await pool.query(
        `SELECT cni.*, sbi.item_name, sbi.unit, sbi.gst_rate,
                CASE WHEN sbi.item_type IS NULL THEN i.hsn_code ELSE sbi.hsn_code END AS hsn_code
         FROM credit_note_items cni
         INNER JOIN sales_bill_items sbi ON cni.sales_bill_item_id = sbi.sales_bill_item_id
         LEFT JOIN items i ON sbi.item_id = i.item_id
         WHERE cni.credit_note_id = $1
         ORDER BY cni.line_no;`,
        [creditNoteId]
    );

    const profile = await getBusinessProfile(pool, userId);
    const savedSupplier = note.supplier_snapshot || toSupplierSnapshot(profile);
    const { supplier_snapshot: _snapshot, customer, ...details } = note;
    return {
        ...details,
        place_of_supply_state: getStateName(note.place_of_supply),
        supplier: savedSupplier && {
            ...savedSupplier,
            logo: profile.logo,
            signature_image: profile.signature_image
        },
        customer: {
            customer_name: customer?.customer_name,
            address: customer?.address,
            mobile: customer?.mobile,
            gst_number: customer?.gst_number,
            state: customer?.state,
            state_code: getGstStateCode(customer?.state)
        },
        ...sumTaxSplit(itemsRes.rows, note.tax_type),
        items: itemsRes.rows
    };
};

module.exports = {
    createCreditNote,
    getCreditNotesByBillId,
    getCreditableLines,
    getCreditNoteById
};
