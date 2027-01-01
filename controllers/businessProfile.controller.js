const pool = require("../config/db");
const businessProfileService = require("../services/businessProfile.service");
const sendResponse = require("../utils/apiResponse");

// 1. Get Business Profile
const getBusinessProfile = async (req, res, next) => {
    try {
        const profile = await businessProfileService.getBusinessProfile(pool, req.user.user_id);
        return sendResponse(res, 200, "Business profile fetched successfully", profile);
    } catch (error) {
        next(error);
    }
};

// 2. Update Business Profile
const updateBusinessProfile = async (req, res, next) => {
    try {
        const profile = await businessProfileService.updateBusinessProfile(req.body, req.user.user_id);
        return sendResponse(res, 200, "Business profile saved successfully", profile);
    } catch (error) {
        next(error);
    }
};

module.exports = { getBusinessProfile, updateBusinessProfile };
