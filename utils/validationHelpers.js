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

const GST_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const GST_STATE_CODES = Object.freeze({
    "01": "Jammu and Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "26": "Dadra and Nagar Haveli and Daman and Diu",
    "27": "Maharashtra",
    "28": "Andhra Pradesh",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman and Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh",
    "97": "Other Territory",
    "99": "Centre Jurisdiction"
});

const getStateFromGstin = (gstin) => {
    if (typeof gstin !== "string") return null;
    const normalized = gstin.trim().toUpperCase();
    if (!GST_REGEX.test(normalized)) return null;
    const code = normalized.slice(0, 2);
    return GST_STATE_CODES[code] || null;
};

const gstNumberSchema = z.preprocess(
    (val) => {
        if (typeof val === "string") {
            const normalized = val.trim().toUpperCase();
            return normalized === "" ? null : normalized;
        }
        return val;
    },
    z.string()
        .regex(GST_REGEX, "Enter a valid 15-character GSTIN (e.g. 24AABCU9603R1ZM)")
        .refine(
            (val) => Boolean(GST_STATE_CODES[val.slice(0, 2)]),
            "GSTIN contains an invalid Indian GST state code"
        )
        .nullable()
        .optional()
);

const validateGstinStateConsistency = (data, ctx) => {
    if (!data.gst_number || !data.state) return;

    const expectedState = getStateFromGstin(data.gst_number);
    if (!expectedState) return;

    if (data.state.trim().toLowerCase() !== expectedState.toLowerCase()) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["state"],
            message: `State must match GSTIN state code (${data.gst_number.slice(0, 2)} → ${expectedState})`
        });
    }
};

module.exports = {
    uuidSchema,
    idParamSchema,
    numberField,
    optionalNullableString,
    dateStringSchema,
    booleanQueryPreprocess,
    listQuerySchema,
    GST_REGEX,
    GST_STATE_CODES,
    getStateFromGstin,
    gstNumberSchema,
    validateGstinStateConsistency
};
