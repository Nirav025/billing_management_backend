const vendorService = require("../services/vendor.service");
const sendResponse = require("../utils/apiResponse");

// 1. Create Vendor
const createVendor = async (req, res, next) => {
    try {
        const vendor = await vendorService.createVendor(req.body, req.user.user_id);
        return sendResponse(res, 201, "Vendor created successfully", vendor);
    } catch (error) {
        next(error);
    }
};

// 2. Get All Vendors
const getAllVendors = async (req, res, next) => {
    try {
        const data = await vendorService.getAllVendors(req.validatedQuery, req.user.user_id);
        return sendResponse(res, 200, "Vendors fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 3. Get Vendor By ID
const getVendorById = async (req, res, next) => {
    try {
        const vendor = await vendorService.getVendorById(
            req.validatedParams.id,
            req.user.user_id
        );

        if (!vendor) {
            return sendResponse(res, 404, "Vendor not found");
        }

        return sendResponse(res, 200, "Vendor fetched successfully", vendor);
    } catch (error) {
        next(error);
    }
};

// 4. Update Vendor
const updateVendor = async (req, res, next) => {
    try {
        const vendor = await vendorService.updateVendor(
            req.validatedParams.id,
            req.body,
            req.user.user_id
        );

        if (!vendor) {
            return sendResponse(res, 404, "Vendor not found");
        }

        return sendResponse(res, 200, "Vendor updated successfully", vendor);
    } catch (error) {
        next(error);
    }
};

// 5. Activate / Deactivate Vendor
const updateVendorStatus = async (req, res, next) => {
    try {
        const vendor = await vendorService.updateVendorStatus(
            req.validatedParams.id,
            req.body.is_active,
            req.user.user_id
        );

        if (!vendor) {
            return sendResponse(res, 404, "Vendor not found");
        }

        const actionLabel = vendor.is_active ? "activated" : "deactivated";
        return sendResponse(res, 200, `Vendor ${actionLabel} successfully`, vendor);
    } catch (error) {
        next(error);
    }
};

// 6. Delete A Vendor That Was Never Used
const deleteVendorPermanently = async (req, res, next) => {
    try {
        const deleted = await vendorService.deleteVendorPermanently(req.validatedParams.id, req.user.user_id);

        if (!deleted) {
            return sendResponse(res, 404, "Vendor not found");
        }

        return sendResponse(res, 200, "Vendor deleted successfully", deleted);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    deleteVendorPermanently,
    createVendor,
    getAllVendors,
    getVendorById,
    updateVendor,
    updateVendorStatus
};
