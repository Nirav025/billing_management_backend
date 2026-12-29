
const UNIQUE_CONSTRAINT_MESSAGES = {
    categories_category_name_key: "Category name already exists",
    units_unit_name_key: "Unit name already exists",
    items_sku_key: "Item SKU already exists",
    sales_bills_invoice_number_key: "Invoice number already exists",
    purchase_bills_purchase_reference_number_key: "Purchase reference number already exists"
};

const errorMiddleware = (err, req, res, next) => {
    if (err.statusCode) {
        const payload = {
            success: false,
            message: err.message,
            data: null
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
