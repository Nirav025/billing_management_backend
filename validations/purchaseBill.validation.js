const { z } = require("zod");
const {
    uuidSchema,
    idParamSchema,
    moneyField,
    quantityField,
    gstRateField,
    optionalNullableString,
    dateStringSchema,
    pastOrTodaySchema,
    placeOfSupplySchema,
    listQuerySchema
} = require("../utils/validationHelpers");

const PURCHASE_REFERENCE_REGEX = /^PUR-\d{6}$/;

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
    quantity: quantityField("Quantity"),
    unit_price: moneyField("Unit price").optional(),
    discount: moneyField("Item discount").default(0),
    gst_rate: gstRateField.optional()
});

// Payment recorded together with the new bill
const billPaymentSchema = z.object({
    pay_in_full: z.boolean().default(false),
    amount: moneyField("Amount").pipe(z.number().positive("Payment amount must be greater than zero")).optional(),
    payment_date: pastOrTodaySchema("Payment date"),
    payment_method: z.string().trim().min(1, "Payment method is required").max(50, "Payment method must not exceed 50 characters"),
    reference_number: optionalNullableString(100, "Reference number"),
    is_advance: z.boolean().optional()
}).refine((data) => data.pay_in_full || data.amount !== undefined, {
    message: "Enter the amount paid",
    path: ["amount"]
});

// Small difference between the vendor's rounded tax and the calculated tax
const taxCorrectionField = moneyField("Tax correction", -1)
    .pipe(z.number().max(1, "Tax correction cannot be more than 1"));

const createPurchaseBillSchema = z.object({
    vendor_id: uuidSchema("Vendor ID"),
    place_of_supply: placeOfSupplySchema,
    purchase_reference_number: purchaseReferenceSchema,
    vendor_invoice_number: optionalNullableString(100, "Vendor invoice number"),
    bill_date: pastOrTodaySchema("Bill date"),
    due_date: dateStringSchema("Due date").nullable().optional(),
    discount: moneyField("Bill discount").default(0),
    discount_before_gst: z.boolean().default(false),
    tax_correction: taxCorrectionField.default(0),
    payment: billPaymentSchema.nullable().optional(),
    // Confirms a vendor invoice number that is already on another bill
    allow_duplicate_invoice: z.boolean().optional(),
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
    place_of_supply: placeOfSupplySchema,
    vendor_invoice_number: optionalNullableString(100, "Vendor invoice number"),
    bill_date: pastOrTodaySchema("Bill date").optional(),
    due_date: dateStringSchema("Due date").nullable().optional(),
    discount: moneyField("Bill discount").optional(),
    discount_before_gst: z.boolean().optional(),
    tax_correction: taxCorrectionField.optional(),
    allow_duplicate_invoice: z.boolean().optional(),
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
    "bill_date"
).extend({
    status: z.enum(["Unpaid", "Partially Paid", "Paid", "Cancelled", "Outstanding"]).optional(),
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
