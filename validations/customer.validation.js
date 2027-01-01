const { z } = require("zod");
const {
    idParamSchema,
    optionalNullableString,
    booleanQueryPreprocess,
    listQuerySchema,
    gstNumberSchema,
    validateGstinStateConsistency
} = require("../utils/validationHelpers");

const adharSchema = z.preprocess(
    (val) => {
        if (typeof val === "string") {
            const normalized = val.replace(/[\s-]/g, "").trim();
            return normalized === "" ? null : normalized;
        }
        return val;
    },
    z.string()
        .regex(/^\d{12}$/, "Aadhaar number must be a valid 12-digit number")
        .nullable()
        .optional()
);

const panSchema = z.preprocess(
    (val) => {
        if (typeof val === "string") {
            const normalized = val.trim().toUpperCase();
            return normalized === "" ? null : normalized;
        }
        return val;
    },
    z.string()
        .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "PAN number must be in valid format (e.g. ABCDE1234F)")
        .nullable()
        .optional()
);

const mobileSchema = z.preprocess(
    (val) => {
        if (typeof val === "string") {
            const trimmed = val.trim();
            return trimmed === "" ? null : trimmed;
        }
        return val;
    },
    z.string()
        .regex(/^[0-9+\-\s]{7,15}$/, "Mobile number must be 7 to 15 valid characters")
        .nullable()
        .optional()
);

const emailSchema = z.preprocess(
    (val) => {
        if (typeof val === "string") {
            const trimmed = val.trim();
            return trimmed === "" ? null : trimmed;
        }
        return val;
    },
    z.string()
        .email("Email must be a valid email address")
        .max(150, "Email must not exceed 150 characters")
        .nullable()
        .optional()
);

const createCustomerSchema = z.object({
    customer_name: z
        .string()
        .trim()
        .min(1, "Customer name is required")
        .max(150, "Customer name must not exceed 150 characters"),
    mobile: mobileSchema,
    email: emailSchema,
    address: optionalNullableString(2000, "Address"),
    gst_number: gstNumberSchema,
    adhar_number: adharSchema,
    pan_number: panSchema,
    state: optionalNullableString(100, "State")
}).superRefine(validateGstinStateConsistency);

const updateCustomerSchema = z.object({
    customer_name: z
        .string()
        .trim()
        .min(1, "Customer name cannot be empty")
        .max(150, "Customer name must not exceed 150 characters")
        .optional(),
    mobile: mobileSchema,
    email: emailSchema,
    address: optionalNullableString(2000, "Address"),
    gst_number: gstNumberSchema,
    adhar_number: adharSchema,
    pan_number: panSchema,
    state: optionalNullableString(100, "State"),
    is_active: booleanQueryPreprocess.optional()
}).refine(
    (data) => Object.keys(data).length > 0,
    "Please provide at least one field to update"
).superRefine(validateGstinStateConsistency);

const updateCustomerStatusSchema = z.object({
    is_active: booleanQueryPreprocess
});

const customerIdParamSchema = idParamSchema("id", "Customer ID");

const listCustomerQuerySchema = listQuerySchema(
    ["customer_name", "mobile", "email", "state", "is_active", "created_at", "updated_at"],
    "created_at"
).extend({
    is_active: booleanQueryPreprocess.optional()
});

module.exports = {
    createCustomerSchema,
    updateCustomerSchema,
    updateCustomerStatusSchema,
    customerIdParamSchema,
    listCustomerQuerySchema
};
