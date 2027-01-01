const pool = require("../config/db");
const AppError = require("../utils/appError");
const {
    round2,
    calculateTotalsFromLines,
    calculateBillTotals,
    withLineBreakdown,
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
const { insertPurchasePayment } = require("./purchasePayment.service");
const { getBusinessStateCode, resolvePurchaseTax, getStateName } = require("../utils/taxSplit");

// Details saved with the bill. Bills created before snapshots existed fall back to the live vendor.
const VENDOR_DETAILS = "COALESCE(pb.vendor_snapshot, to_jsonb(v))";

const SORT_COLUMNS = {
    purchase_reference_number: "pb.purchase_reference_number",
    vendor_invoice_number: "pb.vendor_invoice_number",
    bill_date: "pb.bill_date",
    due_date: "pb.due_date",
    grand_total: "pb.grand_total",
    balance_due: "pb.balance_due",
    status: "pb.status",
    created_at: "pb.created_at",
    vendor_name: `${VENDOR_DETAILS}->>'vendor_name'`
};

/**
 * Warns when a vendor's invoice is already on another bill, since entering it twice would count
 * the purchase and its tax credit twice.
 */
const assertNewVendorInvoice = async (client, { vendorId, invoiceNumber, billId = null, isAllowed }, userId) => {
    if (!invoiceNumber || isAllowed) return;

    const result = await client.query(
        `SELECT purchase_reference_number
         FROM purchase_bills
         WHERE user_id = $1
           AND vendor_id = $2
           AND UPPER(TRIM(vendor_invoice_number)) = UPPER(TRIM($3))
           AND status <> 'Cancelled'
           AND purchase_bill_id IS DISTINCT FROM $4
         LIMIT 1;`,
        [userId, vendorId, invoiceNumber, billId]
    );
    if (result.rows[0]) {
        const message = `Invoice ${invoiceNumber} from this vendor is already saved as ${result.rows[0].purchase_reference_number}`;
        throw new AppError(409, message, [{ field: "vendor_invoice_number", message }]);
    }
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
        discount_before_gst: discountBeforeGst,
        tax_correction: taxCorrection,
        place_of_supply,
        items,
        payment,
        allow_duplicate_invoice: isDuplicateAllowed
    } = billData;

    const client = await pool.connect();
    let createdBillId;

    try {
        await client.query("BEGIN");

        // One at a time per account, so the vendor invoice check cannot be passed twice at once
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1));", [`purchase_bills_${userId}`]);

        const vendor = await fetchActiveParty(client, "vendors", "vendor_id", vendor_id, "Vendor", userId);

        const { placeOfSupply, taxType } = resolvePurchaseTax(
            await getBusinessStateCode(client, userId),
            vendor,
            place_of_supply
        );

        const itemMap = await fetchItemMap(client, items, userId);
        const computed = calculateBillTotals(items, {
            itemMap,
            gstRates: await getGstRates(client),
            discount,
            taxType,
            discountBeforeGst,
            taxCorrection
        });
        await assertNewVendorInvoice(client, {
            vendorId: vendor_id,
            invoiceNumber: vendor_invoice_number,
            isAllowed: isDuplicateAllowed
        }, userId);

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
                status,
                vendor_snapshot,
                place_of_supply,
                tax_type,
                discount_before_gst,
                tax_correction
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, $10, $14, $11, $12, $13, $15, $16)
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
            computed.grand_total,
            toPartySnapshot(vendor, "vendor_name"),
            placeOfSupply,
            taxType,
            derivePaymentStatus(computed.grand_total, 0),
            discountBeforeGst,
            taxCorrection
        ]);

        const createdBill = billResult.rows[0];
        await insertBillItems(
            client,
            "purchase_bill_items",
            "purchase_bill_id",
            createdBill.purchase_bill_id,
            computed.items
        );

        if (payment && computed.grand_total > 0) {
            if (!payment.pay_in_full && round2(payment.amount) >= computed.grand_total) {
                throw new AppError(400, "This amount covers the whole bill. Choose Paid in full instead", [
                    { field: "payment.amount", message: "Choose Paid in full instead" }
                ]);
            }
            await insertPurchasePayment(client, createdBill, {
                ...payment,
                amount: payment.pay_in_full ? computed.grand_total : payment.amount
            });
        }

        await client.query("COMMIT");
        createdBillId = createdBill.purchase_bill_id;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }

    return getPurchaseBillById(createdBillId, userId);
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
            `(pb.purchase_reference_number ILIKE $${idx} OR pb.vendor_invoice_number ILIKE $${idx} OR ${VENDOR_DETAILS}->>'vendor_name' ILIKE $${idx})`
        );
    }

    if (status === "Outstanding") {
        conditions.push("pb.status IN ('Unpaid', 'Partially Paid')");
    } else if (status) {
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
    const orderColumn = SORT_COLUMNS[sortBy] || "pb.bill_date";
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
            ${VENDOR_DETAILS}->>'vendor_name' AS vendor_name,
            ${VENDOR_DETAILS}->>'mobile' AS vendor_mobile,
            ${VENDOR_DETAILS}->>'state' AS vendor_state
        FROM purchase_bills pb
        LEFT JOIN vendors v ON pb.vendor_id = v.vendor_id AND v.user_id = $1
        ${whereClause}
        ORDER BY ${orderColumn} ${orderDir} NULLS LAST, pb.created_at DESC, pb.purchase_bill_id DESC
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
            ${VENDOR_DETAILS}->>'vendor_name' AS vendor_name,
            ${VENDOR_DETAILS}->>'mobile' AS vendor_mobile,
            ${VENDOR_DETAILS}->>'email' AS vendor_email,
            ${VENDOR_DETAILS}->>'address' AS vendor_address,
            ${VENDOR_DETAILS}->>'gst_number' AS vendor_gst_number,
            ${VENDOR_DETAILS}->>'state' AS vendor_state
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
        `SELECT * FROM purchase_bill_items WHERE purchase_bill_id = $1 ORDER BY line_no, purchase_bill_item_id;`,
        [purchaseBillId]
    );

    const paymentsResult = await pool.query(
        `SELECT * FROM purchase_payments WHERE purchase_bill_id = $1 ORDER BY payment_date ASC, created_at ASC;`,
        [purchaseBillId]
    );

    return {
        ...bill,
        place_of_supply_state: getStateName(bill.place_of_supply),
        ...sumTaxSplit(itemsResult.rows, bill.tax_type),
        items: withLineBreakdown(itemsResult.rows, bill),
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
        discount_before_gst,
        tax_correction,
        place_of_supply,
        items,
        allow_duplicate_invoice: isDuplicateAllowed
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

        if (Number(existingBill.amount_paid) > 0) {
            throw new AppError(409, "Bills with recorded payments cannot be edited");
        }

        const effectiveVendorId = vendor_id ?? existingBill.vendor_id;
        let vendorSnapshot = existingBill.vendor_snapshot;
        let vendorChanged = false;
        if (vendor_id !== undefined) {
            const vendor = await fetchActiveParty(client, "vendors", "vendor_id", effectiveVendorId, "Vendor", userId);
            // Only switching to another vendor replaces the details saved with the bill
            if (vendor.vendor_id !== existingBill.vendor_id) {
                vendorSnapshot = toPartySnapshot(vendor, "vendor_name");
                vendorChanged = true;
            }
        }

        const effectiveVendorInvoiceNumber =
            vendor_invoice_number !== undefined
                ? vendor_invoice_number
                : existingBill.vendor_invoice_number;

        await assertNewVendorInvoice(client, {
            vendorId: effectiveVendorId,
            invoiceNumber: effectiveVendorInvoiceNumber,
            billId: purchaseBillId,
            isAllowed: isDuplicateAllowed
                || (!vendorChanged && effectiveVendorInvoiceNumber === existingBill.vendor_invoice_number)
        }, userId);

        const effectiveBillDate = bill_date ?? existingBill.bill_date;
        const effectiveDueDate = due_date !== undefined ? due_date : existingBill.due_date;

        if (effectiveDueDate && effectiveDueDate < effectiveBillDate) {
            throw new AppError(400, "Due date cannot be earlier than bill date");
        }

        const effectiveDiscount = discount !== undefined
            ? round2(discount)
            : round2(existingBill.discount);

        const discountBeforeGst = discount_before_gst ?? existingBill.discount_before_gst;
        const taxCorrection = tax_correction ?? Number(existingBill.tax_correction);
        const amountsMayChange =
            items !== undefined ||
            discount !== undefined ||
            discountBeforeGst !== existingBill.discount_before_gst ||
            taxCorrection !== Number(existingBill.tax_correction);

        let subtotal;
        let totalTax;
        let grandTotal;
        let finalItems;
        let placeOfSupply = existingBill.place_of_supply;
        let taxType = existingBill.tax_type;

        const existingItemsRes = await client.query(
            `SELECT * FROM purchase_bill_items WHERE purchase_bill_id = $1 ORDER BY line_no, purchase_bill_item_id;`,
            [purchaseBillId]
        );

        // A bill from before the split was saved only gets one when its amounts are edited
        const taxMayChange = place_of_supply !== undefined || (vendorChanged && placeOfSupply);

        if (amountsMayChange || taxMayChange) {
            // Bills from before vendor details were saved with them use the live vendor
            const party = vendorSnapshot
                ?? (await client.query(
                    "SELECT * FROM vendors WHERE vendor_id = $1 AND user_id = $2;",
                    [effectiveVendorId, userId]
                )).rows[0];
            ({ placeOfSupply, taxType } = resolvePurchaseTax(
                await getBusinessStateCode(client, userId),
                party,
                place_of_supply ?? (existingBill.place_of_supply)
            ));

            const computed = items !== undefined
                ? calculateBillTotals(items, {
                    itemMap: await fetchItemMap(client, items, userId),
                    gstRates: await getGstRates(client),
                    savedLines: existingItemsRes.rows,
                    discount: effectiveDiscount,
                    taxType,
                    discountBeforeGst,
                    taxCorrection
                })
                : calculateTotalsFromLines(existingItemsRes.rows, effectiveDiscount, taxType, {
                    discountBeforeGst,
                    taxCorrection
                });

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
            // Nothing that affects the amounts changed, so keep the stored values
            subtotal = round2(existingBill.subtotal);
            totalTax = round2(existingBill.total_tax);
            grandTotal = round2(existingBill.grand_total);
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
                vendor_snapshot = $13,
                place_of_supply = $14,
                tax_type = $15,
                discount_before_gst = $16,
                tax_correction = $17,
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
            userId,
            vendorSnapshot,
            placeOfSupply,
            taxType,
            discountBeforeGst,
            taxCorrection
        ]);

        await client.query("COMMIT");

        return {
            ...updatedRes.rows[0],
            items: withLineBreakdown(finalItems, updatedRes.rows[0])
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

        if (Number(bill.amount_paid) > 0) {
            throw new AppError(
                409,
                `This bill has recorded payments of ₹${Number(bill.amount_paid).toFixed(2)}. Reverse any payment recorded by mistake, then cancel the bill. If the money was really paid to the vendor, keep the bill until they return it.`
            );
        }

        const cancelQuery = `
            UPDATE purchase_bills
            SET
                status = 'Cancelled',
                balance_due = 0,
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
