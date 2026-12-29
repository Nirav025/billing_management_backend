const { z } = require("zod");
const {
    uuidSchema,
    idParamSchema,
    numberField,
    optionalNullableString,
    dateStringSchema
} = require("../utils/validationHelpers");

const createPurchasePaymentSchema = z.object({
    payment_date: dateStringSchema("Payment date"),
    amount: numberField("Amount")
        .pipe(z.number().positive("Payment amount must be greater than zero")),
    payment_method: z
        .string()
        .trim()
        .min(1, "Payment method is required")
        .max(50, "Payment method must not exceed 50 characters"),
    reference_number: optionalNullableString(100, "Reference number")
});

const purchasePaymentBillIdParamSchema = idParamSchema("billId", "Purchase Bill ID");

const purchasePaymentDetailParamSchema = z.object({
    billId: uuidSchema("Purchase Bill ID"),
    paymentId: uuidSchema("Payment ID")
});

module.exports = {
    createPurchasePaymentSchema,
    purchasePaymentBillIdParamSchema,
    purchasePaymentDetailParamSchema
};
