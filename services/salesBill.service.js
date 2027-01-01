const pool = require("../config/db");
const AppError = require("../utils/appError");
const {
    round2,
    calculateBillTotals,
    withLineBreakdown,
    buildInvoiceFigures,
    sumTaxSplit,
    derivePaymentStatus,
    buildPagination,
    fetchActiveParty,
    toPartySnapshot,
    fetchItemMap,
    getNextSequenceNumber,
    insertBillItems
} = require("../utils/billHelpers");
const { getGstRates } = require("../utils/gstRates");
const { getGstStateCode, getStateFromGstin, getHsnError } = require("../utils/validationHelpers");
const { getTaxType, resolveSalesTax, getStateName } = require("../utils/taxSplit");
const { getBusinessProfile, toSupplierSnapshot } = require("./businessProfile.service");
const { insertSalesPayment } = require("./salesPayment.service");
const { getCreditNotesByBillId } = require("./creditNote.service");

const WALK_IN_CUSTOMER = "Walk-in customer";

// From this taxable value on, a bill to an unregistered buyer needs the buyer's details (Rule 46)
const BUYER_DETAILS_THRESHOLD = 50000;

// Details saved with the bill. Bills created before snapshots existed fall back to the live customer.
const CUSTOMER_DETAILS = "COALESCE(sb.customer_snapshot, to_jsonb(c))";

const SORT_COLUMNS = {
    invoice_number: "sb.invoice_number",
    bill_date: "sb.bill_date",
    due_date: "sb.due_date",
    grand_total: "sb.grand_total",
    balance_due: "sb.balance_due",
    status: "sb.status",
    created_at: "sb.created_at",
    customer_name: `${CUSTOMER_DETAILS}->>'customer_name'`
};

/**
 * Heading required for the items on the bill (Rules 46, 46A and 49).
 */
const getDocumentTitle = (items) => {
    if (items.every((item) => item.is_exempt)) return "BILL OF SUPPLY";
    return items.some((item) => item.is_exempt) ? "INVOICE-CUM-BILL OF SUPPLY" : "TAX INVOICE";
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

/**
 * Buyer details saved with the bill: the chosen customer's, or whatever was entered for a
 * walk-in sale. Details entered on the bill also fill gaps in an unregistered customer's record.
 */
const resolveBuyer = async (client, customerId, enteredBuyer, userId) => {
    const entered = enteredBuyer || {};
    if (!customerId) {
        return {
            customer_name: entered.customer_name || WALK_IN_CUSTOMER,
            mobile: entered.mobile ?? null,
            email: null,
            address: entered.address ?? null,
            gst_number: null,
            state: entered.state ?? null
        };
    }

    const customer = await fetchActiveParty(client, "customers", "customer_id", customerId, "Customer", userId);
    const buyer = toPartySnapshot(customer, "customer_name");
    if (buyer.gst_number) return buyer;
    return {
        ...buyer,
        address: buyer.address || (entered.address ?? null),
        state: buyer.state || (entered.state ?? null)
    };
};

/**
 * Checks everything a GST document needs before a bill can be issued. Drafts skip this.
 */
const assertCanIssue = (profile, buyer, computed) => {
    if (profile.unsupported_reason) {
        throw new AppError(409, profile.unsupported_reason);
    }

    if (buyer.gst_number) {
        if (getDocumentTitle(computed.items) === "INVOICE-CUM-BILL OF SUPPLY") {
            throw new AppError(
                400,
                "A GST-registered customer needs two bills here: a tax invoice for the taxable items and a bill of supply for the exempt items"
            );
        }
        if (!buyer.address) {
            throw new AppError(400, "Add the customer's address. It is required for a GST-registered customer");
        }
        const missing = computed.items.find(
            (item) => !item.hsn_code || getHsnError(item.hsn_code, item.item_type)
        );
        if (missing) {
            const codeName = missing.item_type === "service" ? "SAC" : "HSN";
            throw new AppError(
                400,
                `Add a valid ${codeName} code to ${missing.item_name}. It is required on bills to GST-registered customers`
            );
        }
        return;
    }

    if (computed.subtotal >= BUYER_DETAILS_THRESHOLD) {
        const errors = [
            [!buyer.customer_name || buyer.customer_name === WALK_IN_CUSTOMER, "customer_name", "Name"],
            [!buyer.address, "address", "Address"],
            [!buyer.state, "state", "State"]
        ]
            .filter(([isMissing]) => isMissing)
            .map(([, field, label]) => ({
                field: `buyer.${field}`,
                message: `${label} is required when the taxable value is ₹50,000 or more`
            }));
        if (errors.length > 0) {
            throw new AppError(
                400,
                "The customer's name, address and state are required when the taxable value is ₹50,000 or more",
                errors
            );
        }
    }
};

const assertInvoiceNumberFree = async (client, invoiceNumber, billDate, userId) => {
    // Per business and financial year (April 1 - March 31)
    const result = await client.query(
        `SELECT 1
         FROM sales_bills
         WHERE user_id = $1
           AND UPPER(TRIM(invoice_number)) = UPPER(TRIM($2))
           AND EXTRACT(YEAR FROM bill_date - INTERVAL '3 months')
             = EXTRACT(YEAR FROM $3::date - INTERVAL '3 months')
         LIMIT 1;`,
        [userId, invoiceNumber, billDate]
    );
    if (result.rows.length > 0) {
        throw new AppError(409, "Invoice number already exists for this financial year");
    }
};

/**
 * Creates a bill, or saves and issues an existing draft. Issuing gives the bill its number and
 * fixes the seller, buyer and item details on it, and can record the first payment with it.
 */
const saveSalesBill = async (draftId, billData, userId) => {
    const {
        customer_id,
        buyer: enteredBuyer,
        invoice_number,
        bill_date,
        due_date,
        discount,
        place_of_supply,
        delivery_address,
        delivery_state,
        items,
        payment,
        request_id,
        is_draft: isDraft
    } = billData;

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // A repeated request, such as a double click or a retry, returns the bill it already made
        if (request_id) {
            await client.query("SELECT pg_advisory_xact_lock(hashtext($1));", [`${userId}_${request_id}`]);
            const repeated = await client.query(
                `SELECT sales_bill_id FROM sales_bills
                 WHERE user_id = $1 AND request_id = $2 AND (status = 'Draft') = $3;`,
                [userId, request_id, Boolean(isDraft)]
            );
            if (repeated.rows[0]) {
                await client.query("COMMIT");
                return repeated.rows[0].sales_bill_id;
            }
        }

        if (draftId) {
            const existing = await client.query(
                `SELECT status FROM sales_bills WHERE sales_bill_id = $1 AND user_id = $2 FOR UPDATE;`,
                [draftId, userId]
            );
            if (!existing.rows[0]) {
                await client.query("ROLLBACK");
                return null;
            }
            if (existing.rows[0].status !== "Draft") {
                throw new AppError(
                    409,
                    "Issued bills cannot be edited. Issue a credit note, or cancel the bill and make a new one"
                );
            }
        }

        const profile = await getBusinessProfile(client, userId);
        const buyer = await resolveBuyer(client, customer_id, enteredBuyer, userId);
        const itemMap = await fetchItemMap(client, items, userId);
        const { placeOfSupply, taxType } = resolveSalesTax(profile.state_code, buyer, {
            chosenPlace: place_of_supply,
            deliveryState: delivery_state,
            isServiceOnly: items.every((item) => itemMap.get(item.item_id)?.item_type === "service")
        });
        const computed = calculateBillTotals(items, {
            itemMap,
            gstRates: await getGstRates(client),
            discount,
            taxType
        });

        let invoiceNumber = null;
        if (!isDraft) {
            assertCanIssue(profile, buyer, computed);
            // Takes the lock even when a number was sent, so numbers are given out one at a time
            const nextNumber = await getNextSequenceNumber(
                client, "sales_bills", "invoice_number", "SAL", true, userId
            );
            invoiceNumber = invoice_number ?? nextNumber;
            await assertInvoiceNumberFree(client, invoiceNumber, bill_date, userId);
        }

        const values = {
            customer_id: customer_id ?? null,
            invoice_number: invoiceNumber,
            bill_date,
            due_date: due_date ?? null,
            subtotal: computed.subtotal,
            discount: computed.discount,
            total_tax: computed.total_tax,
            grand_total: computed.grand_total,
            balance_due: computed.grand_total,
            status: isDraft ? "Draft" : derivePaymentStatus(computed.grand_total, 0),
            customer_snapshot: buyer,
            supplier_snapshot: isDraft ? null : toSupplierSnapshot(profile),
            place_of_supply: placeOfSupply,
            tax_type: taxType,
            delivery_address: delivery_address ?? null,
            delivery_state: delivery_state ?? null,
            request_id: request_id ?? null
        };
        const columns = Object.keys(values);
        const params = Object.values(values);

        let bill;
        if (draftId) {
            const updated = await client.query(
                `UPDATE sales_bills
                 SET ${columns.map((column, index) => `${column} = $${index + 3}`).join(", ")},
                     updated_at = CURRENT_TIMESTAMP
                 WHERE sales_bill_id = $1 AND user_id = $2
                 RETURNING *;`,
                [draftId, userId, ...params]
            );
            bill = updated.rows[0];
            await client.query(`DELETE FROM sales_bill_items WHERE sales_bill_id = $1;`, [draftId]);
        } else {
            const inserted = await client.query(
                `INSERT INTO sales_bills (user_id, ${columns.join(", ")})
                 VALUES ($1, ${columns.map((_, index) => `$${index + 2}`).join(", ")})
                 RETURNING *;`,
                [userId, ...params]
            );
            bill = inserted.rows[0];
        }

        await insertBillItems(client, "sales_bill_items", "sales_bill_id", bill.sales_bill_id, computed.items);

        if (payment && !isDraft && computed.grand_total > 0) {
            if (!payment.pay_in_full && round2(payment.amount) >= computed.grand_total) {
                throw new AppError(400, "This amount covers the whole bill. Choose Paid in full instead", [
                    { field: "payment.amount", message: "Choose Paid in full instead" }
                ]);
            }
            await insertSalesPayment(client, bill, {
                ...payment,
                amount: payment.pay_in_full ? computed.grand_total : payment.amount
            });
        }

        await client.query("COMMIT");
        return bill.sales_bill_id;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

// 2. Create Sales Bill
const createSalesBill = async (billData, userId) => {
    const billId = await saveSalesBill(null, billData, userId);
    return getSalesBillById(billId, userId);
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
        conditions.push(`(sb.invoice_number ILIKE $${idx} OR ${CUSTOMER_DETAILS}->>'customer_name' ILIKE $${idx})`);
    }

    if (status === "Outstanding") {
        conditions.push("sb.status IN ('Unpaid', 'Partially Paid')");
    } else if (status) {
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
    const orderColumn = SORT_COLUMNS[sortBy] || "sb.bill_date";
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
            ${CUSTOMER_DETAILS}->>'customer_name' AS customer_name,
            ${CUSTOMER_DETAILS}->>'mobile' AS customer_mobile,
            ${CUSTOMER_DETAILS}->>'state' AS customer_state
        FROM sales_bills sb
        LEFT JOIN customers c ON sb.customer_id = c.customer_id AND c.user_id = $1
        ${whereClause}
        ORDER BY ${orderColumn} ${orderDir} NULLS LAST, sb.created_at DESC, sb.sales_bill_id DESC
        LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length};
    `;

    const dataResult = await pool.query(dataQuery, dataParams);

    return {
        sales_bills: dataResult.rows,
        pagination: buildPagination(total, page, limit)
    };
};

// Money to give back when credit notes took the bill below what was already paid
const getRefundDue = (bill) =>
    round2(Math.max(
        Number(bill.amount_paid) + Number(bill.credited_amount) - Number(bill.grand_total),
        0
    )).toFixed(2);

// 4. Get Sales Bill Details
const getSalesBillById = async (salesBillId, userId) => {
    const billQuery = `
        SELECT
            sb.*,
            ${CUSTOMER_DETAILS}->>'customer_name' AS customer_name,
            ${CUSTOMER_DETAILS}->>'mobile' AS customer_mobile,
            ${CUSTOMER_DETAILS}->>'email' AS customer_email,
            ${CUSTOMER_DETAILS}->>'address' AS customer_address,
            ${CUSTOMER_DETAILS}->>'gst_number' AS customer_gst_number,
            ${CUSTOMER_DETAILS}->>'state' AS customer_state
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
        `SELECT * FROM sales_bill_items WHERE sales_bill_id = $1 ORDER BY line_no, sales_bill_item_id;`,
        [salesBillId]
    );

    const paymentsResult = await pool.query(
        `SELECT * FROM sales_payments WHERE sales_bill_id = $1 ORDER BY payment_date ASC, created_at ASC;`,
        [salesBillId]
    );

    return {
        ...bill,
        place_of_supply_state: getStateName(bill.place_of_supply),
        delivery_state_name: getStateName(bill.delivery_state),
        document_title: getDocumentTitle(itemsResult.rows),
        refund_due: getRefundDue(bill),
        credit_notes: await getCreditNotesByBillId(salesBillId),
        ...sumTaxSplit(itemsResult.rows, bill.tax_type),
        items: withLineBreakdown(itemsResult.rows, bill),
        payments: paymentsResult.rows
    };
};

// 5. Update Or Issue A Draft Sales Bill
const updateSalesBill = async (salesBillId, billData, userId) => {
    const billId = await saveSalesBill(salesBillId, billData, userId);
    return billId && getSalesBillById(billId, userId);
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

        if (bill.status === "Draft") {
            throw new AppError(409, "This bill is a draft. Delete it instead of cancelling it");
        }

        if (Number(bill.credited_amount) > 0) {
            throw new AppError(409, "This bill has a credit note, so it cannot be cancelled. Issue another credit note for the rest");
        }

        if (Number(bill.amount_paid) > 0) {
            throw new AppError(
                409,
                `This bill has recorded payments of ₹${Number(bill.amount_paid).toFixed(2)}. Reverse any payment recorded by mistake, then cancel the bill. If the money was really received, issue a credit note instead.`
            );
        }

        const cancelQuery = `
            UPDATE sales_bills
            SET
                status = 'Cancelled',
                balance_due = 0,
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

// 7. Delete A Draft. Issued bills are never deleted.
const deleteDraftSalesBill = async (salesBillId, userId) => {
    const result = await pool.query(
        `DELETE FROM sales_bills WHERE sales_bill_id = $1 AND user_id = $2 AND status = 'Draft' RETURNING sales_bill_id;`,
        [salesBillId, userId]
    );
    if (result.rows[0]) return result.rows[0];

    const existing = await pool.query(
        `SELECT 1 FROM sales_bills WHERE sales_bill_id = $1 AND user_id = $2;`,
        [salesBillId, userId]
    );
    if (existing.rows[0]) {
        throw new AppError(409, "Only drafts can be deleted. Cancel the bill or issue a credit note instead");
    }
    return null;
};

// 8. Get Print-Friendly Sales Bill Data
const getSalesBillPrintData = async (salesBillId, userId) => {
    const bill = await getSalesBillById(salesBillId, userId);
    if (!bill) {
        return null;
    }

    if (bill.status === "Draft") {
        throw new AppError(409, "Issue the bill before printing it");
    }

    // Bills issued before seller details were saved with them use the current profile. Until it
    // is complete, the invoice shows the supplier as missing.
    const profile = await getBusinessProfile(pool, userId);
    const savedSupplier = bill.supplier_snapshot || toSupplierSnapshot(profile);
    const supplier = savedSupplier && {
        ...savedSupplier,
        logo: profile.logo,
        signature_image: profile.signature_image
    };

    // Bills from before the split was saved still work it out from the states
    const savedPlace = bill.place_of_supply
        || getGstStateCode(bill.customer_state || getStateFromGstin(bill.customer_gst_number));
    const placeOfSupply = getStateName(savedPlace) || bill.customer_state || null;
    const taxType = bill.tax_type || getTaxType(getGstStateCode(supplier?.state), savedPlace);

    // Older lines have no HSN code or item type saved with them, so those come from the item.
    // Codes starting with 99 are services, also when the item was saved before it had a type.
    const itemMap = await fetchItemMap(pool, bill.items, userId);
    const { lines, totals, tax_summary: taxSummary } = buildInvoiceFigures(
        bill.items.map((item) => {
            const source = item.item_type ? item : itemMap.get(item.item_id);
            return {
                ...item,
                hsn_code: source?.hsn_code || null,
                item_type: source?.hsn_code?.startsWith("99") ? "service" : source?.item_type || "goods",
                is_exempt: Boolean(item.is_exempt)
            };
        }),
        taxType,
        Boolean(bill.tax_type)
    );

    return {
        supplier,
        place_of_supply: { state: placeOfSupply, state_code: savedPlace },
        tax_type: taxType,
        document_title: bill.document_title,
        has_goods: lines.some((line) => line.item_type !== "service"),
        tax_summary: taxSummary,
        delivery: bill.delivery_address
            ? { address: bill.delivery_address, state: bill.delivery_state_name, state_code: bill.delivery_state }
            : null,
        credit_notes: bill.credit_notes,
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
            state: bill.customer_state,
            state_code: getGstStateCode(bill.customer_state)
        },
        items: lines,
        summary: {
            ...totals,
            subtotal: bill.subtotal,
            discount: bill.discount,
            total_tax: bill.total_tax,
            grand_total: bill.grand_total,
            amount_paid: bill.amount_paid,
            credited_amount: bill.credited_amount,
            refund_due: bill.refund_due,
            balance_due: bill.balance_due
        },
        payments: bill.payments.filter((payment) => !payment.reversed_at)
    };
};

module.exports = {
    getNextInvoiceNumber,
    createSalesBill,
    getAllSalesBills,
    getSalesBillById,
    updateSalesBill,
    cancelSalesBill,
    deleteDraftSalesBill,
    getSalesBillPrintData
};
