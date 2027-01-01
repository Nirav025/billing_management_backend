const salesBillService = require("../services/salesBill.service");
const sendResponse = require("../utils/apiResponse");

// 1. Get Next Suggested Invoice Number
const getNextInvoiceNumber = async (req, res, next) => {
    try {
        const data = await salesBillService.getNextInvoiceNumber(req.user.user_id);
        return sendResponse(res, 200, "Next invoice number fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 2. Create Sales Bill
const createSalesBill = async (req, res, next) => {
    try {
        const bill = await salesBillService.createSalesBill(req.body, req.user.user_id);
        return sendResponse(res, 201, "Sales bill created successfully", bill);
    } catch (error) {
        next(error);
    }
};

// 3. Get All Sales Bills
const getAllSalesBills = async (req, res, next) => {
    try {
        const data = await salesBillService.getAllSalesBills(req.validatedQuery, req.user.user_id);
        return sendResponse(res, 200, "Sales bills fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 4. Get Sales Bill Details
const getSalesBillById = async (req, res, next) => {
    try {
        const bill = await salesBillService.getSalesBillById(
            req.validatedParams.id,
            req.user.user_id
        );

        if (!bill) {
            return sendResponse(res, 404, "Sales bill not found");
        }

        return sendResponse(res, 200, "Sales bill fetched successfully", bill);
    } catch (error) {
        next(error);
    }
};

// 5. Update Sales Bill
const updateSalesBill = async (req, res, next) => {
    try {
        const bill = await salesBillService.updateSalesBill(
            req.validatedParams.id,
            req.body,
            req.user.user_id
        );

        if (!bill) {
            return sendResponse(res, 404, "Sales bill not found");
        }

        return sendResponse(res, 200, "Sales bill updated successfully", bill);
    } catch (error) {
        next(error);
    }
};

// 6. Cancel Sales Bill
const cancelSalesBill = async (req, res, next) => {
    try {
        const bill = await salesBillService.cancelSalesBill(
            req.validatedParams.id,
            req.body.cancellation_reason,
            req.user.user_id
        );

        if (!bill) {
            return sendResponse(res, 404, "Sales bill not found");
        }

        return sendResponse(res, 200, "Sales bill cancelled successfully", bill);
    } catch (error) {
        next(error);
    }
};

// 7. Delete A Draft
const deleteDraftSalesBill = async (req, res, next) => {
    try {
        const deleted = await salesBillService.deleteDraftSalesBill(
            req.validatedParams.id,
            req.user.user_id
        );

        if (!deleted) {
            return sendResponse(res, 404, "Sales bill not found");
        }

        return sendResponse(res, 200, "Draft deleted successfully", deleted);
    } catch (error) {
        next(error);
    }
};

// 8. Get Print-Friendly Sales Bill Data
const getSalesBillPrintData = async (req, res, next) => {
    try {
        const printData = await salesBillService.getSalesBillPrintData(
            req.validatedParams.id,
            req.user.user_id
        );

        if (!printData) {
            return sendResponse(res, 404, "Sales bill not found");
        }

        return sendResponse(res, 200, "Sales bill print data fetched successfully", printData);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getNextInvoiceNumber,
    createSalesBill,
    getAllSalesBills,
    getSalesBillById,
    updateSalesBill,
    cancelSalesBill,
    deleteDraftSalesBill,
    getSalesBillPrintData
};
