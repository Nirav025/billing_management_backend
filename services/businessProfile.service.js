const pool = require("../config/db");
const AppError = require("../utils/appError");
const { getStateFromGstin, getGstStateCode } = require("../utils/validationHelpers");

const PROFILE_FIELDS = [
    "legal_name",
    "trade_name",
    "business_address",
    "gstin",
    "gst_type",
    "turnover_above_5_crore",
    "bank_name",
    "bank_account_number",
    "bank_ifsc",
    "upi_id",
    "logo",
    "signature_image"
];

/**
 * Why this business cannot issue bills in version one, or null when it can.
 */
const getUnsupportedReason = (profile) => {
    if (profile?.gst_type === "composition") {
        return "Composition dealers are not supported yet. LedgerFlow currently works for regular GST-registered businesses only.";
    }
    if (profile?.gst_type === "unregistered") {
        return "Businesses without a GST registration are not supported yet. LedgerFlow currently works for regular GST-registered businesses only.";
    }
    if (profile?.turnover_above_5_crore) {
        return "Businesses whose turnover has passed ₹5 crore in any year since 2017-18 must issue e-invoices, which are not supported yet.";
    }
    return null;
};

const toProfile = (row) => ({
    ...row,
    state: getStateFromGstin(row.gstin),
    state_code: getGstStateCode(getStateFromGstin(row.gstin)),
    is_complete: Boolean(row.legal_name && row.business_address && row.gstin),
    unsupported_reason: getUnsupportedReason(row)
});

// 1. Get Business Profile
const getBusinessProfile = async (db, userId) => {
    const result = await db.query(
        `SELECT ${PROFILE_FIELDS.join(", ")} FROM users WHERE user_id = $1;`,
        [userId]
    );
    return result.rows[0] ? toProfile(result.rows[0]) : null;
};

// 2. Update Business Profile. Issued bills keep the seller details saved with them.
const updateBusinessProfile = async (profileData, userId) => {
    const fields = PROFILE_FIELDS.filter((field) => profileData[field] !== undefined);
    const assignments = fields.map((field, index) => `${field} = $${index + 2}`);

    const result = await pool.query(
        `UPDATE users
         SET ${[...assignments, "updated_at = CURRENT_TIMESTAMP"].join(", ")}
         WHERE user_id = $1
         RETURNING ${PROFILE_FIELDS.join(", ")};`,
        [userId, ...fields.map((field) => profileData[field])]
    );
    if (result.rowCount === 0) {
        throw new AppError(404, "Account not found");
    }
    return toProfile(result.rows[0]);
};

/**
 * Copies the seller details printed on a bill. Null until the required details are saved.
 */
const toSupplierSnapshot = (profile) =>
    profile?.is_complete
        ? {
            legal_name: profile.legal_name,
            trade_name: profile.trade_name,
            address: profile.business_address,
            gstin: profile.gstin,
            state: profile.state,
            bank_name: profile.bank_name,
            bank_account_number: profile.bank_account_number,
            bank_ifsc: profile.bank_ifsc,
            upi_id: profile.upi_id
        }
        : null;

module.exports = {
    getBusinessProfile,
    updateBusinessProfile,
    toSupplierSnapshot
};
