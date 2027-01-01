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
    stateSchema,
    listQuerySchema
} = require("../utils/validationHelpers");

const INVOICE_NUMBER_REGEX = /^SAL-\d{6}$/;

const invoiceNumberSchema = z
    .string({
        error: "Invoice number is required"
    })
    .min(1, "Invoice number is required")
    .regex(
        INVOICE_NUMBER_REGEX,
        "Invoice number must follow format SAL-000001 (prefix SAL- followed by 6 digits)"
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

// Details entered on the bill for a walk-in or unregistered customer
const buyerSchema = z.object({
    customer_name: optionalNullableString(150, "Customer name"),
    mobile: optionalNullableString(15, "Mobile number"),
    address: optionalNullableString(2000, "Address"),
    state: stateSchema
});

// Used to create a bill, and to save or issue a draft
const saveSalesBillSchema = z.object({
    is_draft: z.boolean().default(false),
    // Left out for a walk-in sale
    customer_id: uuidSchema("Customer ID").nullable().optional(),
    buyer: buyerSchema.nullable().optional(),
    place_of_supply: placeOfSupplySchema,
    delivery_address: optionalNullableString(2000, "Delivery address"),
    delivery_state: placeOfSupplySchema,
    // Given out by the server when left out
    invoice_number: invoiceNumberSchema.optional(),
    bill_date: pastOrTodaySchema("Bill date"),
    due_date: dateStringSchema("Due date").nullable().optional(),
    discount: moneyField("Bill discount").default(0),
    items: z
        .array(billItemSchema)
        .min(1, "At least one bill item is required"),
    payment: billPaymentSchema.nullable().optional(),
    request_id: uuidSchema("Request ID").optional()
}).refine(
    (data) => !data.due_date || data.due_date >= data.bill_date,
    {
        message: "Due date cannot be earlier than bill date",
        path: ["due_date"]
    }
).refine(
    (data) => !data.delivery_address || data.delivery_state,
    {
        message: "Select the delivery state",
        path: ["delivery_state"]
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
    "bill_date"
).extend({
    status: z.enum(["Draft", "Unpaid", "Partially Paid", "Paid", "Cancelled", "Outstanding"]).optional(),
    customer_id: uuidSchema("Customer ID").optional(),
    startDate: dateStringSchema("Start date").optional(),
    endDate: dateStringSchema("End date").optional()
});

module.exports = {
    saveSalesBillSchema,
    cancelSalesBillSchema,
    salesBillIdParamSchema,
    listSalesBillQuerySchema
};
