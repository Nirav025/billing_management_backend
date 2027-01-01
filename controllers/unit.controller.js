
const unitService = require("../services/unit.service");
const sendResponse = require("../utils/apiResponse");

// 1. Create Unit
const createUnit = async (req, res, next) => {
    try {
        const unit = await unitService.createUnit(req.body, req.user.user_id);

        return sendResponse(res, 201, "Unit created successfully", unit);
    } catch (error) {
        next(error);
    }
};

// 2. Get All Units
const getAllUnits = async (req, res, next) => {
    try {
        const units = await unitService.getAllUnits(req.user.user_id);

        return sendResponse(res, 200, "Units fetched successfully", units);
    } catch (error) {
        next(error);
    }
};

// 3. Get Unit By ID
const getUnitById = async (req, res, next) => {
    try {
        const unit = await unitService.getUnitById(req.params.id, req.user.user_id);

        if (!unit) {
            return sendResponse(res, 404, "Unit not found");
        }

        return sendResponse(res, 200, "Unit fetched successfully", unit);
    } catch (error) {
        next(error);
    }
};

// 4. Update Unit
const updateUnit = async (req, res, next) => {
    try {
        const unit = await unitService.updateUnit(
            req.params.id,
            req.body,
            req.user.user_id
        );

        if (!unit) {
            return sendResponse(res, 404, "Unit not found");
        }

        return sendResponse(res, 200, "Unit updated successfully", unit);
    } catch (error) {
        next(error);
    }
};

// 5. Delete Unit
const deleteUnit = async (req, res, next) => {
    try {
        const unit = await unitService.deleteUnit(req.params.id, req.user.user_id);

        if (!unit) {
            return sendResponse(res, 404, "Unit not found");
        }

        return sendResponse(res, 200, "Unit deleted successfully", unit);
    } catch (error) {
        next(error);
    }
};

// 6. Delete A Unit That Was Never Used
const deleteUnitPermanently = async (req, res, next) => {
    try {
        const deleted = await unitService.deleteUnitPermanently(req.validatedParams.id, req.user.user_id);

        if (!deleted) {
            return sendResponse(res, 404, "Unit not found");
        }

        return sendResponse(res, 200, "Unit deleted successfully", deleted);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    deleteUnitPermanently,
    createUnit,
    getAllUnits,
    getUnitById,
    updateUnit,
    deleteUnit
};
