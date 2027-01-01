const AppError = require("./appError");
const { isSameStateTax } = require("./taxSplit");

// Largest amount the database columns can hold
const MAX_AMOUNT = 9999999999.99;

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// Amounts are held as BigInt with a fixed number of decimals so every step is exact
const toScaled = (value, decimals) => {
    const num = Number(value ?? 0);
    if (!Number.isFinite(num) || num <= 0) return 0n;

    const scale = 10n ** BigInt(decimals);
    const text = String(num);
    if (text.includes("e")) {
        return num < 1 ? 0n : BigInt(num) * scale;
    }

    const [whole, fraction = ""] = text.split(".");
    const scaled = BigInt(whole) * scale + BigInt(fraction.slice(0, decimals).padEnd(decimals, "0"));
    return fraction[decimals] >= "5" ? scaled + 1n : scaled;
};

// Money and GST rates have two decimals, quantities have three
const toHundredths = (value) => toScaled(value, 2);
const toThousandths = (value) => toScaled(value, 3);

const fromHundredths = (value) => Number(value) / 100;

// Half-up division for non-negative values
const divideHalfUp = (numerator, denominator) =>
    (numerator * 2n + denominator) / (denominator * 2n);

// Same-state tax is CGST at half the rate, rounded, with SGST/UTGST the same amount
const calculateTax = (amount, gstRate, base, taxType) =>
    isSameStateTax(taxType)
        ? divideHalfUp(amount * gstRate, base * 2n) * 2n
        : divideHalfUp(amount * gstRate, base);

const splitTax = (tax, taxType) => {
    if (!taxType) return { cgst_amount: null, sgst_amount: null, igst_amount: null };
    const half = isSameStateTax(taxType) ? fromHundredths(tax / 2n) : 0;
    return {
        cgst_amount: half,
        sgst_amount: half,
        igst_amount: isSameStateTax(taxType) ? 0 : fromHundredths(tax)
    };
};

/**
 * Line amounts before any bill-level discount:
 * taxable = (quantity * unit_price) - item_discount, tax = taxable * gst_rate / 100.
 */
const calculateLine = (item, taxType) => {
    const quantity = toThousandths(item.quantity);
    const unitPrice = toHundredths(item.unit_price);
    const discount = toHundredths(item.discount);
    const gstRate = toHundredths(item.gst_rate);

    const base = divideHalfUp(quantity * unitPrice, 1000n);
    const taxable = base - discount;
    const tax = taxable > 0n ? calculateTax(taxable, gstRate, 10000n, taxType) : 0n;

    return { quantity, unitPrice, discount, gstRate, base, taxable, tax, total: taxable + tax };
};

/**
 * Splits the bill discount across lines in proportion to the given line amounts.
 * The last line takes the rounding difference. If that would push it below zero or above
 * its own total, the excess moves to the line before it.
 */
const allocateBillDiscount = (lineTotals, billDiscount) => {
    const billTotal = lineTotals.reduce((sum, total) => sum + total, 0n);
    if (billDiscount === 0n || billTotal === 0n) return lineTotals.map(() => 0n);

    const last = lineTotals.length - 1;
    const shares = lineTotals.map((total, index) =>
        index === last ? 0n : divideHalfUp(billDiscount * total, billTotal)
    );

    let remainder = billDiscount - shares.reduce((sum, share) => sum + share, 0n);
    for (let i = last; i >= 0 && remainder !== 0n; i -= 1) {
        const wanted = shares[i] + remainder;
        const share = wanted < 0n ? 0n : wanted > lineTotals[i] ? lineTotals[i] : wanted;
        remainder = wanted - share;
        shares[i] = share;
    }

    return shares;
};

/**
 * Adds a vendor's rounding difference to the line with the most tax. CGST and SGST stay equal,
 * so a same-state correction has to divide evenly between them.
 */
const applyTaxCorrection = (taxes, taxCorrection, taxType) => {
    const correction = BigInt(Math.round(Number(taxCorrection || 0) * 100));
    if (correction === 0n) return taxes;
    if (isSameStateTax(taxType) && correction % 2n !== 0n) {
        throw new AppError(400, "Tax correction must divide equally between CGST and SGST, such as 0.02");
    }

    const largest = taxes.reduce((best, tax, index) => (tax > taxes[best] ? index : best), 0);
    if (taxes[largest] === 0n || taxes[largest] + correction < 0n) {
        throw new AppError(400, "Tax correction is larger than the tax on this bill");
    }
    return taxes.map((tax, index) => (index === largest ? tax + correction : tax));
};

/**
 * Applies the bill discount and works out the totals. Without a bill discount the line values
 * are left as calculated.
 * - On the final price (the default): shared by GST-inclusive line totals, and GST is worked
 *   back out of each discounted line.
 * - Before GST (a vendor's bill only): shared by taxable values, and GST is added on what is left.
 * - subtotal = sum(taxable value after all discounts)
 * - grand_total = subtotal + total_tax
 */
const calculateTotalsFromLines = (
    items,
    billDiscount = 0,
    taxType = null,
    { discountBeforeGst = false, taxCorrection = 0 } = {}
) => {
    const lines = items.map((item) => calculateLine(item, taxType));

    lines.forEach((line, index) => {
        if (line.discount > line.base) {
            throw new AppError(
                400,
                `Item discount (${fromHundredths(line.discount)}) cannot exceed line total (${fromHundredths(line.base)}) for item ${items[index].item_name}`
            );
        }
    });

    const discount = toHundredths(billDiscount);
    const shareOf = lines.map((line) => (discountBeforeGst ? line.taxable : line.total));
    const preDiscountTotal = shareOf.reduce((sum, amount) => sum + amount, 0n);
    if (discount > preDiscountTotal) {
        throw new AppError(
            400,
            `Bill discount (${fromHundredths(discount)}) cannot exceed ${discountBeforeGst ? "taxable value" : "total amount"} (${fromHundredths(preDiscountTotal)})`
        );
    }

    const shares = allocateBillDiscount(shareOf, discount);
    const calculatedTaxes = lines.map((line, index) => {
        if (discount === 0n) return line.tax;
        return discountBeforeGst
            ? calculateTax(line.taxable - shares[index], line.gstRate, 10000n, taxType)
            : calculateTax(line.total - shares[index], line.gstRate, 10000n + line.gstRate, taxType);
    });
    const taxes = applyTaxCorrection(calculatedTaxes, taxCorrection, taxType);
    let grandTotal = 0n;
    let totalTax = 0n;

    const computedItems = lines.map((line, index) => {
        const tax = taxes[index];
        const beforeShare = discountBeforeGst ? line.taxable : line.total - calculatedTaxes[index];
        const taxable = beforeShare - shares[index];
        const lineTotal = taxable + tax;

        grandTotal += lineTotal;
        totalTax += tax;

        return {
            ...items[index],
            quantity: Number(line.quantity) / 1000,
            unit_price: fromHundredths(line.unitPrice),
            discount: fromHundredths(line.discount),
            gst_rate: fromHundredths(line.gstRate),
            tax_amount: fromHundredths(tax),
            ...splitTax(tax, taxType),
            bill_discount_share: fromHundredths(shares[index]),
            taxable_amount: fromHundredths(taxable),
            line_total: fromHundredths(lineTotal)
        };
    });

    if (fromHundredths(grandTotal) > MAX_AMOUNT || lines.some((line) => fromHundredths(line.base) > MAX_AMOUNT)) {
        throw new AppError(400, "The bill is too large. Amounts cannot be more than ₹9,99,99,99,999.99");
    }

    return {
        subtotal: fromHundredths(grandTotal - totalTax),
        discount: fromHundredths(discount),
        total_tax: fromHundredths(totalTax),
        grand_total: fromHundredths(grandTotal),
        items: computedItems
    };
};

/**
 * Computes bill and line-item totals on the backend from authoritative item master records.
 */
const calculateBillTotals = (requestItems, { itemMap, gstRates, savedLines = [], discount = 0, taxType = null, ...options }) => {
    const savedByItem = new Map(savedLines.map((line) => [line.item_id, line]));
    const savedRates = savedLines.map((line) => Number(line.gst_rate));

    const lines = requestItems.map((reqItem) => {
        const masterItem = itemMap.get(reqItem.item_id);
        const savedLine = savedByItem.get(reqItem.item_id);
        if (!masterItem) {
            throw new AppError(404, `Item not found: ${reqItem.item_id}`);
        }
        if (!masterItem.is_active && !savedLine) {
            throw new AppError(409, `Inactive item cannot be used in a bill: ${masterItem.item_name}`);
        }

        // Lines already on the bill keep the item details saved with them
        const details = savedLine?.item_type
            ? savedLine
            : {
                ...masterItem,
                item_name: savedLine?.item_name ?? masterItem.item_name,
                unit: savedLine?.unit ?? (masterItem.unit_name || "PCS").slice(0, 30),
                is_exempt: savedLine ? false : masterItem.is_exempt
            };
        const gstRate = Number(reqItem.gst_rate ?? masterItem.gst_rate ?? 0);
        if (!details.is_exempt && !gstRates.includes(gstRate) && !savedRates.includes(gstRate)) {
            throw new AppError(
                400,
                `${gstRate}% GST is not available for ${details.item_name}. Choose ${gstRates.map((rate) => `${rate}%`).join(", ")}`
            );
        }

        return {
            item_id: masterItem.item_id,
            item_name: details.item_name,
            hsn_code: details.hsn_code,
            item_type: details.item_type,
            is_exempt: details.is_exempt,
            quantity: reqItem.quantity,
            unit: details.unit,
            unit_price: reqItem.unit_price ?? masterItem.price,
            discount: reqItem.discount ?? 0,
            gst_rate: details.is_exempt ? 0 : gstRate
        };
    });

    return calculateTotalsFromLines(lines, discount, taxType, options);
};

/**
 * Adds the taxable value and allocated bill discount to lines of bills from before both were
 * saved. They follow exactly from the stored columns. Older bills kept the discount out of their lines (subtotal + tax exceeds the grand total),
 * so their lines have no share.
 */
const withLineBreakdown = (items, bill) => {
    const discountInLines =
        toHundredths(bill.discount) > 0n &&
        toHundredths(bill.subtotal) + toHundredths(bill.total_tax) === toHundredths(bill.grand_total);

    return items.map((item) => {
        if (item.taxable_amount != null) return item;
        const lineTotal = toHundredths(item.line_total);
        const share = discountInLines ? calculateLine(item, bill.tax_type).total - lineTotal : 0n;
        return {
            ...item,
            taxable_amount: fromHundredths(lineTotal - toHundredths(item.tax_amount)).toFixed(2),
            bill_discount_share: fromHundredths(share).toFixed(2)
        };
    });
};

/**
 * Adds up the split saved on the lines of a bill. Null when the bill was saved without one.
 */
const sumTaxSplit = (items, taxType) => {
    const sum = (field) =>
        taxType && items.some((item) => item[field] != null)
            ? fromHundredths(items.reduce((total, item) => total + toHundredths(item[field]), 0n)).toFixed(2)
            : null;
    return {
        total_cgst: sum("cgst_amount"),
        total_sgst: sum("sgst_amount"),
        total_igst: sum("igst_amount")
    };
};

/**
 * Divides the saved tax of a bill that was created before the split was saved with it.
 * Halves are taken from the running total, so a spare paisa never builds up on one side.
 */
const splitSavedTax = (items, taxType) => {
    let tax = 0n;
    let cgst = 0n;

    return items.map((item) => {
        const lineTax = toHundredths(item.tax_amount);
        if (!isSameStateTax(taxType)) return { ...item, igst_amount: item.tax_amount };

        const cgstBefore = cgst;
        tax += lineTax;
        cgst = divideHalfUp(tax, 2n);
        const lineCgst = cgst - cgstBefore;
        return {
            ...item,
            cgst_amount: fromHundredths(lineCgst).toFixed(2),
            sgst_amount: fromHundredths(lineTax - lineCgst).toFixed(2)
        };
    });
};

/**
 * Adds up saved lines by HSN/SAC code and GST rate, for the printed tax summary.
 */
const summariseTaxByHsn = (lines) => {
    const groups = new Map();

    lines.forEach((line) => {
        const key = `${line.hsn_code || ""}|${Number(line.gst_rate)}|${Boolean(line.is_exempt)}`;
        const group = groups.get(key) || {
            hsn_code: line.hsn_code || null,
            gst_rate: line.gst_rate,
            is_exempt: Boolean(line.is_exempt),
            taxable: 0n, tax: 0n, cgst: 0n, sgst: 0n, igst: 0n
        };
        const tax = toHundredths(line.tax_amount);
        group.taxable += toHundredths(line.line_total) - tax;
        group.tax += tax;
        group.cgst += toHundredths(line.cgst_amount);
        group.sgst += toHundredths(line.sgst_amount);
        group.igst += toHundredths(line.igst_amount);
        groups.set(key, group);
    });

    const money = (value) => fromHundredths(value).toFixed(2);
    return [...groups.values()].map(({ taxable, tax, cgst, sgst, igst, ...group }) => ({
        ...group,
        taxable_amount: money(taxable),
        tax_amount: money(tax),
        cgst_amount: money(cgst),
        sgst_amount: money(sgst),
        igst_amount: money(igst)
    }));
};

/**
 * Lays out saved bill amounts for the GST invoice. Nothing is recalculated.
 * taxType is null when either state is unknown, and the tax is then left undivided.
 */
const buildInvoiceFigures = (items, taxType, splitIsSaved) => {
    const money = (value) => fromHundredths(value).toFixed(2);
    const lines = splitIsSaved || !taxType ? items : splitSavedTax(items, taxType);
    const totals = { gross: 0n, tax: 0n, amount: 0n };

    // Discount before GST is whatever brings the line from quantity x price to its taxable
    // value, so the printed columns always add up
    const printedLines = lines.map((item) => {
        const { base } = calculateLine(item);
        const tax = toHundredths(item.tax_amount);
        const amount = toHundredths(item.line_total);
        totals.gross += base;
        totals.tax += tax;
        totals.amount += amount;
        return { ...item, discount_before_gst: money(base - (amount - tax)) };
    });

    return {
        lines: printedLines,
        tax_summary: summariseTaxByHsn(lines),
        totals: {
            gross_amount: money(totals.gross),
            discount_before_gst: money(totals.gross - (totals.amount - totals.tax)),
            taxable_amount: money(totals.amount - totals.tax),
            ...sumTaxSplit(lines, taxType)
        }
    };
};

/**
 * Derives payment status from the amount owed and amount_paid. Nothing owed counts as paid.
 */
const derivePaymentStatus = (grandTotal, amountPaid) => {
    const total = round2(grandTotal);
    const paid = round2(amountPaid);

    if (paid >= total) return "Paid";
    if (paid <= 0) return "Unpaid";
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
 * Copies the party details shown on a bill, so later customer/vendor edits don't change it.
 */
const toPartySnapshot = (party, nameField) => ({
    [nameField]: party[nameField],
    mobile: party.mobile,
    email: party.email,
    address: party.address,
    gst_number: party.gst_number,
    state: party.state
});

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

    const pattern = `^${prefix}-(\\d{1,12})$`;
    const matchPattern = `^${prefix}-\\d{1,12}$`;
    const result = await db.query(
        `SELECT COALESCE(MAX(CAST(SUBSTRING(${column} FROM $1) AS BIGINT)), 0) + 1 AS next_num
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
            cgst_amount,
            sgst_amount,
            igst_amount,
            line_total,
            line_no,
            hsn_code,
            item_type,
            is_exempt,
            bill_discount_share,
            taxable_amount
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
        RETURNING *;
    `;

    for (const [index, item] of items.entries()) {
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
            item.cgst_amount,
            item.sgst_amount,
            item.igst_amount,
            item.line_total,
            index + 1,
            item.hsn_code ?? null,
            item.item_type,
            item.is_exempt,
            item.bill_discount_share,
            item.taxable_amount
        ]);
        inserted.push(res.rows[0]);
    }

    return inserted;
};

module.exports = {
    MAX_AMOUNT,
    round2,
    toHundredths,
    fromHundredths,
    calculateTax,
    splitTax,
    calculateTotalsFromLines,
    calculateBillTotals,
    withLineBreakdown,
    buildInvoiceFigures,
    sumTaxSplit,
    derivePaymentStatus,
    formatSequenceNumber,
    buildPagination,
    fetchActiveParty,
    toPartySnapshot,
    fetchItemMap,
    getNextSequenceNumber,
    insertBillItems
};
