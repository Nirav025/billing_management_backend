const { z } = require("zod");
const {
    uuidSchema,
    idParamSchema,
    moneyField,
    optionalNullableString,
    pastOrTodaySchema
} = require("../utils/validationHelpers");

const createSalesPaymentSchema = z.object({
    payment_date: pastOrTodaySchema("Payment date"),
    amount: moneyField("Amount")
        .pipe(z.number().positive("Payment amount must be greater than zero")),
    payment_method: z
        .string()
        .trim()
        .min(1, "Payment method is required")
        .max(50, "Payment method must not exceed 50 characters"),
    reference_number: optionalNullableString(100, "Reference number"),
    // Confirms a payment dated before the bill
    is_advance: z.boolean().optional()
});

const reverseSalesPaymentSchema = z.object({
    reversal_reason: z
        .string()
        .trim()
        .min(1, "Reversal reason is required")
        .max(1000, "Reversal reason must not exceed 1000 characters")
});

const salesPaymentBillIdParamSchema = idParamSchema("billId", "Sales Bill ID");

const salesPaymentDetailParamSchema = z.object({
    billId: uuidSchema("Sales Bill ID"),
    paymentId: uuidSchema("Payment ID")
});

module.exports = {
    createSalesPaymentSchema,
    reverseSalesPaymentSchema,
    salesPaymentBillIdParamSchema,
    salesPaymentDetailParamSchema
};
