const { z } = require("zod");
const AppError = require("./appError");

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

const hasAtMostDecimals = (value, decimals) => Number(value.toFixed(decimals)) === value;

// Largest values the money and quantity columns can hold
const MAX_MONEY = 9999999999.99;
const MAX_QUANTITY = 999999999;

const moneyField = (fieldName, minimum = 0) =>
    numberField(fieldName).pipe(
        z.number()
            .min(minimum, `${fieldName} cannot be ${minimum < 0 ? `less than ${minimum}` : "negative"}`)
            .max(MAX_MONEY, `${fieldName} cannot be more than ₹9,99,99,99,999.99`)
            .refine((value) => hasAtMostDecimals(value, 2), `${fieldName} can have at most two decimals`)
    );

const quantityField = (fieldName) =>
    numberField(fieldName).pipe(
        z.number()
            .positive(`${fieldName} must be greater than 0`)
            .max(MAX_QUANTITY, `${fieldName} cannot be more than 99,99,99,999`)
            .refine((value) => hasAtMostDecimals(value, 3), `${fieldName} can have at most three decimals`)
    );

// Which of these rates are on offer is checked against the gst_rates table
const gstRateField = numberField("GST rate").pipe(
    z.number().min(0, "GST rate cannot be negative").max(100, "GST rate cannot exceed 100")
);

// Today's date in India, whatever time zone the server runs in
const getIndiaToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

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

const pastOrTodaySchema = (fieldName) =>
    dateStringSchema(fieldName).refine(
        (val) => val <= getIndiaToday(),
        `${fieldName} cannot be in the future`
    );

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

// The serial number starts at 0001
const PAN_REGEX = /^[A-Z]{5}(?!0000)[0-9]{4}[A-Z]$/;

// The only list of GST states: the forms load it from GET /api/gst-states.
// 25 was merged into 26 and 28 is the old code of Andhra Pradesh (now 37).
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
    "25": "Dadra and Nagar Haveli and Daman and Diu",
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
    "97": "Other Territory"
});

const GSTIN_CHARACTERS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// Luhn mod 36 over the first 14 characters: every second value is doubled, and the two
// base-36 digits of each result are added up.
const getGstinCheckDigit = (gstin) => {
    let sum = 0;
    for (let i = 0; i < 14; i += 1) {
        const value = GSTIN_CHARACTERS.indexOf(gstin[i]) * (i % 2 === 0 ? 1 : 2);
        sum += Math.floor(value / 36) + (value % 36);
    }
    return GSTIN_CHARACTERS[(36 - (sum % 36)) % 36];
};

/**
 * Returns what is wrong with a trimmed, uppercase GSTIN, or null when it is valid.
 */
const getGstinError = (gstin) => {
    if (gstin.length !== 15) return "GSTIN must be exactly 15 characters";
    if (!/^[0-9A-Z]+$/.test(gstin)) return "GSTIN can contain only letters and numbers";
    if (!GST_REGEX.test(gstin)) return "GSTIN format is not valid (e.g. 27AAPFU0939F1ZV)";
    if (!GST_STATE_CODES[gstin.slice(0, 2)]) {
        return `GSTIN starts with an invalid state code (${gstin.slice(0, 2)})`;
    }
    if (!PAN_REGEX.test(gstin.slice(2, 12))) {
        return "Characters 3 to 12 of the GSTIN are not a valid PAN";
    }
    if (getGstinCheckDigit(gstin) !== gstin[14]) {
        return "GSTIN check digit does not match. Please check the number for a typing mistake";
    }
    return null;
};

// Used to read saved bills too, so it does not apply the stricter entry rules above
const getStateFromGstin = (gstin) => {
    if (typeof gstin !== "string") return null;
    const normalized = gstin.trim().toUpperCase();
    if (!GST_REGEX.test(normalized)) return null;
    const code = normalized.slice(0, 2);
    return GST_STATE_CODES[code] || null;
};

// Where a state has an old and a current code, the later entry (26, 37) is the current one and wins
const STATE_CODES_BY_NAME = Object.fromEntries(
    Object.entries(GST_STATE_CODES)
        .sort(([a], [b]) => a - b)
        .map(([code, name]) => [name.toLowerCase(), code])
);

const getGstStateCode = (state) =>
    STATE_CODES_BY_NAME[String(state ?? "").trim().toLowerCase()] || null;

/**
 * HSN codes for goods have 4, 6 or 8 digits. SAC codes for services have 6.
 */
const getHsnError = (code, itemType) => {
    if (!code) return null;
    if (itemType === "service") {
        return /^\d{6}$/.test(code) ? null : "SAC code must be 6 digits";
    }
    return /^(\d{4}|\d{6}|\d{8})$/.test(code) ? null : "HSN code must be 4, 6 or 8 digits";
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
        .superRefine((val, ctx) => {
            const message = getGstinError(val);
            if (message) ctx.addIssue({ code: "custom", message });
        })
        .nullable()
        .optional()
);

// Saves the state under its exact name in the GST list
const stateSchema = z.preprocess(
    (val) => {
        if (typeof val === "string") {
            const trimmed = val.trim();
            if (trimmed === "") return null;
            return GST_STATE_CODES[getGstStateCode(trimmed)] || trimmed;
        }
        return val;
    },
    z.string()
        .refine((val) => getGstStateCode(val) !== null, "Select a valid Indian state or union territory")
        .nullable()
        .optional()
);

// Saves the current code where a state also has an old one (25 and 28)
const placeOfSupplySchema = z.string()
    .trim()
    .refine((val) => Boolean(GST_STATE_CODES[val]), "Select a valid place of supply")
    .transform((val) => getGstStateCode(GST_STATE_CODES[val]))
    .optional();

/**
 * Checks GSTIN, PAN and state against each other. Returns one error per field.
 */
const getGstDetailErrors = ({ gst_number: gstin, pan_number: pan, state }) => {
    const errors = [];
    if (!gstin) return errors;

    const expectedState = getStateFromGstin(gstin);
    if (state && expectedState && state.toLowerCase() !== expectedState.toLowerCase()) {
        errors.push({
            field: "state",
            message: `State does not match the GSTIN (${gstin.slice(0, 2)} is ${expectedState})`
        });
    }
    if (pan && pan !== gstin.slice(2, 12)) {
        errors.push({
            field: "pan_number",
            message: "PAN does not match the PAN in the GSTIN (characters 3 to 12)"
        });
    }
    return errors;
};

/**
 * Turns a function returning field errors into a check for a zod object.
 */
const refineWith = (getErrors) => (data, ctx) =>
    getErrors(data).forEach(({ field, message }) =>
        ctx.addIssue({ code: "custom", path: [field], message })
    );

/**
 * Checks an update against the saved record, so a partial update cannot leave the two
 * inconsistent. Updates that touch none of the checked fields are left alone.
 */
const assertValidUpdate = (existing, changes, checkedFields, getErrors) => {
    if (checkedFields.every((field) => changes[field] === undefined)) return;

    const merged = { ...existing };
    checkedFields.forEach((field) => {
        if (changes[field] !== undefined) merged[field] = changes[field];
    });

    const errors = getErrors(merged);
    if (errors.length > 0) throw new AppError(400, "Validation failed", errors);
};

module.exports = {
    uuidSchema,
    idParamSchema,
    numberField,
    moneyField,
    quantityField,
    gstRateField,
    getIndiaToday,
    optionalNullableString,
    dateStringSchema,
    pastOrTodaySchema,
    getHsnError,
    placeOfSupplySchema,
    booleanQueryPreprocess,
    listQuerySchema,
    PAN_REGEX,
    GST_STATE_CODES,
    getGstinError,
    getStateFromGstin,
    getGstStateCode,
    gstNumberSchema,
    stateSchema,
    getGstDetailErrors,
    refineWith,
    assertValidUpdate
};
