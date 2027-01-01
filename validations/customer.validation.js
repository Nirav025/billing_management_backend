const { z } = require("zod");
const {
    idParamSchema,
    optionalNullableString,
    booleanQueryPreprocess,
    listQuerySchema,
    PAN_REGEX,
    gstNumberSchema,
    stateSchema,
    getGstDetailErrors,
    refineWith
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
        .regex(PAN_REGEX, "PAN is not valid (e.g. AAPFU0939F)")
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

/**
 * A customer is GST-registered when a GSTIN is given or is_gst_registered is sent as true.
 * The flag is only checked, not saved: a saved GSTIN is what marks a registered customer.
 */
const getCustomerGstErrors = (customer) => {
    const errors = getGstDetailErrors(customer);
    if (customer.is_gst_registered && !customer.gst_number) {
        errors.push({
            field: "gst_number",
            message: "GSTIN is required for a GST-registered customer"
        });
    }
    if (customer.gst_number && !customer.address) {
        errors.push({
            field: "address",
            message: "Address is required for a GST-registered customer"
        });
    }
    return errors;
};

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
    state: stateSchema,
    is_gst_registered: z.boolean().optional(),
    allow_duplicate: z.boolean().optional()
}).superRefine(refineWith(getCustomerGstErrors));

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
    state: stateSchema,
    is_gst_registered: z.boolean().optional(),
    allow_duplicate: z.boolean().optional(),
    is_active: booleanQueryPreprocess.optional()
}).refine(
    (data) => Object.keys(data).length > 0,
    "Please provide at least one field to update"
);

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
    getCustomerGstErrors,
    createCustomerSchema,
    updateCustomerSchema,
    updateCustomerStatusSchema,
    customerIdParamSchema,
    listCustomerQuerySchema
};
