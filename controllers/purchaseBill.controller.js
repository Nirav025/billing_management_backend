const purchaseBillService = require("../services/purchaseBill.service");
const sendResponse = require("../utils/apiResponse");

// 1. Get Next Suggested Purchase Reference Number
const getNextReferenceNumber = async (req, res, next) => {
    try {
        const data = await purchaseBillService.getNextReferenceNumber(req.user.user_id);
        return sendResponse(res, 200, "Next purchase reference number fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 2. Create Purchase Bill
const createPurchaseBill = async (req, res, next) => {
    try {
        const bill = await purchaseBillService.createPurchaseBill(req.body, req.user.user_id);
        return sendResponse(res, 201, "Purchase bill created successfully", bill);
    } catch (error) {
        next(error);
    }
};

// 3. Get All Purchase Bills
const getAllPurchaseBills = async (req, res, next) => {
    try {
        const data = await purchaseBillService.getAllPurchaseBills(
            req.validatedQuery,
            req.user.user_id
        );
        return sendResponse(res, 200, "Purchase bills fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 4. Get Purchase Bill Details
const getPurchaseBillById = async (req, res, next) => {
    try {
        const bill = await purchaseBillService.getPurchaseBillById(
            req.validatedParams.id,
            req.user.user_id
        );

        if (!bill) {
            return sendResponse(res, 404, "Purchase bill not found");
        }

        return sendResponse(res, 200, "Purchase bill fetched successfully", bill);
    } catch (error) {
        next(error);
    }
};

// 5. Update Purchase Bill
const updatePurchaseBill = async (req, res, next) => {
    try {
        const bill = await purchaseBillService.updatePurchaseBill(
            req.validatedParams.id,
            req.body,
            req.user.user_id
        );

        if (!bill) {
            return sendResponse(res, 404, "Purchase bill not found");
        }

        return sendResponse(res, 200, "Purchase bill updated successfully", bill);
    } catch (error) {
        next(error);
    }
};

// 6. Cancel Purchase Bill
const cancelPurchaseBill = async (req, res, next) => {
    try {
        const bill = await purchaseBillService.cancelPurchaseBill(
            req.validatedParams.id,
            req.body.cancellation_reason,
            req.user.user_id
        );

        if (!bill) {
            return sendResponse(res, 404, "Purchase bill not found");
        }

        return sendResponse(res, 200, "Purchase bill cancelled successfully", bill);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getNextReferenceNumber,
    createPurchaseBill,
    getAllPurchaseBills,
    getPurchaseBillById,
    updatePurchaseBill,
    cancelPurchaseBill
};
