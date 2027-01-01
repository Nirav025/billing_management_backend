const { z } = require("zod");
const {
    uuidSchema,
    idParamSchema,
    numberField,
    optionalNullableString,
    dateStringSchema,
    listQuerySchema
} = require("../utils/validationHelpers");

const PURCHASE_REFERENCE_REGEX = /^PUR-\d{6}$/;

const getTodayDateString = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};

const purchaseReferenceSchema = z
    .string({
        error: "Purchase reference number is required"
    })
    .trim()
    .transform((val) => val.toUpperCase())
    .pipe(
        z.string()
            .min(1, "Purchase reference number is required")
            .regex(
                PURCHASE_REFERENCE_REGEX,
                "Purchase reference must follow format PUR-000001 (prefix PUR- followed by 6 digits)"
            )
    );

const billItemSchema = z.object({
    item_id: uuidSchema("Item ID"),
    quantity: numberField("Quantity")
        .pipe(z.number().finite("Quantity must be a valid number").positive("Quantity must be greater than 0")),
    unit_price: numberField("Unit price")
        .pipe(z.number().finite("Unit price must be a valid number").nonnegative("Unit price cannot be negative"))
        .optional(),
    discount: numberField("Item discount")
        .pipe(z.number().finite("Item discount must be a valid number").nonnegative("Item discount cannot be negative"))
        .default(0),
    gst_rate: numberField("GST rate")
        .pipe(
            z.number()
                .finite("GST rate must be a valid number")
                .min(0, "GST rate cannot be negative")
                .max(100, "GST rate cannot exceed 100")
        )
        .optional()
});

const createPurchaseBillSchema = z.object({
    vendor_id: uuidSchema("Vendor ID"),
    purchase_reference_number: purchaseReferenceSchema,
    vendor_invoice_number: optionalNullableString(100, "Vendor invoice number"),
    bill_date: dateStringSchema("Bill date").refine(
        (val) => val <= getTodayDateString(),
        "Bill date cannot be in the future"
    ),
    due_date: dateStringSchema("Due date").nullable().optional(),
    discount: numberField("Bill discount")
        .pipe(z.number().finite("Bill discount must be a valid number").nonnegative("Bill discount cannot be negative"))
        .default(0),
    items: z
        .array(billItemSchema)
        .min(1, "At least one bill item is required")
}).refine(
    (data) => !data.due_date || data.due_date >= data.bill_date,
    {
        message: "Due date cannot be earlier than bill date",
        path: ["due_date"]
    }
);

const updatePurchaseBillSchema = z.object({
    vendor_id: uuidSchema("Vendor ID").optional(),
    vendor_invoice_number: optionalNullableString(100, "Vendor invoice number"),
    bill_date: dateStringSchema("Bill date")
        .refine(
            (val) => val <= getTodayDateString(),
            "Bill date cannot be in the future"
        )
        .optional(),
    due_date: dateStringSchema("Due date").nullable().optional(),
    discount: numberField("Bill discount")
        .pipe(z.number().finite("Bill discount must be a valid number").nonnegative("Bill discount cannot be negative"))
        .optional(),
    items: z
        .array(billItemSchema)
        .min(1, "At least one bill item is required")
        .optional()
}).refine(
    (data) => Object.keys(data).length > 0,
    "Please provide at least one field to update"
).refine(
    (data) => !data.bill_date || !data.due_date || data.due_date >= data.bill_date,
    {
        message: "Due date cannot be earlier than bill date",
        path: ["due_date"]
    }
);

const cancelPurchaseBillSchema = z.object({
    cancellation_reason: z
        .string()
        .trim()
        .min(1, "Cancellation reason is required")
        .max(1000, "Cancellation reason must not exceed 1000 characters")
});

const purchaseBillIdParamSchema = idParamSchema("id", "Purchase Bill ID");

const listPurchaseBillQuerySchema = listQuerySchema(
    [
        "purchase_reference_number",
        "vendor_invoice_number",
        "bill_date",
        "due_date",
        "grand_total",
        "balance_due",
        "status",
        "created_at",
        "vendor_name"
    ],
    "created_at"
).extend({
    status: z.enum(["Unpaid", "Partially Paid", "Paid", "Cancelled"]).optional(),
    vendor_id: uuidSchema("Vendor ID").optional(),
    startDate: dateStringSchema("Start date").optional(),
    endDate: dateStringSchema("End date").optional()
});

module.exports = {
    createPurchaseBillSchema,
    updatePurchaseBillSchema,
    cancelPurchaseBillSchema,
    purchaseBillIdParamSchema,
    listPurchaseBillQuerySchema
};
