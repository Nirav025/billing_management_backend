const express = require("express");
const router = express.Router();

const { GST_STATE_CODES } = require("../utils/validationHelpers");
const { UTGST_STATE_CODES } = require("../utils/taxSplit");
const { getGstRates } = require("../utils/gstRates");
const { getBusinessProfile } = require("../services/businessProfile.service");
const pool = require("../config/db");
const sendResponse = require("../utils/apiResponse");

// Get GST state codes and names
router.get("/", (req, res) =>
    sendResponse(res, 200, "GST states fetched successfully", GST_STATE_CODES)
);

// Get what the bill and item forms need: GST rates, the tax split and the seller's status
router.get("/tax-settings", async (req, res, next) => {
    try {
        const [profile, gstRates] = await Promise.all([
            getBusinessProfile(pool, req.user.user_id),
            getGstRates(pool)
        ]);
        return sendResponse(res, 200, "Tax settings fetched successfully", {
            business_state_code: profile?.state_code ?? null,
            utgst_state_codes: UTGST_STATE_CODES,
            gst_rates: gstRates,
            business_name: profile?.trade_name || profile?.legal_name || null,
            is_profile_complete: Boolean(profile?.is_complete),
            unsupported_reason: profile?.unsupported_reason ?? null
        });
    } catch (error) {
        next(error);
    }
});

module.exports = router;
