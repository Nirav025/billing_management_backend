const salesPaymentService = require("../services/salesPayment.service");
const sendResponse = require("../utils/apiResponse");

// 1. Add Sales Payment
const addSalesPayment = async (req, res, next) => {
    try {
        const payment = await salesPaymentService.addSalesPayment(
            req.validatedParams.billId,
            req.body,
            req.user.user_id
        );

        return sendResponse(res, 201, "Payment added successfully", payment);
    } catch (error) {
        next(error);
    }
};

// 2. Get All Payments for a Sales Bill
const getSalesPaymentsByBillId = async (req, res, next) => {
    try {
        const data = await salesPaymentService.getSalesPaymentsByBillId(
            req.validatedParams.billId,
            req.user.user_id
        );

        if (!data) {
            return sendResponse(res, 404, "Sales bill not found");
        }

        return sendResponse(res, 200, "Sales payments fetched successfully", data);
    } catch (error) {
        next(error);
    }
};

// 3. Get Single Sales Payment Details
const getSalesPaymentById = async (req, res, next) => {
    try {
        const { billId, paymentId } = req.validatedParams;
        const payment = await salesPaymentService.getSalesPaymentById(
            billId,
            paymentId,
            req.user.user_id
        );

        if (!payment) {
            return sendResponse(res, 404, "Sales payment not found");
        }

        return sendResponse(res, 200, "Sales payment fetched successfully", payment);
    } catch (error) {
        next(error);
    }
};

// 4. Reverse a Sales Payment
const reverseSalesPayment = async (req, res, next) => {
    try {
        const { billId, paymentId } = req.validatedParams;
        const payment = await salesPaymentService.reverseSalesPayment(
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
    addSalesPayment,
    getSalesPaymentsByBillId,
    getSalesPaymentById,
    reverseSalesPayment
};
