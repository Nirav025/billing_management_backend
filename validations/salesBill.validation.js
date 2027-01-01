const { z } = require("zod");
const {
    uuidSchema,
    idParamSchema,
    numberField,
    optionalNullableString,
    dateStringSchema,
    listQuerySchema
} = require("../utils/validationHelpers");

const INVOICE_NUMBER_REGEX = /^[A-Za-z0-9/-]{1,16}$/;

const getTodayDateString = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};

const invoiceNumberSchema = z
    .string({
        error: "Invoice number is required"
    })
    .trim()
    .min(1, "Invoice number is required")
    .max(16, "Invoice number must not exceed 16 characters")
    .regex(
        INVOICE_NUMBER_REGEX,
        "Invoice number can only contain letters, numbers, hyphens (-), and slashes (/)"
    )
    .transform((val) => val.toUpperCase());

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

const createSalesBillSchema = z.object({
    customer_id: uuidSchema("Customer ID"),
    invoice_number: invoiceNumberSchema,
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

const updateSalesBillSchema = z.object({
    customer_id: uuidSchema("Customer ID").optional(),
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

const cancelSalesBillSchema = z.object({
    cancellation_reason: z
        .string()
        .trim()
        .min(1, "Cancellation reason is required")
        .max(1000, "Cancellation reason must not exceed 1000 characters")
});

const salesBillIdParamSchema = idParamSchema("id", "Sales Bill ID");

const listSalesBillQuerySchema = listQuerySchema(
    ["invoice_number", "bill_date", "due_date", "grand_total", "balance_due", "status", "created_at", "customer_name"],
    "created_at"
).extend({
    status: z.enum(["Unpaid", "Partially Paid", "Paid", "Cancelled"]).optional(),
    customer_id: uuidSchema("Customer ID").optional(),
    startDate: dateStringSchema("Start date").optional(),
    endDate: dateStringSchema("End date").optional()
});

module.exports = {
    createSalesBillSchema,
    updateSalesBillSchema,
    cancelSalesBillSchema,
    salesBillIdParamSchema,
    listSalesBillQuerySchema
};
