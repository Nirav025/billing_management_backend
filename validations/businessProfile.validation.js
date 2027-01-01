const { z } = require("zod");
const { optionalNullableString, gstNumberSchema, stateSchema, getGstDetailErrors, refineWith } = require("../utils/validationHelpers");

const MAX_IMAGE_LENGTH = 400000;

const requiredString = (maxLength, fieldName) =>
    z.string({ error: `${fieldName} is required` })
        .trim()
        .min(1, `${fieldName} is required`)
        .max(maxLength, `${fieldName} must not exceed ${maxLength} characters`);

const imageSchema = (fieldName) =>
    z.string()
        .max(MAX_IMAGE_LENGTH, `${fieldName} must be smaller than 300 KB`)
        .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/, `${fieldName} must be a PNG, JPG or WebP image`)
        .nullable()
        .optional();

const businessProfileSchema = z.object({
    legal_name: requiredString(150, "Legal name"),
    trade_name: optionalNullableString(150, "Trade name"),
    business_address: requiredString(2000, "Address"),
    gst_type: z.enum(["regular", "composition", "unregistered"], { error: "Choose your GST registration type" }),
    gstin: gstNumberSchema,
    state: stateSchema,
    turnover_above_5_crore: z.boolean({ error: "Answer whether turnover has ever passed ₹5 crore" }),
    bank_name: optionalNullableString(100, "Bank name"),
    bank_account_number: z.preprocess(
        (val) => (typeof val === "string" ? val.replace(/\s/g, "") || null : val),
        z.string().regex(/^[0-9A-Za-z]{6,30}$/, "Account number must be 6 to 30 letters or digits").nullable().optional()
    ),
    bank_ifsc: z.preprocess(
        (val) => (typeof val === "string" ? val.trim().toUpperCase() || null : val),
        z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "IFSC is not valid (e.g. HDFC0001234)").nullable().optional()
    ),
    upi_id: z.preprocess(
        (val) => (typeof val === "string" ? val.trim() || null : val),
        z.string()
            .max(100, "UPI ID must not exceed 100 characters")
            .regex(/^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/, "UPI ID is not valid (e.g. name@bank)")
            .nullable()
            .optional()
    ),
    logo: imageSchema("Logo"),
    signature_image: imageSchema("Signature")
}).superRefine((data, ctx) => {
    if (data.gst_type !== "unregistered" && !data.gstin) {
        ctx.addIssue({ code: "custom", path: ["gstin"], message: "GSTIN is required" });
    }
}).superRefine(refineWith((data) => getGstDetailErrors({ gst_number: data.gstin, state: data.state })));

module.exports = { businessProfileSchema };
