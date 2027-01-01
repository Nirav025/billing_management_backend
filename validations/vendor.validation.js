const { z } = require("zod");
const {
    idParamSchema,
    optionalNullableString,
    booleanQueryPreprocess,
    listQuerySchema,
    gstNumberSchema,
    validateGstinStateConsistency
} = require("../utils/validationHelpers");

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

const createVendorSchema = z.object({
    vendor_name: z
        .string()
        .trim()
        .min(1, "Vendor name is required")
        .max(150, "Vendor name must not exceed 150 characters"),
    mobile: mobileSchema,
    email: emailSchema,
    address: optionalNullableString(2000, "Address"),
    gst_number: gstNumberSchema,
    state: optionalNullableString(100, "State")
}).superRefine(validateGstinStateConsistency);

const updateVendorSchema = z.object({
    vendor_name: z
        .string()
        .trim()
        .min(1, "Vendor name cannot be empty")
        .max(150, "Vendor name must not exceed 150 characters")
        .optional(),
    mobile: mobileSchema,
    email: emailSchema,
    address: optionalNullableString(2000, "Address"),
    gst_number: gstNumberSchema,
    state: optionalNullableString(100, "State"),
    is_active: booleanQueryPreprocess.optional()
}).refine(
    (data) => Object.keys(data).length > 0,
    "Please provide at least one field to update"
).superRefine(validateGstinStateConsistency);

const updateVendorStatusSchema = z.object({
    is_active: booleanQueryPreprocess
});

const vendorIdParamSchema = idParamSchema("id", "Vendor ID");

const listVendorQuerySchema = listQuerySchema(
    ["vendor_name", "mobile", "email", "state", "is_active", "created_at", "updated_at"],
    "created_at"
).extend({
    is_active: booleanQueryPreprocess.optional()
});

module.exports = {
    createVendorSchema,
    updateVendorSchema,
    updateVendorStatusSchema,
    vendorIdParamSchema,
    listVendorQuerySchema
};
