const pool = require("../config/db");
const { getIndiaToday } = require("../utils/validationHelpers");

// Draft and cancelled bills are left out of every total
const ISSUED = "status NOT IN ('Draft', 'Cancelled')";

const formatDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};

const resolveDateRange = ({ filter, startDate, endDate }) => {
    if (startDate && endDate) {
        return {
            startDate,
            endDate,
            appliedFilter: "custom"
        };
    }

    const today = new Date(`${getIndiaToday()}T00:00:00`);
    const activeFilter = filter || "thisMonth";

    if (activeFilter === "last7Days") {
        const start = new Date(today);
        start.setDate(start.getDate() - 6);
        return {
            startDate: formatDate(start),
            endDate: formatDate(today),
            appliedFilter: "last7Days"
        };
    }

    if (activeFilter === "last30Days") {
        const start = new Date(today);
        start.setDate(start.getDate() - 29);
        return {
            startDate: formatDate(start),
            endDate: formatDate(today),
            appliedFilter: "last30Days"
        };
    }

    if (activeFilter === "lastMonth") {
        const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        const end = new Date(today.getFullYear(), today.getMonth(), 0);
        return {
            startDate: formatDate(start),
            endDate: formatDate(end),
            appliedFilter: "lastMonth"
        };
    }

    // Default: thisMonth
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    return {
        startDate: formatDate(start),
        endDate: formatDate(end),
        appliedFilter: "thisMonth"
    };
};

// 1. Dashboard Summary
const getSummary = async (query, userId) => {
    const { startDate, endDate, appliedFilter } = resolveDateRange(query);

    const sql = `
        SELECT
            (
                SELECT COALESCE(SUM(grand_total), 0)
                FROM sales_bills
                WHERE user_id = $3
                  AND ${ISSUED}
                  AND bill_date BETWEEN $1::date AND $2::date
            ) - (
                SELECT COALESCE(SUM(total_amount), 0)
                FROM credit_notes
                WHERE user_id = $3
                  AND credit_note_date BETWEEN $1::date AND $2::date
            ) AS total_sales,
            (
                SELECT COALESCE(SUM(grand_total), 0)
                FROM purchase_bills
                WHERE user_id = $3
                  AND ${ISSUED}
                  AND bill_date BETWEEN $1::date AND $2::date
            ) AS total_purchase,
            (
                SELECT COALESCE(SUM(balance_due), 0)
                FROM sales_bills
                WHERE user_id = $3
                  AND ${ISSUED}
                  AND balance_due > 0
            ) AS total_receivable,
            (
                SELECT COALESCE(SUM(balance_due), 0)
                FROM purchase_bills
                WHERE user_id = $3
                  AND ${ISSUED}
                  AND balance_due > 0
            ) AS total_payable;
    `;

    const result = await pool.query(sql, [startDate, endDate, userId]);
    const row = result.rows[0];

    return {
        total_sales: Number(row.total_sales),
        total_purchase: Number(row.total_purchase),
        total_receivable: Number(row.total_receivable),
        total_payable: Number(row.total_payable),
        applied_filter: appliedFilter,
        date_range: {
            start_date: startDate,
            end_date: endDate
        }
    };
};

// 2. Sales and Purchase Chart
const getSalesPurchaseChart = async (query, userId) => {
    const { startDate, endDate } = resolveDateRange(query);
    const grouping = query.grouping || "day";
    const intervalUnit = grouping === "month" ? "1 month" : "1 day";
    const truncUnit = grouping === "month" ? "month" : "day";
    const dateFormat = grouping === "month" ? "YYYY-MM" : "YYYY-MM-DD";

    const sql = `
        WITH series AS (
            SELECT DATE_TRUNC($3, gs)::date AS period_start
            FROM generate_series(
                DATE_TRUNC($3, $1::date),
                DATE_TRUNC($3, $2::date),
                $4::interval
            ) AS gs
        ),
        sales_agg AS (
            SELECT DATE_TRUNC($3, entry_date)::date AS period_start, SUM(amount) AS total_sales
            FROM (
                SELECT bill_date AS entry_date, grand_total AS amount
                FROM sales_bills
                WHERE user_id = $6 AND ${ISSUED}
                UNION ALL
                SELECT credit_note_date, -total_amount
                FROM credit_notes
                WHERE user_id = $6
            ) AS entries
            WHERE entry_date BETWEEN $1::date AND $2::date
            GROUP BY 1
        ),
        purchase_agg AS (
            SELECT
                DATE_TRUNC($3, bill_date)::date AS period_start,
                COALESCE(SUM(grand_total), 0) AS total_purchase
            FROM purchase_bills
            WHERE user_id = $6
              AND ${ISSUED}
              AND bill_date BETWEEN $1::date AND $2::date
            GROUP BY 1
        )
        SELECT
            TO_CHAR(s.period_start, $5) AS date,
            COALESCE(sa.total_sales, 0) AS total_sales,
            COALESCE(pa.total_purchase, 0) AS total_purchase
        FROM series s
        LEFT JOIN sales_agg sa ON s.period_start = sa.period_start
        LEFT JOIN purchase_agg pa ON s.period_start = pa.period_start
        ORDER BY s.period_start ASC;
    `;

    const result = await pool.query(sql, [
        startDate,
        endDate,
        truncUnit,
        intervalUnit,
        dateFormat,
        userId
    ]);

    return result.rows.map((row) => ({
        date: row.date,
        total_sales: Number(row.total_sales),
        total_purchase: Number(row.total_purchase)
    }));
};

// 3. Top Selling Items
const getTopSellingItems = async (query, userId) => {
    const { startDate, endDate } = resolveDateRange(query);
    const limit = query.limit || 5;

    const sql = `
        SELECT
            sbi.item_id,
            MAX(sbi.item_name) AS item_name,
            SUM(entries.quantity) AS total_quantity_sold,
            SUM(entries.amount) AS total_sales_amount
        FROM (
            SELECT sbi.sales_bill_item_id, sbi.quantity, sbi.line_total AS amount
            FROM sales_bill_items sbi
            INNER JOIN sales_bills sb ON sbi.sales_bill_id = sb.sales_bill_id
            WHERE sb.user_id = $4
              AND sb.status NOT IN ('Draft', 'Cancelled')
              AND sb.bill_date BETWEEN $1::date AND $2::date
            UNION ALL
            SELECT cni.sales_bill_item_id, -cni.quantity, -cni.amount
            FROM credit_note_items cni
            INNER JOIN credit_notes cn ON cni.credit_note_id = cn.credit_note_id
            WHERE cn.user_id = $4
              AND cn.credit_note_date BETWEEN $1::date AND $2::date
        ) AS entries
        INNER JOIN sales_bill_items sbi ON sbi.sales_bill_item_id = entries.sales_bill_item_id
        GROUP BY sbi.item_id
        HAVING SUM(entries.amount) > 0
        ORDER BY total_quantity_sold DESC, total_sales_amount DESC
        LIMIT $3;
    `;

    const result = await pool.query(sql, [startDate, endDate, limit, userId]);

    return result.rows.map((row) => ({
        item_id: row.item_id,
        item_name: row.item_name,
        total_quantity_sold: Number(row.total_quantity_sold),
        total_sales_amount: Number(row.total_sales_amount)
    }));
};

// 4. Customer Receivables
const getCustomerReceivables = async (query, userId) => {
    const conditions = ["sb.user_id = $1", "sb.status NOT IN ('Draft', 'Cancelled')", "sb.balance_due > 0"];
    const params = [userId];

    if (query.customer_id) {
        params.push(query.customer_id);
        conditions.push(`sb.customer_id = $${params.length}`);
    }

    if (query.overdueOnly === true) {
        conditions.push("sb.due_date IS NOT NULL AND sb.due_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date");
    }

    let limitClause = "";
    if (query.limit) {
        params.push(query.limit);
        limitClause = `LIMIT $${params.length}`;
    }

    const sql = `
        SELECT
            sb.sales_bill_id,
            sb.customer_id,
            COALESCE(sb.customer_snapshot, to_jsonb(c))->>'customer_name' AS customer_name,
            COALESCE(sb.customer_snapshot, to_jsonb(c))->>'mobile' AS customer_mobile,
            sb.invoice_number,
            sb.bill_date,
            sb.grand_total,
            sb.amount_paid,
            sb.balance_due,
            sb.due_date,
            GREATEST((NOW() AT TIME ZONE 'Asia/Kolkata')::date - sb.due_date, 0) AS days_overdue,
            (sb.due_date IS NOT NULL AND sb.due_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date AND sb.balance_due > 0) AS is_overdue
        FROM sales_bills sb
        LEFT JOIN customers c ON sb.customer_id = c.customer_id AND c.user_id = $1
        WHERE ${conditions.join(" AND ")}
        ORDER BY sb.due_date ASC NULLS LAST, sb.bill_date ASC, sb.created_at ASC
        ${limitClause};
    `;

    const result = await pool.query(sql, params);

    return result.rows.map((row) => ({
        sales_bill_id: row.sales_bill_id,
        customer_id: row.customer_id,
        customer_name: row.customer_name,
        customer_mobile: row.customer_mobile,
        invoice_number: row.invoice_number,
        bill_date: row.bill_date,
        grand_total: Number(row.grand_total),
        amount_paid: Number(row.amount_paid),
        balance_due: Number(row.balance_due),
        due_date: row.due_date,
        days_overdue: row.due_date ? row.days_overdue : 0,
        is_overdue: row.is_overdue
    }));
};

// 5. Vendor Payables
const getVendorPayables = async (query, userId) => {
    const conditions = ["pb.user_id = $1", "pb.status <> 'Cancelled'", "pb.balance_due > 0"];
    const params = [userId];

    if (query.vendor_id) {
        params.push(query.vendor_id);
        conditions.push(`pb.vendor_id = $${params.length}`);
    }

    if (query.overdueOnly === true) {
        conditions.push("pb.due_date IS NOT NULL AND pb.due_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date");
    }

    let limitClause = "";
    if (query.limit) {
        params.push(query.limit);
        limitClause = `LIMIT $${params.length}`;
    }

    const sql = `
        SELECT
            pb.purchase_bill_id,
            pb.vendor_id,
            COALESCE(pb.vendor_snapshot, to_jsonb(v))->>'vendor_name' AS vendor_name,
            pb.purchase_reference_number,
            pb.vendor_invoice_number,
            pb.bill_date,
            pb.grand_total,
            pb.amount_paid,
            pb.balance_due,
            pb.due_date,
            GREATEST((NOW() AT TIME ZONE 'Asia/Kolkata')::date - pb.due_date, 0) AS days_overdue,
            (pb.due_date IS NOT NULL AND pb.due_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date AND pb.balance_due > 0) AS is_overdue
        FROM purchase_bills pb
        LEFT JOIN vendors v ON pb.vendor_id = v.vendor_id AND v.user_id = $1
        WHERE ${conditions.join(" AND ")}
        ORDER BY pb.due_date ASC NULLS LAST, pb.bill_date ASC, pb.created_at ASC
        ${limitClause};
    `;

    const result = await pool.query(sql, params);

    return result.rows.map((row) => ({
        purchase_bill_id: row.purchase_bill_id,
        vendor_id: row.vendor_id,
        vendor_name: row.vendor_name,
        purchase_reference_number: row.purchase_reference_number,
        vendor_invoice_number: row.vendor_invoice_number,
        bill_date: row.bill_date,
        grand_total: Number(row.grand_total),
        amount_paid: Number(row.amount_paid),
        balance_due: Number(row.balance_due),
        due_date: row.due_date,
        days_overdue: row.due_date ? row.days_overdue : 0,
        is_overdue: row.is_overdue
    }));
};

// 6. GST Summary: taxable value and tax of issued sales bills, less credit notes, for GST returns
const getGstSummary = async (query, userId) => {
    const { startDate, endDate } = resolveDateRange(query);
    const sql = `
        WITH entries AS (
            SELECT sbi.sales_bill_item_id, 1 AS sign, sbi.quantity, sbi.line_total - sbi.tax_amount AS taxable,
                   sbi.tax_amount, sbi.cgst_amount, sbi.sgst_amount, sbi.igst_amount
            FROM sales_bill_items sbi
            INNER JOIN sales_bills sb ON sbi.sales_bill_id = sb.sales_bill_id
            WHERE sb.user_id = $1
              AND sb.status NOT IN ('Draft', 'Cancelled')
              AND sb.bill_date BETWEEN $2::date AND $3::date
            UNION ALL
            SELECT cni.sales_bill_item_id, -1, cni.quantity, cni.taxable_amount,
                   cni.tax_amount, cni.cgst_amount, cni.sgst_amount, cni.igst_amount
            FROM credit_note_items cni
            INNER JOIN credit_notes cn ON cni.credit_note_id = cn.credit_note_id
            WHERE cn.user_id = $1
              AND cn.credit_note_date BETWEEN $2::date AND $3::date
        )
        SELECT
            GROUPING(line.hsn) = 1 AS is_rate_total,
            line.hsn AS hsn_code,
            line.unit,
            line.gst_rate,
            line.is_exempt,
            SUM(e.sign * e.quantity) AS quantity,
            SUM(e.sign * e.taxable) AS taxable_amount,
            SUM(e.sign * e.tax_amount) AS tax_amount,
            COALESCE(SUM(e.sign * e.cgst_amount), 0) AS cgst_amount,
            COALESCE(SUM(e.sign * e.sgst_amount), 0) AS sgst_amount,
            COALESCE(SUM(e.sign * e.igst_amount), 0) AS igst_amount
        FROM entries e
        INNER JOIN (
            SELECT sbi.sales_bill_item_id, sbi.gst_rate, sbi.unit,
                   COALESCE(sbi.is_exempt, FALSE) AS is_exempt,
                   COALESCE(CASE WHEN sbi.item_type IS NULL THEN i.hsn_code ELSE sbi.hsn_code END, '') AS hsn
            FROM sales_bill_items sbi
            LEFT JOIN items i ON sbi.item_id = i.item_id
        ) AS line ON line.sales_bill_item_id = e.sales_bill_item_id
        GROUP BY GROUPING SETS (
            (line.gst_rate, line.is_exempt),
            (line.hsn, line.unit, line.gst_rate, line.is_exempt)
        )
        ORDER BY line.hsn, line.gst_rate, line.is_exempt;
    `;
    const { rows } = await pool.query(sql, [userId, startDate, endDate]);
    const toRow = ({ is_rate_total: _isRateTotal, ...row }) => row;

    return {
        date_range: { start_date: startDate, end_date: endDate },
        by_rate: rows.filter((row) => row.is_rate_total).map(({ hsn_code: _hsn, unit: _unit, quantity: _quantity, ...row }) => toRow(row)),
        by_hsn: rows.filter((row) => !row.is_rate_total).map(toRow)
    };
};

module.exports = {
    getGstSummary,
    getSummary,
    getSalesPurchaseChart,
    getTopSellingItems,
    getCustomerReceivables,
    getVendorPayables
};
