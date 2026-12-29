
const { z } = require("zod");

const numberField = (fieldName) =>
    z.string()
        .trim()
        .min(1, `${fieldName} is required`)
        .or(z.number())
        .pipe(
            z.coerce.number({
                error: `${fieldName} must be a valid number`
            })
        );

const uuidField = (fieldName) =>
    z.string().uuid(`${fieldName} must be a valid UUID`);

const createItemSchema = z.object({
    category_id: uuidField("Category ID"),

    unit_id: uuidField("Unit ID"),

    item_name: z.string()
        .trim()
        .min(1, "Item name is required")
        .max(150, "Item name cannot exceed 150 characters"),

    description: z.string().trim().nullable().optional(),
    sku: z.string().trim().nullable().optional(),

    selling_price: numberField("Selling price")
        .pipe(z.number().nonnegative("Selling price cannot be negative")),

    purchase_price: numberField("Purchase price")
        .pipe(z.number().nonnegative("Purchase price cannot be negative")),

    hsn_code: z.string().trim()
        .max(20, "HSN code cannot exceed 20 characters")
        .nullable()
        .optional(),

    gst_rate: numberField("GST rate")
        .pipe(
            z.number()
                .min(0, "GST rate cannot be negative")
                .max(100, "GST rate cannot exceed 100")
        )
        .default(0)
});

const updateItemSchema = z.object({
    category_id: uuidField("Category ID").optional(),

    unit_id: uuidField("Unit ID").optional(),

    item_name: z.string().trim()
        .min(1, "Item name cannot be empty")
        .max(150, "Item name cannot exceed 150 characters")
        .optional(),

    description: z.string().trim().nullable().optional(),
    sku: z.string().trim().nullable().optional(),

    selling_price: numberField("Selling price")
        .pipe(z.number().nonnegative("Selling price cannot be negative"))
        .optional(),

    purchase_price: numberField("Purchase price")
        .pipe(z.number().nonnegative("Purchase price cannot be negative"))
        .optional(),

    hsn_code: z.string().trim()
        .max(20, "HSN code cannot exceed 20 characters")
        .nullable()
        .optional(),

    gst_rate: numberField("GST rate")
        .pipe(z.number().min(0).max(100))
        .optional(),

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
