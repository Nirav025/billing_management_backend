const { z } = require("zod");

const uuidSchema = (fieldName = "ID") =>
    z.string().uuid(`${fieldName} must be a valid UUID`);

const idParamSchema = (paramName = "id", label = "ID") =>
    z.object({
        [paramName]: uuidSchema(label)
    });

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

const optionalNullableString = (maxLength, fieldName) =>
    z.preprocess(
        (val) => {
            if (typeof val === "string") {
                const trimmed = val.trim();
                return trimmed === "" ? null : trimmed;
            }
            return val;
        },
        z.string()
            .max(maxLength, `${fieldName} must not exceed ${maxLength} characters`)
            .nullable()
            .optional()
    );

const dateStringSchema = (fieldName) =>
    z.string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, `${fieldName} must be in YYYY-MM-DD format`)
        .refine((val) => {
            const parsed = new Date(`${val}T00:00:00.000Z`);
            return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === val;
        }, `${fieldName} must be a valid calendar date`);

const booleanQueryPreprocess = z.preprocess(
    (value) => {
        if (value === "true") return true;
        if (value === "false") return false;
        return value;
    },
    z.boolean()
);

const listQuerySchema = (allowedSortFields, defaultSortBy) =>
    z.object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(10),
        search: z.string().trim().optional().default(""),
        sortBy: z.enum(allowedSortFields).default(defaultSortBy),
        sortOrder: z
            .string()
            .trim()
            .toUpperCase()
            .pipe(z.enum(["ASC", "DESC"]))
            .default("DESC")
    });

module.exports = {
    uuidSchema,
    idParamSchema,
    numberField,
    optionalNullableString,
    dateStringSchema,
    booleanQueryPreprocess,
    listQuerySchema
};
