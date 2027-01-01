
const { z } = require("zod");

const createUnitSchema = z.object({
    unit_name: z
        .string()
        .trim()
        .min(1, "Unit name is required")
        .max(50, "Unit name must not exceed 50 characters")
});

const updateUnitSchema = z.object({
    unit_name: z
        .string()
        .trim()
        .min(1, "Unit name is required")
        .max(50, "Unit name must not exceed 50 characters")
        .optional(),
    is_active: z.boolean().optional()
}).refine(
    (data) => Object.keys(data).length > 0,
    "Please provide at least one field to update"
);

module.exports = {
    createUnitSchema,
    updateUnitSchema
};
