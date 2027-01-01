const { z } = require("zod");
const {
    uuidSchema,
    idParamSchema,
    moneyField,
    numberField,
    pastOrTodaySchema
} = require("../utils/validationHelpers");

const createCreditNoteSchema = z.object({
    credit_note_date: pastOrTodaySchema("Credit note date"),
    reason: z.string({ error: "Reason is required" })
        .trim()
        .min(1, "Reason is required")
        .max(1000, "Reason must not exceed 1000 characters"),
    items: z.array(z.object({
        sales_bill_item_id: uuidSchema("Bill line ID"),
        // Left at 0 when the price is reduced without taking goods back
        quantity: numberField("Quantity").pipe(
            z.number()
                .nonnegative("Quantity cannot be negative")
                .refine((value) => Number(value.toFixed(3)) === value, "Quantity can have at most three decimals")
        ).default(0),
        amount: moneyField("Credit amount").pipe(z.number().positive("Credit amount must be greater than zero"))
    }))
        .min(1, "Enter a credit amount for at least one item")
        .refine(
            (items) => new Set(items.map((item) => item.sales_bill_item_id)).size === items.length,
            "Each bill line can appear only once"
        ),
    request_id: uuidSchema("Request ID").optional()
});

const creditNoteIdParamSchema = idParamSchema("id", "Credit Note ID");

module.exports = { createCreditNoteSchema, creditNoteIdParamSchema };
