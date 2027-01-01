
const UNIQUE_CONSTRAINT_MESSAGES = {
    categories_category_name_key: "Category name already exists",
    idx_categories_user_name_unique: "Category name already exists",
    units_unit_name_key: "Unit name already exists",
    idx_units_user_name_unique: "Unit name already exists",
    items_sku_key: "Item SKU already exists",
    idx_items_user_sku_unique: "Item SKU already exists",
    idx_items_user_category_name_unique: "Item already exists in this category",
    sales_bills_invoice_number_key: "Invoice number already exists",
    sales_bills_user_invoice_number_key: "Invoice number already exists",
    idx_sales_bills_user_fy_invoice_unique: "Invoice number already exists for this financial year",
    purchase_bills_purchase_reference_number_key: "Purchase reference number already exists",
    purchase_bills_user_purchase_ref_key: "Purchase reference number already exists",
    idx_credit_notes_user_number_unique: "Credit note number already exists",
    idx_purchase_bills_user_ref_unique: "Purchase reference number already exists",
    users_email_key: "An account with this email already exists",
    idx_users_email_lower: "An account with this email already exists"
};

const errorMiddleware = (err, req, res, next) => {
    if (err.statusCode) {
        const payload = {
            success: false,
            message: err.message,
            data: err.data ?? null
        };

        if (err.errors) {
            payload.errors = err.errors;
        }

        return res.status(err.statusCode).json(payload);
    }

    // Duplicate unique constraint
    if (err.code === "23505") {
        const message =
            UNIQUE_CONSTRAINT_MESSAGES[err.constraint] ||
            "Duplicate record already exists";

        return res.status(409).json({
            success: false,
            message,
            data: null
        });
    }

    // Foreign key constraint
    if (err.code === "23503") {
        let message = "Referenced record does not exist or is already in use";

        if (err.constraint && err.constraint.includes("category")) {
            message = "This category is already in use";
        } else if (err.constraint && err.constraint.includes("unit")) {
            message = "This unit is already in use";
        }

        return res.status(409).json({
            success: false,
            message,
            data: null
        });
    }

    // Invalid input syntax (e.g. malformed UUID or date)
    if (err.code === "22P02" || err.code === "22007" || err.code === "22008") {
        return res.status(400).json({
            success: false,
            message: "Invalid input format",
            data: null
        });
    }

    // Number too large for its column
    if (err.code === "22003") {
        return res.status(400).json({
            success: false,
            message: "A number is too large to save",
            data: null
        });
    }

    // Check constraint violation
    if (err.code === "23514") {
        return res.status(400).json({
            success: false,
            message: "Invalid value violates database constraint",
            data: null
        });
    }

    return res.status(500).json({
        success: false,
        message: "Internal server error",
        data: null
    });
};

module.exports = errorMiddleware;
