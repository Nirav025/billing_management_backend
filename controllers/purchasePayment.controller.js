const purchasePaymentService = require("../services/purchasePayment.service");
const sendResponse = require("../utils/apiResponse");

// 1. Add Vendor Payment
const addPurchasePayment = async (req, res, next) => {
    try {
        const payment = await purchasePaymentService.addPurchasePayment(
            req.validatedParams.billId,
            req.body,
            req.user.user_id
        );

        return sendResponse(res, 201, "Vendor payment added successfully", payment);
    } catch (error) {
        next(error);
    }
};

// 2. Get All Payments for a Purchase Bill
const getPurchasePaymentsByBillId = async (req, res, next) => {
    try {
        const data = await purchasePaymentService.getPurchasePaymentsByBillId(
            req.validatedParams.billId,
            req.user.user_id
        );

        if (!data) {
            return sendResponse(res, 404, "Purchase bill not found");
        }

        return sendResponse(res, 200, "Purchase payments fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 3. Get Single Purchase Payment Details
const getPurchasePaymentById = async (req, res, next) => {
    try {
        const { billId, paymentId } = req.validatedParams;
        const payment = await purchasePaymentService.getPurchasePaymentById(
            billId,
            paymentId,
            req.user.user_id
        );

        if (!payment) {
            return sendResponse(res, 404, "Purchase payment not found");
        }

        return sendResponse(res, 200, "Purchase payment fetched successfully", payment);
    } catch (error) {
        next(error);
    }
};

// 4. Reverse a Purchase Payment
const reversePurchasePayment = async (req, res, next) => {
    try {
        const { billId, paymentId } = req.validatedParams;
        const payment = await purchasePaymentService.reversePurchasePayment(
            billId,
            paymentId,
            req.body.reversal_reason,
            req.user.user_id
        );

        return sendResponse(res, 200, "Payment reversed successfully", payment);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    addPurchasePayment,
    getPurchasePaymentsByBillId,
    getPurchasePaymentById,
    reversePurchasePayment
};
