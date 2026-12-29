
const { z } = require("zod");

const createCategorySchema = z.object({
    category_name: z
        .string()
        .trim()
        .min(1, "Category name is required")
        .max(100, "Category name must not exceed 100 characters"),

    description: z
        .string()
        .trim()
        .optional()
        .nullable()
});

const updateCategorySchema = z.object({
    category_name: z
        .string()
        .trim()
        .min(1, "Category name is required")
        .max(100, "Category name must not exceed 100 characters")
        .optional(),

    description: z
        .string()
        .trim()
        .optional()
        .nullable(),

    is_active: z.boolean().optional()
});

module.exports = {
    createCategorySchema,
    updateCategorySchema
};
