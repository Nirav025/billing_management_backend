
const { z } = require("zod");

const { moneyField, gstRateField, optionalNullableString, getHsnError, refineWith } = require("../utils/validationHelpers");

const uuidField = (fieldName) =>
    z.string().uuid(`${fieldName} must be a valid UUID`);

// Checked against the item type once both are known
const hsnCodeField = optionalNullableString(8, "HSN/SAC code");

const itemTypeField = z.enum(["goods", "service"], { error: "Choose goods or service" });

const createItemSchema = z.object({
    category_id: uuidField("Category ID"),

    unit_id: uuidField("Unit ID"),

    item_name: z.string()
        .trim()
        .min(1, "Item name is required")
        .max(150, "Item name cannot exceed 150 characters"),

    description: z.string().trim().nullable().optional(),
    sku: z.string().trim().nullable().optional(),

    price: moneyField("Price"),

    hsn_code: hsnCodeField,

    gst_rate: gstRateField.default(0),

    item_type: itemTypeField.default("goods"),

    is_exempt: z.boolean().default(false)
}).superRefine(refineWith((data) => {
    const message = getHsnError(data.hsn_code, data.item_type);
    return message ? [{ field: "hsn_code", message }] : [];
}));

const updateItemSchema = z.object({
    category_id: uuidField("Category ID").optional(),

    unit_id: uuidField("Unit ID").optional(),

    item_name: z.string().trim()
        .min(1, "Item name cannot be empty")
        .max(150, "Item name cannot exceed 150 characters")
        .optional(),

    description: z.string().trim().nullable().optional(),
    sku: z.string().trim().nullable().optional(),

    price: moneyField("Price").optional(),

    hsn_code: hsnCodeField,

    gst_rate: gstRateField.optional(),

    item_type: itemTypeField.optional(),

    is_exempt: z.boolean().optional(),

    is_active: z.preprocess(
        (value) => {
            if (value === "true") return true;
            if (value === "false") return false;
            return value;
        },
        z.boolean().optional()
    )
}).refine(
    (data) => Object.keys(data).length > 0,
    "Please provide at least one field to update"
);

module.exports = {
    createItemSchema,
    updateItemSchema
};
